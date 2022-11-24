// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity >=0.8.0;
pragma abicoder v2;

import "./libraries/TickMath.sol";
import "./interfaces/IPool.sol";

import "./interfaces/IDfynRouterV2.sol";
import "./abstract/Multicall.sol";
import "./abstract/RouterValidation.sol";
import "./abstract/SelfPermit.sol";
import "./libraries/Path.sol";
import "./libraries/SafeCast.sol";
import "./libraries/TransferHelper.sol";
import "./libraries/PoolHelper.sol";
import "./libraries/CallbackValidation.sol";

import {Transfer} from "./libraries/Transfer.sol";
import {IVaultMinimal} from "./interfaces/IVaultMinimal.sol";
import {IMasterDeployer} from "./interfaces/IMasterDeployer.sol";
import {IWETH9} from "./interfaces/IWETH9.sol";

/// @title Dfyn V2 Swap Router
/// @notice Router for stateless execution of swaps against Uniswap V3
contract DfynRouterV2 is IDfynRouterV2, Multicall, SelfPermit, RouterValidation {
    using PathLib for bytes;
    using SafeCast for uint256;

    /// @dev Used as the placeholder value for amountInCached, because the computed amount in for an exact output swap
    /// can never actually be this value
    uint256 private constant DEFAULT_AMOUNT_IN_CACHED = type(uint256).max;

    /// @dev Transient storage variable used for returning the computed amount in for an exact output swap.
    uint256 private amountInCached = DEFAULT_AMOUNT_IN_CACHED;
    /// @dev Cached whitelisted pools.
    mapping(address => bool) internal whitelistedPools;

    /// @notice Vault token vault.
    IVaultMinimal public immutable vault;

    /// @notice Master deployer.
    IMasterDeployer public immutable masterDeployer;

    /// @notice ERC-20 token for wrapped ETH (v9).
    address internal immutable wETH;

    address internal immutable poolDeployer;

    constructor(
        address _vault,
        address _masterDeployer,
        address _poolDeployer,
        address _wETH
    ) {
        vault = IVaultMinimal(_vault);
        masterDeployer = IMasterDeployer(_masterDeployer);
        wETH = _wETH;
        poolDeployer = _poolDeployer;
        IVaultMinimal(_vault).registerProtocol();
    }

    /// @param token The token to pay
    /// @param payer The entity that must pay
    /// @param recipient The entity that will receive payment
    /// @param value The amount to pay
    function pay(
        address token,
        address payer,
        address recipient,
        uint256 value
    ) internal {
        if (token == wETH && address(this).balance >= value) {
            // pay with wETH
            IWETH9(wETH).deposit{value: value}(); // wrap only what is needed to pay
            IWETH9(wETH).transfer(recipient, value);
        } else if (payer == address(this)) {
            // pay with tokens already in the contract (for the exact input multihop case)
            TransferHelper.safeTransfer(token, recipient, value);
        } else {
            // pull payment
            TransferHelper.safeTransferFrom(token, payer, recipient, value);
        }
    }

    /// @dev Returns the pool for the given token pair and fee. The pool contract may or may not exist.
    function getPool(address tokenA, address tokenB) private view returns (IPool) {
        if (tokenA > tokenB) {
            (tokenA, tokenB) = (tokenB, tokenA);
        }
        return IPool(PoolHelper.computeAddress(poolDeployer, tokenA, tokenB));
    }

    struct SwapCallbackData {
        bytes path;
        address payer;
    }

    /// @inheritdoc IDfynRouterV2
    function swapCallBack(
        bool isExactInput,
        uint256 amountIn,
        uint256 amountOut,
        bytes calldata _data
    ) external override {
        SwapCallbackData memory data = abi.decode(_data, (SwapCallbackData));
        (address tokenIn, address tokenOut) = data.path.decodeFirstPool();
        CallbackValidation.verifyCallback(poolDeployer, tokenIn, tokenOut);

        if (isExactInput) {
            pay(tokenIn, data.payer, msg.sender, amountIn);
        } else {
            // either initiate the next swap or pay
            // if (data.path.hasMultiplePools()) {
            //     data.path = data.path.skipToken();
            //     exactOutputInternal(amountToPay, msg.sender, 0, data);
            // } else {
            //     amountInCached = amountToPay;
            //     tokenIn = tokenOut; // swap in/out because exact output swaps are reversed
            //     pay(tokenIn, data.payer, msg.sender, amountToPay);
            // }
        }
    }

    /// @dev Performs a single exact input swap
    function exactInputInternal(
        uint256 amountIn,
        address recipient,
        bool unWrapVault,
        SwapCallbackData memory data
    ) private returns (uint256 amountOut) {
        // allow swapping to the router address with address 0
        if (recipient == address(0)) recipient = address(this);

        (address tokenIn, address tokenOut) = data.path.decodeFirstPool();

        bool zeroForOne = tokenIn < tokenOut;

        (uint256 amount0, ) = getPool(tokenIn, tokenOut).swap(
            abi.encode(zeroForOne, recipient, unWrapVault, amountIn.toInt256()),
            abi.encode(data)
        );

        return amount0;
    }

    /// @inheritdoc IDfynRouterV2
    function exactInputSingle(ExactInputSingleParams calldata params)
        external
        payable
        override
        checkDeadline(params.deadline)
        returns (uint256 amountOut)
    {
        amountOut = exactInputInternal(
            params.amountIn,
            params.recipient,
            params.unWrapVault,
            SwapCallbackData({path: abi.encodePacked(params.tokenIn, params.tokenOut), payer: msg.sender})
        );
        require(amountOut >= params.amountOutMinimum, "Too little received");
    }

    /// @inheritdoc IDfynRouterV2
    function exactInput(ExactInputParams memory params)
        external
        payable
        override
        checkDeadline(params.deadline)
        returns (uint256 amountOut)
    {
        address payer = msg.sender; // msg.sender pays for the first hop

        while (true) {
            bool hasMultiplePools = params.path.hasMultiplePools();

            // the outputs of prior swaps become the inputs to subsequent ones
            params.amountIn = exactInputInternal(
                params.amountIn,
                hasMultiplePools ? address(this) : params.recipient, // for intermediate swaps, this contract custodies
                params.unWrapVault,
                SwapCallbackData({
                    path: params.path.getFirstPool(), // only the first pool in the path is necessary
                    payer: payer
                })
            );

            // decide whether to continue or terminate
            if (hasMultiplePools) {
                payer = address(this); // at this point, the caller has paid
                params.path = params.path.skipToken();
            } else {
                amountOut = params.amountIn;
                break;
            }
        }

        require(amountOut >= params.amountOutMinimum, "Too little received");
    }

    // /// @dev Performs a single exact output swap
    // function exactOutputInternal(
    //     uint256 amountOut,
    //     address recipient,
    //     uint160 sqrtPriceLimitX96,
    //     SwapCallbackData memory data
    // ) private returns (uint256 amountIn) {
    //     // allow swapping to the router address with address 0
    //     if (recipient == address(0)) recipient = address(this);

    //     (address tokenOut, address tokenIn, uint24 fee) = data.path.decodeFirstPool();

    //     bool zeroForOne = tokenIn < tokenOut;

    //     (int256 amount0Delta, int256 amount1Delta) = getPool(tokenIn, tokenOut, fee).swap(
    //         recipient,
    //         zeroForOne,
    //         -amountOut.toInt256(),
    //         sqrtPriceLimitX96 == 0 ? (zeroForOne ? TickMath.MIN_SQRT_RATIO + 1 : TickMath.MAX_SQRT_RATIO - 1) : sqrtPriceLimitX96,
    //         abi.encode(data)
    //     );

    //     uint256 amountOutReceived;
    //     (amountIn, amountOutReceived) = zeroForOne
    //         ? (uint256(amount0Delta), uint256(-amount1Delta))
    //         : (uint256(amount1Delta), uint256(-amount0Delta));
    //     // it's technically possible to not receive the full output amount,
    //     // so if no price limit has been specified, require this possibility away
    //     if (sqrtPriceLimitX96 == 0) require(amountOutReceived == amountOut);
    // }

    // /// @inheritdoc IDfynRouterV2
    // function exactOutputSingle(ExactOutputSingleParams calldata params)
    //     external
    //     payable
    //     override
    //     checkDeadline(params.deadline)
    //     returns (uint256 amountIn)
    // {
    //     // avoid an SLOAD by using the swap return data
    //     amountIn = exactOutputInternal(
    //         params.amountOut,
    //         params.recipient,
    //         params.sqrtPriceLimitX96,
    //         SwapCallbackData({path: abi.encodePacked(params.tokenOut, params.fee, params.tokenIn), payer: msg.sender})
    //     );

    //     require(amountIn <= params.amountInMaximum, "Too much requested");
    //     // has to be reset even though we don't use it in the single hop case
    //     amountInCached = DEFAULT_AMOUNT_IN_CACHED;
    // }

    // /// @inheritdoc IDfynRouterV2
    // function exactOutput(ExactOutputParams calldata params)
    //     external
    //     payable
    //     override
    //     checkDeadline(params.deadline)
    //     returns (uint256 amountIn)
    // {
    //     // it's okay that the payer is fixed to msg.sender here, as they're only paying for the "final" exact output
    //     // swap, which happens first, and subsequent swaps are paid for within nested callback frames
    //     exactOutputInternal(params.amountOut, params.recipient, 0, SwapCallbackData({path: params.path, payer: msg.sender}));

    //     amountIn = amountInCached;
    //     require(amountIn <= params.amountInMaximum, "Too much requested");
    //     amountInCached = DEFAULT_AMOUNT_IN_CACHED;
    // }
}
