// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;

import "../../interfaces/IConcentratedLiquidityPool.sol";
import "../../libraries/TickMath.sol";
import "../../libraries/Ticks.sol";

/// @notice Dfyn Concentrated Liquidity Pool periphery contract to read state.
contract ConcentratedLiquidityPoolHelper {
    struct SimpleTick {
        int24 index;
        uint128 liquidity;
    }

    function getTickState(IConcentratedLiquidityPool pool, uint24 tickCount) external view returns (SimpleTick[] memory) {
        SimpleTick[] memory ticks = new SimpleTick[](tickCount); // todo save tickCount in the core contract

        IConcentratedLiquidityPool.Tick memory tick;
        uint24 i;
        int24 current = TickMath.MIN_TICK;

        while (current != TickMath.MAX_TICK) {
            tick = pool.ticks(current);
            ticks[i++] = SimpleTick({index: current, liquidity: tick.liquidity});
            current = tick.nextTick;
        }

        tick = pool.ticks(current);
        ticks[i] = SimpleTick({index: TickMath.MAX_TICK, liquidity: tick.liquidity});

        return ticks;
    }

    function getLowerOldAndUpperOld(
        IConcentratedLiquidityPool pool,
        int24 lower,
        int24 upper
    ) external view returns (int24, int24) {
        (int24 lowerOld, int24 upperOld) = (TickMath.MIN_TICK, lower);
        int24 current = TickMath.MIN_TICK;
        IConcentratedLiquidityPool.Tick memory tick;

        while (current != TickMath.MAX_TICK) {
            tick = pool.ticks(current);
            if (current < lower) {
                lowerOld = current;
            }
            if (current > upperOld && current < upper) {
                upperOld = current;
            }
            if (current >= upper) {
                return (lowerOld, upperOld);
            }
            current = tick.nextTick;
        }
        return (lowerOld, upperOld);
    }

    function getLowerOldAndUpperOldLimit(IConcentratedLiquidityPool pool, int24 limitTick) external view returns (int24, int24) {
        (int24 lowerOld, int24 upperOld) = (TickMath.MIN_TICK, TickMath.MAX_TICK);
        int24 current = TickMath.MIN_TICK;
        require(limitTick != TickMath.MIN_TICK && limitTick != TickMath.MAX_TICK, "Invalid limit tick");
        IConcentratedLiquidityPool.Tick memory tick;

        while (current <= TickMath.MAX_TICK) {
            tick = pool.ticks(current);
            if (current > limitTick) {
                lowerOld = tick.previousTick;
                if (lowerOld == limitTick && lowerOld != TickMath.MIN_TICK) lowerOld = pool.ticks(lowerOld).previousTick;
                upperOld = current;
                return (lowerOld, upperOld);
            }
            current = tick.nextTick;
        }
        return (lowerOld, upperOld);
    }
}
