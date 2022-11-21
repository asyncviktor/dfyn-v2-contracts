// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity >=0.8.0;
pragma abicoder v2;

import "../libraries/PoolHelper.sol";
import "../base/PeripheryImmutableState.sol";
import "../interfaces/IConcentratedLiquidityPool.sol";
import "../interfaces/IDfynV2CallBack.sol";
import "../libraries/Path.sol";
import "../libraries/SafeCast.sol";
//import "../interfaces/IQuoterV2.sol";
import "../libraries/CallbackValidation.sol";
import "../libraries/TickMath.sol";
import "../interfaces/IDfynRouter.sol";
import "../interfaces/IPool.sol";
import "../libraries/TickCounter.sol";

import "hardhat/console.sol";

/// @title Provides quotes for swaps
/// @notice Allows getting the expected amount out or amount in for a given swap without executing the swap
/// @dev These functions are not gas efficient and should _not_ be called on chain. Instead, optimistically execute
/// the swap and check the amounts in the callback.
contract QuoterV2 is IDfynV2CallBack, IDfynRouter, PeripheryImmutableState {
    using PathLib for bytes;
    using SafeCast for uint256;

    //   using PoolTicksCounter for IConcentratedLiquidityPool;

    constructor(address _factory, address _WETH9) PeripheryImmutableState(_factory, _WETH9) {
        console.log("Calling constructor");
    }

    struct Response {
        uint256 amountOut;
        uint160 sqrtPriceX96After;
        uint32 initializedTicksCrossed;
        uint256 gasEstimate;
    }

    function getPool(address tokenIn, address tokenOut) private view returns (IConcentratedLiquidityPool) {
        if (tokenIn > tokenOut) (tokenIn, tokenOut) = (tokenOut, tokenIn);
        return IConcentratedLiquidityPool(PoolHelper.computeAddress(factory, tokenIn, tokenOut));
    }

    ///@inheritdoc IDfynV2CallBack
    function swapCallBack(
        address _pool,
        address tokenIn,
        address tokenOut,
        uint256 amountOut
    ) external view override {
        if (tokenIn > tokenOut) (tokenIn, tokenOut) = (tokenOut, tokenIn);
        CallbackValidation.verifyCallback(factory, tokenIn, tokenOut);
        IConcentratedLiquidityPool pool = IConcentratedLiquidityPool(_pool);
        //address pooladdr = address(pool);
        (uint160 sqrtPriceX96After, ) = pool.getPriceAndNearestTicks();

        int24 tickAfter = TickMath.getTickAtSqrtRatio(sqrtPriceX96After);
        assembly {
            let ptr := mload(0x40)
            mstore(ptr, amountOut)
            mstore(add(ptr, 0x20), sqrtPriceX96After)
            mstore(add(ptr, 0x40), tickAfter)
            revert(ptr, 96)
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
            amountOut: amount,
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
        Data memory params
    ) public returns (Response memory response) {
        IConcentratedLiquidityPool pool = getPool(tokenIn, tokenOut);
        console.log("Pool address in Quoter: ", address(pool));
        // IConcentratedLiquidityPool pool = IConcentratedLiquidityPool(params.pool);
        // params.zeroForOne = tokenIn < tokenOut;
        uint256 gasBefore = gasleft();
        try IPool(address(pool)).swap(abi.encode(params.zeroForOne, params.recipient, params.unwrapVault, params.amountIn)) {} catch (
            bytes memory reason
        ) {
            uint256 gasEstimate = gasBefore - gasleft();
            response = handleRevert(reason, pool, gasEstimate);
        }
    }

    function quoteExactInput(bytes memory path, bytes calldata data)
        public
        returns (
            uint256 amountOut,
            uint160[] memory sqrtPriceX96AfterList,
            uint32[] memory initializedTicksCrossedList,
            uint256 gasEstimate
        )
    {
        sqrtPriceX96AfterList = new uint160[](path.numPools());
        initializedTicksCrossedList = new uint32[](path.numPools());
        (bool zeroForOne, address recipient, bool unwrapVault, uint256 amountIn) = abi.decode(data, (bool, address, bool, uint256));

        uint256 i = 0;
        while (true) {
            (address tokenIn, address tokenOut) = path.decodeFirstPool();
            console.log("Token addresses in Quoter", tokenIn, tokenOut);
            // the outputs of prior swaps become the inputs to subsequent ones
            Response memory response = quoteExactInputSingle(
                tokenIn,
                tokenOut,
                Data({zeroForOne: zeroForOne, recipient: recipient, unwrapVault: unwrapVault, amountIn: amountIn})
            );
            {
                sqrtPriceX96AfterList[i] = response.sqrtPriceX96After;
                initializedTicksCrossedList[i] = response.initializedTicksCrossed;
                amountIn = response.amountOut;
                gasEstimate += response.gasEstimate;
                unchecked {
                    i++;
                }

                // decide whether to continue or terminate
                if (!path.hasMultiplePools()) return (amountIn, sqrtPriceX96AfterList, initializedTicksCrossedList, gasEstimate);
                path = path.skipToken();
            }
        }
    }
}
