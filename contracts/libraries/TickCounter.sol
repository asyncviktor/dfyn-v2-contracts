// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity >=0.8.0;
import "../interfaces/IConcentratedLiquidityPool.sol";

library TickCounter {
    int24 internal constant MIN_TICK = -887272;
    /// @dev The maximum tick that may be passed to #getSqrtRatioAtTick computed from log base 1.0001 of 2**128 - 1.
    int24 internal constant MAX_TICK = -MIN_TICK;

    function countTicks(
        IConcentratedLiquidityPool pool,
        int24 tickBefore,
        int24 tickAfter
    ) internal view returns (uint32 count) {
        int24 ticksCrossed = 0;

        if (tickAfter > tickBefore) {
            ticksCrossed = tickBefore;
            while (tickAfter >= ticksCrossed) {
                ticksCrossed = pool.ticks(ticksCrossed).nextTick;
                unchecked {
                    count += 1;
                }
                if (ticksCrossed == MAX_TICK) break;
            }
        } else {
            ticksCrossed = tickBefore;
            while (ticksCrossed <= tickAfter) {
                ticksCrossed = pool.ticks(ticksCrossed).previousTick;
                unchecked {
                    count += 1;
                }
                if (ticksCrossed == MIN_TICK) break;
            }
        }
    }
}
