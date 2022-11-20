// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity >=0.8.0;
import "../interfaces/IConcentratedLiquidityPool.sol";
import "hardhat/console.sol";

library TickCounter {
    function countTicks(
        IConcentratedLiquidityPool pool,
        int24 tickBefore,
        int24 tickAfter
    ) internal view returns (uint32 count) {
        int24 ticksCrossed = 0;

        if (tickAfter > tickBefore) {
            while (tickAfter >= ticksCrossed) {
                ticksCrossed = pool.ticks(tickBefore).nextTick;
                unchecked {
                    count += 1;
                }
            }
        } else {
            while (ticksCrossed <= tickAfter) {
                ticksCrossed = pool.ticks(tickBefore).previousTick;
                unchecked {
                    count += 1;
                }
            }
        }
    }
}
