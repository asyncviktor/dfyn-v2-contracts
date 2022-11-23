// SPDX-License-Identifier: GPL-2.0-or-later

pragma solidity >=0.8.0;

import "./TickMath.sol";
import "./FullMath.sol";
import "../interfaces/IConcentratedLiquidityPool.sol";
import "../interfaces/ILimitOrder.sol";

/// @notice Tick management library for ranged liquidity.
library Ticks {
    function getMaxLiquidity(uint24 _tickSpacing) public pure returns (uint128) {
        return type(uint128).max / uint128(uint24(TickMath.MAX_TICK) / (2 * uint24(_tickSpacing)));
    }

    function cross(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        int24 nextTickToCross,
        uint160 secondsGrowthGlobal,
        uint256 currentLiquidity,
        uint256 feeGrowthGlobalA,
        uint256 feeGrowthGlobalB,
        bool zeroForOne,
        uint24 tickSpacing
    ) internal returns (uint256, int24) {
        ticks[nextTickToCross].secondsGrowthOutside = secondsGrowthGlobal - ticks[nextTickToCross].secondsGrowthOutside;

        if (zeroForOne) {
            // Moving backwards through the linked list.
            // Liquidity cannot overflow due to the MAX_TICK_LIQUIDITY requirement.
            unchecked {
                if ((nextTickToCross / int24(tickSpacing)) % 2 == 0) {
                    currentLiquidity -= ticks[nextTickToCross].liquidity;
                } else {
                    currentLiquidity += ticks[nextTickToCross].liquidity;
                }
            }
            ticks[nextTickToCross].feeGrowthOutside0 = feeGrowthGlobalB - ticks[nextTickToCross].feeGrowthOutside0;
            ticks[nextTickToCross].feeGrowthOutside1 = feeGrowthGlobalA - ticks[nextTickToCross].feeGrowthOutside1;
            nextTickToCross = ticks[nextTickToCross].previousTick;
        } else {
            // Moving forwards through the linked list.
            unchecked {
                if ((nextTickToCross / int24(tickSpacing)) % 2 == 0) {
                    currentLiquidity += ticks[nextTickToCross].liquidity;
                } else {
                    currentLiquidity -= ticks[nextTickToCross].liquidity;
                }
            }
            ticks[nextTickToCross].feeGrowthOutside1 = feeGrowthGlobalB - ticks[nextTickToCross].feeGrowthOutside1;
            ticks[nextTickToCross].feeGrowthOutside0 = feeGrowthGlobalA - ticks[nextTickToCross].feeGrowthOutside0;
            nextTickToCross = ticks[nextTickToCross].nextTick;
        }
        return (currentLiquidity, nextTickToCross);
    }

    function insert(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        mapping(int24 => ILimitOrderStruct.LimitOrderTickData) storage limitOrderTicks,
        uint256 feeGrowthGlobal0,
        uint256 feeGrowthGlobal1,
        uint160 secondsGrowthGlobal,
        int24 lowerOld,
        int24 lower,
        int24 upperOld,
        int24 upper,
        IConcentratedLiquidityPoolStruct.InsertTickParams memory data
    ) public returns (int24, uint256) {
        require(lower < upper, "WRONG_ORDER");
        require(TickMath.MIN_TICK <= lower, "LOWER_RANGE");
        require(upper <= TickMath.MAX_TICK, "UPPER_RANGE");

        {
            // Stack overflow.
            uint128 currentLowerLiquidity = ticks[lower].liquidity;
            if (
                currentLowerLiquidity != 0 ||
                lower == TickMath.MIN_TICK ||
                limitOrderTicks[lower].token0Liquidity != 0 ||
                limitOrderTicks[lower].token1Liquidity != 0
            ) {
                // We are adding liquidity to an existing tick.
                ticks[lower].liquidity = currentLowerLiquidity + data.amount;
            } else {
                // We are inserting a new tick.
                IConcentratedLiquidityPoolStruct.Tick storage old = ticks[lowerOld];
                int24 oldNextTick = old.nextTick;

                require((old.liquidity != 0 || lowerOld == TickMath.MIN_TICK) && lowerOld < lower && lower < oldNextTick, "LOWER_ORDER");

                if (lower <= data.nearestTick) {
                    ticks[lower] = IConcentratedLiquidityPoolStruct.Tick(
                        lowerOld,
                        oldNextTick,
                        data.amount,
                        feeGrowthGlobal0,
                        feeGrowthGlobal1,
                        secondsGrowthGlobal
                    );
                } else {
                    ticks[lower] = IConcentratedLiquidityPoolStruct.Tick(lowerOld, oldNextTick, data.amount, 0, 0, 0);
                }

                old.nextTick = lower;
                ticks[oldNextTick].previousTick = lower;
                unchecked {
                    data.tickCount++;
                }
            }
        }

        uint128 currentUpperLiquidity = ticks[upper].liquidity;
        if (
            currentUpperLiquidity != 0 ||
            upper == TickMath.MAX_TICK ||
            limitOrderTicks[upper].token0Liquidity != 0 ||
            limitOrderTicks[upper].token1Liquidity != 0
        ) {
            // We are adding liquidity to an existing tick.
            ticks[upper].liquidity = currentUpperLiquidity + data.amount;
        } else {
            // Inserting a new tick.
            IConcentratedLiquidityPoolStruct.Tick storage old = ticks[upperOld];
            int24 oldNextTick = old.nextTick;

            require(old.liquidity != 0 && oldNextTick > upper && upperOld < upper, "UPPER_ORDER");

            if (upper <= data.nearestTick) {
                ticks[upper] = IConcentratedLiquidityPoolStruct.Tick(
                    upperOld,
                    oldNextTick,
                    data.amount,
                    feeGrowthGlobal0,
                    feeGrowthGlobal1,
                    secondsGrowthGlobal
                );
            } else {
                ticks[upper] = IConcentratedLiquidityPoolStruct.Tick(upperOld, oldNextTick, data.amount, 0, 0, 0);
            }
            old.nextTick = upper;
            ticks[oldNextTick].previousTick = upper;
            unchecked {
                data.tickCount++;
            }
        }

        int24 tickAtPrice = TickMath.getTickAtSqrtRatio(data.currentPrice);

        if (data.nearestTick < upper && upper <= tickAtPrice) {
            unchecked {
                data.nearestTick = upper;
            }
        } else if (data.nearestTick < lower && lower <= tickAtPrice) {
            unchecked {
                data.nearestTick = lower;
            }
        }

        return (data.nearestTick, data.tickCount);
    }

    function remove(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        mapping(int24 => ILimitOrderStruct.LimitOrderTickData) storage limitOrderTicks,
        int24 lower,
        int24 upper,
        uint128 amount,
        int24 nearestTick,
        uint256 tickCount
    ) public returns (int24, uint256) {
        IConcentratedLiquidityPoolStruct.Tick storage current = ticks[lower];

        if (
            lower != TickMath.MIN_TICK &&
            current.liquidity == amount &&
            limitOrderTicks[lower].token0Liquidity == 0 &&
            limitOrderTicks[lower].token1Liquidity == 0
        ) {
            // Delete lower tick.
            IConcentratedLiquidityPoolStruct.Tick storage previous = ticks[current.previousTick];
            IConcentratedLiquidityPoolStruct.Tick storage next = ticks[current.nextTick];

            previous.nextTick = current.nextTick;
            next.previousTick = current.previousTick;

            if (nearestTick == lower) nearestTick = current.previousTick;

            delete ticks[lower];
            unchecked {
                tickCount--;
            }
        } else {
            unchecked {
                current.liquidity -= amount;
            }
        }

        current = ticks[upper];

        if (
            upper != TickMath.MAX_TICK &&
            current.liquidity == amount &&
            limitOrderTicks[upper].token0Liquidity == 0 &&
            limitOrderTicks[upper].token1Liquidity == 0
        ) {
            // Delete upper tick.
            IConcentratedLiquidityPoolStruct.Tick storage previous = ticks[current.previousTick];
            IConcentratedLiquidityPoolStruct.Tick storage next = ticks[current.nextTick];

            previous.nextTick = current.nextTick;
            next.previousTick = current.previousTick;

            if (nearestTick == upper) nearestTick = current.previousTick;

            delete ticks[upper];
            unchecked {
                tickCount--;
            }
        } else {
            unchecked {
                current.liquidity -= amount;
            }
        }

        return (nearestTick, tickCount);
    }

    function insertLimitOrderTick(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        mapping(int24 => ILimitOrderStruct.LimitOrderTickData) storage limitOrderTicks,
        ILimitOrderStruct.CreateLImitOrderParams memory params
    ) public returns (uint256, int24) {
        int24 tick = params.tick;
        int24 lowerOld = params.lowerOld;
        int24 upperOld = params.upperOld;
        bool zeroForOne = params.zeroForOne;
        uint256 amountIn = params.amountIn;
        uint128 currentNormalLiquidity = ticks[tick].liquidity;
        uint256 token0limitOrderLiquidity = limitOrderTicks[tick].token0Liquidity;
        uint256 token1limitOrderLiquidity = limitOrderTicks[tick].token1Liquidity;
        if (
            currentNormalLiquidity != 0 ||
            token0limitOrderLiquidity != 0 ||
            token1limitOrderLiquidity != 0 ||
            tick == TickMath.MAX_TICK ||
            tick == TickMath.MIN_TICK
        ) {
            if (zeroForOne) {
                token0limitOrderLiquidity += amountIn;
            } else {
                token1limitOrderLiquidity += amountIn;
            }
        } else {
            // We are inserting a new tick.
            IConcentratedLiquidityPoolStruct.Tick storage oldLower = ticks[lowerOld];

            IConcentratedLiquidityPoolStruct.Tick storage oldUpper = ticks[upperOld];

            require(
                (oldLower.liquidity != 0 || lowerOld == TickMath.MIN_TICK) &&
                    (oldUpper.liquidity != 0 || upperOld == TickMath.MAX_TICK) &&
                    (lowerOld < tick) &&
                    (tick < oldLower.nextTick) &&
                    (oldUpper.nextTick > tick) &&
                    (upperOld > tick),
                "LUO"
            );

            if (zeroForOne) {
                token0limitOrderLiquidity = amountIn;
            } else {
                token1limitOrderLiquidity = amountIn;
            }

            ticks[tick] = IConcentratedLiquidityPoolStruct.Tick(lowerOld, upperOld, 0, 0, 0, 0);
            oldLower.nextTick = tick;
            ticks[upperOld].previousTick = tick;

            int24 tickAtPrice = TickMath.getTickAtSqrtRatio(params.price);

            if (params.nearestTick < tick && tick <= tickAtPrice) {
                params.nearestTick = tick;
            }
            unchecked {
                params.tickCount++;
            }
        }

        if (zeroForOne) {
            limitOrderTicks[tick].token0Liquidity = token0limitOrderLiquidity;
        } else {
            limitOrderTicks[tick].token1Liquidity = token1limitOrderLiquidity;
        }
        return (params.tickCount, params.nearestTick);
    }

    function claimLimitOrderTick(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        mapping(int24 => ILimitOrderStruct.LimitOrderTickData) storage limitOrderTicks,
        int24 tick,
        bool zeroForOne,
        uint256 amount,
        int24 nearestTick,
        uint256 tickCount
    ) public returns (int24, uint256) {
        IConcentratedLiquidityPoolStruct.Tick storage current = ticks[tick];
        if (zeroForOne) {
            limitOrderTicks[tick].token1Claimable -= amount;
        } else {
            limitOrderTicks[tick].token0Claimable -= amount;
        }
        if (
            current.nextTick != current.previousTick &&
            current.liquidity == 0 &&
            tick != TickMath.MIN_TICK &&
            tick != TickMath.MAX_TICK &&
            limitOrderTicks[tick].token0Liquidity == 0 &&
            limitOrderTicks[tick].token1Liquidity == 0
        ) {
            // Delete lower tick.
            IConcentratedLiquidityPoolStruct.Tick storage previous = ticks[current.previousTick];
            IConcentratedLiquidityPoolStruct.Tick storage next = ticks[current.nextTick];

            previous.nextTick = current.nextTick;
            next.previousTick = current.previousTick;

            if (nearestTick == tick) nearestTick = current.previousTick;

            delete ticks[tick];
            unchecked {
                tickCount--;
            }
        }
        return (nearestTick, tickCount);
    }

    function cancelLimitOrderTick(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        mapping(int24 => ILimitOrderStruct.LimitOrderTickData) storage limitOrderTicks,
        int24 tick,
        bool zeroForOne,
        uint256 amount,
        int24 nearestTick,
        uint256 tickCount
    ) public returns (int24, uint256) {
        IConcentratedLiquidityPoolStruct.Tick storage current = ticks[tick];
        if (zeroForOne) {
            limitOrderTicks[tick].token0Liquidity -= amount;
        } else {
            limitOrderTicks[tick].token1Liquidity -= amount;
        }

        if (
            current.nextTick != current.previousTick &&
            current.liquidity == 0 &&
            tick != TickMath.MIN_TICK &&
            tick != TickMath.MAX_TICK &&
            limitOrderTicks[tick].token0Liquidity == 0 &&
            limitOrderTicks[tick].token1Liquidity == 0
        ) {
            // Delete lower tick.
            IConcentratedLiquidityPoolStruct.Tick storage previous = ticks[current.previousTick];
            IConcentratedLiquidityPoolStruct.Tick storage next = ticks[current.nextTick];

            previous.nextTick = current.nextTick;
            next.previousTick = current.previousTick;

            if (nearestTick == tick) nearestTick = current.previousTick;

            delete ticks[tick];
            unchecked {
                tickCount--;
            }
        }
        return (nearestTick, tickCount);
    }

    function excecuteLimitOrder(
        mapping(int24 => ILimitOrderStruct.LimitOrderTickData) storage limitOrderTicks,
        ILimitOrderStruct.ExecuteLimitOrderParams memory params,
        uint256 limitOrderLiquidity
    )
        public
        returns (
            uint256,
            uint256,
            uint256,
            bool
        )
    {
        // bool exactIn = true;
        uint256 limitFee = 0;
        if (!params.exactIn) {
            /**
            if OA < LOL
                IA = ZO ? OA/P^2 : OA*P^2
                OA = 0
                UPDATE TICK
            else
                IA = ZO ? LOL/P^2 : LOL*P^2
                OA -= LOL
                UPDATE TICK
             */
            uint256 limitOrderAmountIn;
            if (params.amountOut <= limitOrderLiquidity) {
                limitOrderAmountIn = params.zeroForOne
                    ? FullMath.mulDiv(FullMath.mulDiv(params.amountOut, 2**96, params.sqrtpriceX96), 2**96, params.sqrtpriceX96)
                    : FullMath.mulDiv(FullMath.mulDiv(params.amountOut, params.sqrtpriceX96, 2**96), params.sqrtpriceX96, 2**96);
                if (params.zeroForOne) {
                    limitOrderTicks[params.tick].token1Liquidity -= params.amountOut;
                    limitOrderTicks[params.tick].token0Claimable += limitOrderAmountIn;
                } else {
                    limitOrderTicks[params.tick].token0Liquidity -= params.amountOut;
                    limitOrderTicks[params.tick].token1Claimable += limitOrderAmountIn;
                }
                params.amountOut = 0;
                params.cross = false;
            } else {
                limitOrderAmountIn = params.zeroForOne
                    ? FullMath.mulDiv(FullMath.mulDiv(limitOrderLiquidity, 2**96, params.sqrtpriceX96), 2**96, params.sqrtpriceX96)
                    : FullMath.mulDiv(FullMath.mulDiv(limitOrderLiquidity, params.sqrtpriceX96, 2**96), params.sqrtpriceX96, 2**96);
                if (params.zeroForOne) {
                    limitOrderTicks[params.tick].token1Liquidity = 0;
                    limitOrderTicks[params.tick].token0Claimable += limitOrderAmountIn;
                } else {
                    limitOrderTicks[params.tick].token0Liquidity = 0;
                    limitOrderTicks[params.tick].token1Claimable += limitOrderAmountIn;
                }
                params.amountOut = params.amountOut - limitOrderLiquidity;
            }
            limitFee = FullMath.mulDivRoundingUp(limitOrderAmountIn, params.limitOrderFee, 1e6 - params.limitOrderFee);
            params.amountIn = limitOrderAmountIn + limitFee;
        } else {
            uint256 amountIn = params.amountIn;
            params.amountIn = FullMath.mulDiv(uint256(amountIn), 1e6 - params.limitOrderFee, 1e6);
            uint256 limitOrderAmountOut = params.zeroForOne
                ? FullMath.mulDiv(FullMath.mulDiv(params.amountIn, params.sqrtpriceX96, 2**96), params.sqrtpriceX96, 2**96)
                : FullMath.mulDiv(FullMath.mulDiv(params.amountIn, 2**96, params.sqrtpriceX96), 2**96, params.sqrtpriceX96);
            uint256 limitOrderAmountIn = (limitOrderLiquidity < limitOrderAmountOut)
                ? (
                    params.zeroForOne
                        ? FullMath.mulDiv(FullMath.mulDiv(limitOrderLiquidity, 2**96, params.sqrtpriceX96), 2**96, params.sqrtpriceX96)
                        : FullMath.mulDiv(FullMath.mulDiv(limitOrderLiquidity, params.sqrtpriceX96, 2**96), params.sqrtpriceX96, 2**96)
                )
                : 0;
            if (limitOrderLiquidity >= limitOrderAmountOut) {
                if (params.zeroForOne) {
                    limitOrderTicks[params.tick].token1Liquidity -= limitOrderAmountOut;
                    limitOrderTicks[params.tick].token0Claimable += params.amountIn;
                } else {
                    limitOrderTicks[params.tick].token0Liquidity -= limitOrderAmountOut;
                    limitOrderTicks[params.tick].token1Claimable += params.amountIn;
                }
                limitFee = amountIn - params.amountIn;
                params.amountIn = 0;
                params.amountOut = limitOrderAmountOut;
                params.cross = false;
            } else {
                params.amountIn -= limitOrderAmountIn;
                limitFee = FullMath.mulDivRoundingUp(limitOrderAmountIn, params.limitOrderFee, 1e6);
                if (limitFee > params.amountIn) {
                    limitFee = params.amountIn;
                    params.amountIn = 0;
                } else {
                    params.amountIn -= limitFee;
                }
                if (params.zeroForOne) {
                    limitOrderTicks[params.tick].token1Liquidity = 0;
                    limitOrderTicks[params.tick].token0Claimable += limitOrderAmountIn;
                } else {
                    limitOrderTicks[params.tick].token0Liquidity = 0;
                    limitOrderTicks[params.tick].token1Claimable += limitOrderAmountIn;
                }
                params.amountOut = limitOrderLiquidity;
            }
        }
        return (limitFee, params.amountIn, params.amountOut, params.cross);
    }
}
