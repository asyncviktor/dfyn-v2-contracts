// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity >=0.8.0;
pragma abicoder v2;

import "../interfaces/IUniswapV3Pool.sol";
import "../libraries/PoolAddress.sol";
import "../libraries/TickMath.sol";
import "../libraries/SafeCast.sol";
import "../libraries/PoolTicksCounter.sol";
import "../libraries/PoolHelper.sol";
import "../base/PeripheryImmutableStateV1.sol";
import "../interfaces/IConcentratedLiquidityPool.sol";
import "../interfaces/IDfynV2CallBack.sol";
import "../libraries/Path.sol";
import "../libraries/CallbackValidation.sol";
import "../interfaces/IDfynRouter.sol";
import "../interfaces/IPool.sol";
import "../libraries/TickCounter.sol";
import "../interfaces/IDfynRouter.sol";
import "../libraries/UniswapV2Library.sol";
import "../interfaces/IMixedRouteQuoterV1.sol";

/// @title Provides on chain quotes for V3, V2, V2Dfyn, and MixedRoute exact input swaps
/// @notice Allows getting the expected amount out for a given swap without executing the swap
/// @notice Does not support exact output swaps since using the contract balance between exactOut swaps is not supported
/// @dev These functions are not gas efficient and should _not_ be called on chain. Instead, optimistically execute
/// the swap and check the amounts in the callback.
contract MixedRouteQuoterV1 is IDfynRouter, IDfynV2CallBack, PeripheryImmutableStateV1, IMixedRouteQuoterV1 {
    using PathLib for bytes;
    using SafeCast for uint256;
    using TickCounter for IConcentratedLiquidityPool;
    using PoolTicksCounter for IUniswapV3Pool;

    address public immutable dfynV1Factory;

    address public immutable uniswapV3Factory;

    /// @dev Value to bit mask with path fee to determine if V2 or V3 route
    // max V3 fee:           000011110100001001000000 (24 bits)
    // mask:       1 << 23 = 100000000000000000000000 = decimal value 8388608
    uint24 private constant flagBitmask = 8388608;

    /// @dev Transient storage variable used to check a safety condition in exact output swaps.
    uint256 private amountOutCached;

    constructor(
        address _dfynV2Factory,
        address _dfynV1Factory,
        address _uniswapV3Factory,
        address _WETH9
    ) PeripheryImmutableStateV1(_dfynV2Factory, _WETH9) {
        dfynV1Factory = _dfynV1Factory;
        uniswapV3Factory = _uniswapV3Factory;
    }

    struct Response {
        uint256 amountOut;
        uint160 sqrtPriceX96After;
        uint32 initializedTicksCrossed;
        uint256 gasEstimate;
    }

    function getPool(address tokenIn, address tokenOut) private view returns (IConcentratedLiquidityPool) {
        if (tokenIn > tokenOut) (tokenIn, tokenOut) = (tokenOut, tokenIn);
        return IConcentratedLiquidityPool(PoolHelper.computeAddress(dfynV2Factory, tokenIn, tokenOut));
    }

    function getPool(
        address tokenA,
        address tokenB,
        uint24 fee
    ) private view returns (IUniswapV3Pool) {
        return IUniswapV3Pool(PoolAddress.computeAddress(uniswapV3Factory, PoolAddress.getPoolKey(tokenA, tokenB, fee)));
    }

    /// @dev Given an amountIn, fetch the reserves of the V2 pair and get the amountOut
    function getPairAmountOut(
        uint256 amountIn,
        address tokenIn,
        address tokenOut
    ) private view returns (uint256) {
        (uint256 reserveIn, uint256 reserveOut) = UniswapV2Library.getReserves(dfynV1Factory, tokenIn, tokenOut);
        return UniswapV2Library.getAmountOut(amountIn, reserveIn, reserveOut);
    }

    /// @inheritdoc IDfynV2CallBack
    function swapCallBack(
        address _pool,
        address tokenIn,
        address tokenOut,
        uint256 amountOut
    ) external view override {
        if (tokenIn > tokenOut) (tokenIn, tokenOut) = (tokenOut, tokenIn);
        CallbackValidation.verifyCallback(dfynV2Factory, tokenIn, tokenOut);
        IConcentratedLiquidityPool pool = IConcentratedLiquidityPool(_pool);
        //address pooladdr = address(pool);
        (uint160 sqrtPriceX96After, ) = pool.getPriceAndNearestTicks();

        int24 tickAfter = TickMath.getTickAtSqrtRatio(sqrtPriceX96After);

        assembly {
            let ptr := mload(0x40)
            mstore(ptr, amountOut)
            mstore(add(ptr, 0x20), sqrtPriceX96After)
            mstore(add(ptr, 0x40), tickAfter)
            revert(ptr, 0x60)
        }
    }

    function uniswapV3SwapCallback(
        int256 amount0Delta,
        int256 amount1Delta,
        bytes memory path
    ) external view {
        require(amount0Delta > 0 || amount1Delta > 0); // swaps entirely within 0-liquidity regions are not supported
        (address tokenIn, address tokenOut, uint24 fee) = path.decodeFirstPool();
        CallbackValidation.verifyCallback(uniswapV3Factory, tokenIn, tokenOut, fee);

        (bool isExactInput, uint256 amountReceived) = amount0Delta > 0
            ? (tokenIn < tokenOut, uint256(-amount1Delta))
            : (tokenOut < tokenIn, uint256(-amount0Delta));

        IUniswapV3Pool pool = getPool(tokenIn, tokenOut, fee);
        (uint160 v3SqrtPriceX96After, int24 tickAfter, , , , , ) = pool.slot0();

        if (isExactInput) {
            assembly {
                let ptr := mload(0x40)
                mstore(ptr, amountReceived)
                mstore(add(ptr, 0x20), v3SqrtPriceX96After)
                mstore(add(ptr, 0x40), tickAfter)
                revert(ptr, 0x60)
            }
        } else {
            /// since we don't support exactOutput, revert here
            revert("Exact output quote not supported");
        }
    }

    /// @dev Parses a revert reason that should contain the numeric quote
    function parseRevertReason(bytes memory reason)
        private
        pure
        returns (
            uint256 amount,
            uint160 sqrtPriceX96After,
            int24 tickAfter
        )
    {
        if (reason.length != 0x60) {
            if (reason.length < 0x44) revert("Unexpected error");
            assembly {
                reason := add(reason, 0x04)
            }
            revert(abi.decode(reason, (string)));
        }
        return abi.decode(reason, (uint256, uint160, int24));
    }

    function handleV2DfynRevert(
        bytes memory reason,
        IConcentratedLiquidityPool pool,
        uint256 gasEstimate
    ) private view returns (Response memory) {
        int24 tickAfter;
        uint256 amount;
        uint160 sqrtPriceX96After;
        uint32 initializedTicksCrossed;
        (, int24 tickBefore) = pool.getPriceAndNearestTicks();

        (amount, sqrtPriceX96After, tickAfter) = parseRevertReason(reason);

        initializedTicksCrossed = pool.countTicks(tickBefore, tickAfter);

        Response memory response = Response({
            amountOut: amount,
            sqrtPriceX96After: sqrtPriceX96After,
            initializedTicksCrossed: initializedTicksCrossed,
            gasEstimate: gasEstimate
        });
        return response;
    }

    function handleUniV3Revert(
        bytes memory reason,
        IUniswapV3Pool uniV3Pool,
        uint256 gasEstimate
    )
        private
        view
        returns (
            uint256 amount,
            uint160 sqrtPriceX96After,
            uint32 initializedTicksCrossed,
            uint256
        )
    {
        int24 tickBefore;
        int24 tickAfter;
        (, tickBefore, , , , , ) = uniV3Pool.slot0();
        (amount, sqrtPriceX96After, tickAfter) = parseRevertReason(reason);

        initializedTicksCrossed = uniV3Pool.countInitializedTicksCrossed(tickBefore, tickAfter);

        return (amount, sqrtPriceX96After, initializedTicksCrossed, gasEstimate);
    }

    /// @dev Fetch an exactIn quote for a V3 Pool on chain
    function quoteExactInputSingleV3(QuoteExactInputSingleV3Params memory params)
        public
        override
        returns (
            uint256 amountOut,
            uint160 sqrtPriceX96After,
            uint32 initializedTicksCrossed,
            uint256 gasEstimate
        )
    {
        bool zeroForOne = params.tokenIn < params.tokenOut;
        IUniswapV3Pool pool = getPool(params.tokenIn, params.tokenOut, params.fee);

        uint256 gasBefore = gasleft();
        try
            pool.swap(
                address(this), // address(0) might cause issues with some tokens
                zeroForOne,
                params.amountIn.toInt256(),
                params.sqrtPriceLimitX96 == 0
                    ? (zeroForOne ? TickMath.MIN_SQRT_RATIO + 1 : TickMath.MAX_SQRT_RATIO - 1)
                    : params.sqrtPriceLimitX96,
                abi.encodePacked(params.tokenIn, params.fee, params.tokenOut)
            )
        {} catch (bytes memory reason) {
            gasEstimate = gasBefore - gasleft();
            return handleUniV3Revert(reason, pool, gasEstimate);
        }
    }

    /// @dev Fetch an exactIn quote for a DfynV2 Pool on chain
    function quoteExactInputSingleDfynV2(
        address tokenIn,
        address tokenOut,
        Data memory params
    ) public returns (Response memory response) {
        IConcentratedLiquidityPool pool = getPool(tokenIn, tokenOut);
        // console.log("Pool address in Quoter: ", address(pool));
        // IConcentratedLiquidityPool pool = IConcentratedLiquidityPool(params.pool);
        // params.zeroForOne = tokenIn < tokenOut;
        uint256 gasBefore = gasleft();
        try IPool(address(pool)).swap(abi.encode(tokenIn, params.recipient, params.unwrapVault, params.amountIn)) {} catch (
            bytes memory reason
        ) {
            uint256 gasEstimate = gasBefore - gasleft();
            response = handleV2DfynRevert(reason, pool, gasEstimate);
        }
    }

    /// @dev Fetch an exactIn quote for a Dfyn V1 pair on chain
    function quoteExactInputSingleDfynV1(
        address tokenIn,
        address tokenOut,
        uint256 amountIn
    ) public view returns (uint256 amountOut) {
        amountOut = getPairAmountOut(amountIn, tokenIn, tokenOut);
    }

    /// @dev Get the quote for an exactIn swap between an array of V2 and/or V3 pools
    /// @notice To encode a V2 pair within the path, use 0x800000 (hex value of 8388608) for the fee between the two token addresses
    function quoteExactInput(bytes memory path, bytes calldata data)
        public
        returns (
            uint256 amountOut,
            uint160[] memory sqrtPriceX96AfterList,
            uint32[] memory initializedTicksCrossedList,
            uint256 swapGasEstimate
        )
    {
        sqrtPriceX96AfterList = new uint160[](path.numPools());
        initializedTicksCrossedList = new uint32[](path.numPools());
        (, address recipient, bool unwrapVault, uint256 amountIn) = abi.decode(data, (address, address, bool, uint256));

        uint256 i = 0;

        while (true) {
            (address tokenIn, address tokenOut, uint24 fee) = path.decodeFirstPool();

            if (fee & flagBitmask != 0) {
                amountIn = quoteExactInputSingleDfynV1(tokenIn, tokenOut, amountIn);
            } else if (fee == 0) {
                // the outputs of prior swaps become the inputs to subsequent ones
                Response memory response = quoteExactInputSingleDfynV2(
                    tokenIn,
                    tokenOut,
                    Data({tokenIn: tokenIn, recipient: recipient, unwrapVault: unwrapVault, amountIn: amountIn})
                );
                {
                    sqrtPriceX96AfterList[i] = response.sqrtPriceX96After;
                    initializedTicksCrossedList[i] = response.initializedTicksCrossed;
                    swapGasEstimate += response.gasEstimate;
                    amountIn = response.amountOut;
                }
            } else {
                /// the outputs of prior swaps become the inputs to subsequent ones
                (
                    uint256 _amountOut,
                    uint160 _sqrtPriceX96After,
                    uint32 _initializedTicksCrossed,
                    uint256 _gasEstimate
                ) = quoteExactInputSingleV3(
                        QuoteExactInputSingleV3Params({
                            tokenIn: tokenIn,
                            tokenOut: tokenOut,
                            fee: fee,
                            amountIn: amountIn,
                            sqrtPriceLimitX96: 0
                        })
                    );
                sqrtPriceX96AfterList[i] = _sqrtPriceX96After;
                initializedTicksCrossedList[i] = _initializedTicksCrossed;
                swapGasEstimate += _gasEstimate;
                amountIn = _amountOut;
            }
            i++;

            /// decide whether to continue or terminate
            if (!path.hasMultiplePools()) return (amountIn, sqrtPriceX96AfterList, initializedTicksCrossedList, swapGasEstimate);
            path = path.skipToken();
        }
    }
}
