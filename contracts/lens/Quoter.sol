// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity >=0.8.0;
pragma abicoder v2;

import "../libraries/PoolHelper.sol";
import "../base/PeripheryImmutableState.sol";
import "../interfaces/IConcentratedLiquidityPool.sol";
import "../interfaces/IDfynCallBack.sol";
import "../interfaces/IVaultMinimal.sol";
import "../libraries/PathLib.sol";
import "../libraries/SafeCast.sol";
//import "../interfaces/IQuoterV2.sol";
import "../libraries/CallbackValidation.sol";
import "../libraries/TickMath.sol";
import "../interfaces/IDfynRouter.sol";
import "../interfaces/IPool.sol";
import "../libraries/TickCounter.sol";

/// @title Provides quotes for swaps
/// @notice Allows getting the expected amount out or amount in for a given swap without executing the swap
/// @dev These functions are not gas efficient and should _not_ be called on chain. Instead, optimistically execute
/// the swap and check the amounts in the callback.
contract QuoterV2 is IDfynCallBack, IDfynRouter, PeripheryImmutableState {
    IVaultMinimal immutable vault;
    using PathLib for bytes;
    using SafeCast for uint256;

    //   using PoolTicksCounter for IConcentratedLiquidityPool;
    uint256 private amountOutCached;

    constructor(
        address _factory,
        address _WETH9,
        address _vault
    ) PeripheryImmutableState(_factory, _WETH9) {
        vault = IVaultMinimal(_vault);
    }

    struct Response {
        uint256 amount;
        uint160 sqrtPriceX96After;
        uint32 initializedTicksCrossed;
        uint256 gasEstimate;
    }

    function getPool(address tokenIn, address tokenOut) private view returns (IConcentratedLiquidityPool) {
        if (tokenIn > tokenOut) (tokenIn, tokenOut) = (tokenOut, tokenIn);
        return IConcentratedLiquidityPool(PoolHelper.computeAddress(factory, tokenIn, tokenOut));
    }

    ///@inheritdoc IDfynCallBack
    function swapCallBack(
        bool isExactInput,
        bool unWrapVault,
        uint256 amountIn,
        uint256 amountOut,
        bytes calldata path
    ) external view override {
        (address tokenIn, address tokenOut) = path.decodeFirstPool();
        if (tokenIn > tokenOut) (tokenIn, tokenOut) = (tokenOut, tokenIn);
        CallbackValidation.verifyCallback(factory, tokenIn, tokenOut);
        IConcentratedLiquidityPool pool = getPool(tokenIn, tokenOut);
        require(unWrapVault);
        (uint160 sqrtPriceX96After, ) = pool.getPriceAndNearestTicks();

        int24 tickAfter = TickMath.getTickAtSqrtRatio(sqrtPriceX96After);
        if (isExactInput) {
            assembly {
                let ptr := mload(0x40)
                mstore(ptr, amountOut)
                mstore(add(ptr, 0x20), sqrtPriceX96After)
                mstore(add(ptr, 0x40), tickAfter)
                revert(ptr, 96)
            }
        } else {
            if (amountOutCached != 0) require(amountOut == amountOutCached);
            assembly {
                let ptr := mload(0x40)
                mstore(ptr, amountIn)
                mstore(add(ptr, 0x20), sqrtPriceX96After)
                mstore(add(ptr, 0x40), tickAfter)
                revert(ptr, 96)
            }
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
        if (reason.length != 96) {
            if (reason.length < 68) revert("Unexpected error");
            assembly {
                reason := add(reason, 0x04)
            }
            revert(abi.decode(reason, (string)));
        }
        return abi.decode(reason, (uint256, uint160, int24));
    }

    function handleRevert(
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

        initializedTicksCrossed = TickCounter.countTicks(pool, tickBefore, tickAfter);
        Response memory response = Response({
            amount: amount,
            sqrtPriceX96After: sqrtPriceX96After,
            initializedTicksCrossed: initializedTicksCrossed,
            gasEstimate: gasEstimate
        });
        return response;
    }

    //0xeae012ba93f27748bce5187db57e7f1916b98f8a20736d547f67045e073fb81f
    function quoteExactInputSingle(
        address tokenIn,
        address tokenOut,
        bytes memory params,
        bytes memory path
    ) public returns (Response memory response) {
        IConcentratedLiquidityPool pool = getPool(tokenIn, tokenOut);
        (bool zeroForOne, address recipient, bool unwrapVault, int256 quantity) = abi.decode(params, (bool, address, bool, int256));
        params = abi.encode(zeroForOne, recipient, unwrapVault, vault.toShare(tokenIn, uint256(quantity), false));
        uint256 gasBefore = gasleft();
        try IPool(address(pool)).swap(params, path) {} catch (bytes memory reason) {
            uint256 gasEstimate = gasBefore - gasleft();
            response = handleRevert(reason, pool, gasEstimate);
        }
        response.amount = vault.toAmount(tokenOut, response.amount, false);
    }

    struct QuoteExactData {
        address tokenIn;
        address tokenOut;
    }

    function quoteExactInput(bytes memory path, uint256 amountIn)
        public
        returns (
            uint256 amountOut,
            uint160[] memory sqrtPriceX96AfterList,
            uint32[] memory initializedTicksCrossedList,
            uint256 gasEstimate
        )
    {
        QuoteExactData memory x;
        sqrtPriceX96AfterList = new uint160[](path.numPools());
        initializedTicksCrossedList = new uint32[](path.numPools());
        (x.tokenIn, ) = path.decodeFirstPool();
        amountIn = vault.toShare(x.tokenIn, amountIn, false);
        uint256 i = 0;
        while (true) {
            {
                (x.tokenIn, x.tokenOut) = path.decodeFirstPool();
                // console.log("Token addresses in Quoter", tokenIn, tokenOut);
                // the outputs of prior swaps become the inputs to subsequent ones
                // bool zeroForOne = tokenIn < tokenOut;
                Response memory response = quoteExactInputSingle(
                    x.tokenIn,
                    x.tokenOut,
                    abi.encode(x.tokenIn < x.tokenOut, address(this), true, amountIn.toInt256()),
                    path
                );
                sqrtPriceX96AfterList[i] = response.sqrtPriceX96After;
                initializedTicksCrossedList[i] = response.initializedTicksCrossed;
                amountIn = response.amount;
                gasEstimate += response.gasEstimate;
                unchecked {
                    i++;
                }

                // decide whether to continue or terminate
                if (!path.hasMultiplePools())
                    return (vault.toAmount(x.tokenOut, amountIn, false), sqrtPriceX96AfterList, initializedTicksCrossedList, gasEstimate);
                path = path.skipToken();
            }
        }
    }

    function quoteExactOutputSingle(
        address tokenIn,
        address tokenOut,
        bytes memory params,
        bytes memory path
    ) public returns (Response memory response) {
        IConcentratedLiquidityPool pool = getPool(tokenIn, tokenOut);
        (bool zeroForOne, address recipient, bool unwrapVault, int256 quantity) = abi.decode(params, (bool, address, bool, int256));
        params = abi.encode(zeroForOne, recipient, unwrapVault, -(vault.toShare(tokenOut, uint256(-quantity), false)).toInt256()); //@note not sure how negative int256 to uint256 will work
        uint256 gasBefore = gasleft();
        try IPool(address(pool)).swap(params, path) {} catch (bytes memory reason) {
            uint256 gasEstimate = gasBefore - gasleft();
            response = handleRevert(reason, pool, gasEstimate);
        }
        response.amount = vault.toAmount(tokenIn, response.amount, false);
    }

    function quoteExactOutput(bytes memory path, uint256 amountOut)
        public
        returns (
            uint256 amountIn,
            uint160[] memory sqrtPriceX96AfterList,
            uint32[] memory initializedTicksCrossedList,
            uint256 gasEstimate
        )
    {
        QuoteExactData memory x;
        sqrtPriceX96AfterList = new uint160[](path.numPools());
        initializedTicksCrossedList = new uint32[](path.numPools());
        (x.tokenOut, ) = path.decodeFirstPool();
        amountOut = vault.toShare(x.tokenOut, amountOut, false);
        uint256 i = 0;
        while (true) {
            (x.tokenOut, x.tokenIn) = path.decodeFirstPool();
            amountOutCached = amountOut;
            // the inputs of prior swaps become the outputs of subsequent ones
            Response memory response = quoteExactOutputSingle(
                x.tokenIn,
                x.tokenOut,
                abi.encode(x.tokenIn < x.tokenOut, address(this), true, -amountOut.toInt256()),
                path
            );

            sqrtPriceX96AfterList[i] = response.sqrtPriceX96After;
            initializedTicksCrossedList[i] = response.initializedTicksCrossed;
            amountOut = response.amount;
            gasEstimate += response.gasEstimate;
            i++;

            // decide whether to continue or terminate
            if (path.hasMultiplePools()) {
                path = path.skipToken();
            } else {
                return (vault.toAmount(x.tokenIn, amountOut, false), sqrtPriceX96AfterList, initializedTicksCrossedList, gasEstimate);
            }
        }
    }
}
