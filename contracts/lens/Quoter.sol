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

/// @title Provides quotes for swaps
/// @notice Allows getting the expected amount out or amount in for a given swap without executing the swap
/// @dev These functions are not gas efficient and should _not_ be called on chain. Instead, optimistically execute
/// the swap and check the amounts in the callback.
contract QuoterV2 is IDfynV2CallBack, IDfynRouter, PeripheryImmutableState {
    using PathLib for bytes;
    using SafeCast for uint256;

    //   using PoolTicksCounter for IConcentratedLiquidityPool;

    constructor(address _factory, address _WETH9) PeripheryImmutableState(_factory, _WETH9) {}

    function getPool(address tokenIn, address tokenOut) private view returns (IConcentratedLiquidityPool) {
        return IConcentratedLiquidityPool(PoolHelper.computeAddress(factory, tokenIn, tokenOut));
    }

    ///@inheritdoc IDfynV2CallBack
    function swapCallBack(
        address tokenIn,
        address tokenOut,
        uint256 amountOut,
        uint160 price,
        int24 tick
    ) external view override {
        require(amountOut >= 0); // swaps entirely within 0-liquidity regions are not supported

        //(address tokenIn, address tokenOut) = path.decodeFirstPool();
        //CallbackValidation.verifyCallback(factory, tokenIn, tokenOut);

        IConcentratedLiquidityPool pool = getPool(tokenIn, tokenOut);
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
        int24 tickAfter;
        (uint160 sqrtPriceX96Before, ) = pool.getPriceAndNearestTicks();
        int24 tickBefore = TickMath.getTickAtSqrtRatio(sqrtPriceX96Before);

        (amount, sqrtPriceX96After, tickAfter) = parseRevertReason(reason);

        initializedTicksCrossed = TickCounter.countTicks(pool, tickBefore, tickAfter);

        return (amount, sqrtPriceX96After, initializedTicksCrossed, gasEstimate);
    }

    function quoteExactInputSingle(
        address tokenIn,
        address tokenOut,
        Data memory params
    )
        internal
        returns (
            uint256 amountOut,
            uint160 sqrtPriceX96After,
            uint32 initializedTicksCrossed,
            uint256 gasEstimate
        )
    {
        IConcentratedLiquidityPool pool = getPool(tokenIn, tokenOut);
        params.zeroForOne = tokenIn < tokenOut;
        uint256 gasBefore = gasleft();
        try IPool(address(pool)).swap(abi.encodePacked(params.zeroForOne, params.recipient, params.unwrapVault, params.amountIn)) {} catch (
            bytes memory reason
        ) {
            gasEstimate = gasBefore - gasleft();
            return handleRevert(reason, pool, gasEstimate);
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

            // the outputs of prior swaps become the inputs to subsequent ones
            (uint256 _amountOut, uint160 _sqrtPriceX96After, uint32 _initializedTicksCrossed, uint256 _gasEstimate) = quoteExactInputSingle(
                tokenIn,
                tokenOut,
                Data({zeroForOne: zeroForOne, recipient: recipient, unwrapVault: unwrapVault, amountIn: amountIn})
            );

            sqrtPriceX96AfterList[i] = _sqrtPriceX96After;
            initializedTicksCrossedList[i] = _initializedTicksCrossed;
            amountIn = _amountOut;
            gasEstimate += _gasEstimate;
            i++;

            // decide whether to continue or terminate
            if (path.hasMultiplePools()) {
                path = path.skipToken();
            } else {
                return (amountIn, sqrtPriceX96AfterList, initializedTicksCrossedList, gasEstimate);
            }
        }
    }
}
