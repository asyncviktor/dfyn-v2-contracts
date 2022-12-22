// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity >=0.8.0;
// import "../interfaces/IConcentratedLiquidityPool.sol";
import "../interfaces/ILimitOrder.sol";
import "../libraries/Ticks.sol";
import "../libraries/TickMath.sol";

library Validators {
    error Locked();
    error InvalidTick();
    error LowerEven();
    error UpperOdd();

    function _ensureTickSpacing(
        int24 lower,
        int24 upper,
        uint24 tickSpacing
    ) external pure {
        if (lower != TickMath.MIN_TICK) {
            if (lower % int24(tickSpacing) != 0) revert InvalidTick();
            if ((lower / int24(tickSpacing)) % 2 != 0) revert LowerEven();
        }

        if (upper != TickMath.MAX_TICK) {
            if (upper % int24(tickSpacing) != 0) revert InvalidTick();
            if ((upper / int24(tickSpacing)) % 2 == 0) revert UpperOdd();
        }
    }

    function _ensureValidLimitOrderTick(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        mapping(int24 => IConcentratedLiquidityPoolStruct.LimitOrderTickData) storage limitOrderTicks,
        uint24 tickSpacing,
        int24 _limitOrderTick,
        int24 lowerOld,
        int24 upperOld
    ) internal view {
        if (_limitOrderTick % int24(tickSpacing) != 0) revert InvalidTick();
        require(
            lowerOld == TickMath.MIN_TICK ||
                ticks[lowerOld].liquidity != 0 ||
                limitOrderTicks[lowerOld].token0Liquidity != 0 ||
                limitOrderTicks[lowerOld].token1Liquidity != 0 ||
                limitOrderTicks[lowerOld].isActive,
            "E5"
        );
        require(
            upperOld == TickMath.MAX_TICK ||
                ticks[upperOld].liquidity != 0 ||
                limitOrderTicks[upperOld].token0Liquidity != 0 ||
                limitOrderTicks[upperOld].token1Liquidity != 0 ||
                limitOrderTicks[upperOld].isActive,
            "E6"
        );
        require(lowerOld < upperOld && _limitOrderTick > lowerOld && _limitOrderTick < upperOld, "E7");
    }
}
