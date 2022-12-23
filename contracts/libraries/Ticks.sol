// SPDX-License-Identifier: GPL-2.0-or-later

pragma solidity >=0.8.0;

import "./TickMath.sol";
import "./FullMath.sol";
import "./Validators.sol";
// import "../interfaces/IConcentratedLiquidityPool.sol";
import "../interfaces/ILimitOrder.sol";

/// @notice Tick management library for ranged liquidity.
library Ticks {
    struct TickCache {
        uint256 limitFee;
        uint256 limitOrderAmountIn;
        uint256 amountIn;
        uint256 amountInRemaining;
        uint256 limitOrderAmountOut;
        uint256 tokenLiquidity;
        uint256 tokenClaimable;
        uint256 tokenClaimableGrowth;
    }

    struct TickCrossRequest {
        int24 nextTickToCross;
        uint256 currentLiquidity;
    }

    function getMaxLiquidity(uint24 _tickSpacing) public pure returns (uint128) {
        return type(uint128).max / uint128(uint24(TickMath.MAX_TICK) / (2 * uint24(_tickSpacing)));
    }

    function cross(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        TickCrossRequest memory request,
        uint160 secondsGrowthGlobal,
        uint256 feeGrowthGlobalA,
        uint256 feeGrowthGlobalB,
        bool zeroForOne,
        uint24 tickSpacing
    ) internal returns (uint256, int24) {
        if ((ticks[request.nextTickToCross].liquidity != 0)) {
            ticks[request.nextTickToCross].secondsGrowthOutside = secondsGrowthGlobal - ticks[request.nextTickToCross].secondsGrowthOutside;
            if (zeroForOne) {
                // Moving backwards through the linked list.
                // Liquidity cannot overflow due to the MAX_TICK_LIQUIDITY requirement.
                unchecked {
                    if ((request.nextTickToCross / int24(tickSpacing)) % 2 == 0) {
                        request.currentLiquidity -= ticks[request.nextTickToCross].liquidity;
                    } else {
                        request.currentLiquidity += ticks[request.nextTickToCross].liquidity;
                    }
                }
                ticks[request.nextTickToCross].feeGrowthOutside0 = feeGrowthGlobalB - ticks[request.nextTickToCross].feeGrowthOutside0;
                ticks[request.nextTickToCross].feeGrowthOutside1 = feeGrowthGlobalA - ticks[request.nextTickToCross].feeGrowthOutside1;
                request.nextTickToCross = ticks[request.nextTickToCross].previousTick;
            } else {
                // Moving forwards through the linked list.
                unchecked {
                    if ((request.nextTickToCross / int24(tickSpacing)) % 2 == 0) {
                        request.currentLiquidity += ticks[request.nextTickToCross].liquidity;
                    } else {
                        request.currentLiquidity -= ticks[request.nextTickToCross].liquidity;
                    }
                }
                ticks[request.nextTickToCross].feeGrowthOutside1 = feeGrowthGlobalB - ticks[request.nextTickToCross].feeGrowthOutside1;
                ticks[request.nextTickToCross].feeGrowthOutside0 = feeGrowthGlobalA - ticks[request.nextTickToCross].feeGrowthOutside0;
                request.nextTickToCross = ticks[request.nextTickToCross].nextTick;
            }
        } else {
            if (zeroForOne) {
                request.nextTickToCross = ticks[request.nextTickToCross].previousTick;
            } else {
                request.nextTickToCross = ticks[request.nextTickToCross].nextTick;
            }
        }

        return (request.currentLiquidity, request.nextTickToCross);
    }

    function insert(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        mapping(int24 => IConcentratedLiquidityPoolStruct.LimitOrderTickData) storage limitOrderTicks,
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
            if (currentLowerLiquidity != 0 || lower == TickMath.MIN_TICK || limitOrderTicks[lower].isActive) {
                // We are adding liquidity to an existing tick.
                ticks[lower].liquidity = currentLowerLiquidity + data.amount;
                if (currentLowerLiquidity == 0) {
                    if (lower <= data.tickAtPrice) {
                        ticks[lower].feeGrowthOutside0 = feeGrowthGlobal0;
                        ticks[lower].feeGrowthOutside1 = feeGrowthGlobal1;
                        ticks[lower].secondsGrowthOutside = secondsGrowthGlobal;
                    }
                }
            } else {
                // We are inserting a new tick.
                IConcentratedLiquidityPoolStruct.Tick storage old = ticks[lowerOld];
                int24 oldNextTick = old.nextTick;

                require(
                    (old.liquidity != 0 || lowerOld == TickMath.MIN_TICK || limitOrderTicks[lowerOld].isActive) &&
                        lowerOld < lower &&
                        lower < oldNextTick,
                    "LOWER_ORDER"
                );

                if (lower <= data.tickAtPrice) {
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
        if (currentUpperLiquidity != 0 || upper == TickMath.MAX_TICK || limitOrderTicks[upper].isActive) {
            // We are adding liquidity to an existing tick.
            ticks[upper].liquidity = currentUpperLiquidity + data.amount;
            if (currentUpperLiquidity == 0 && upper != TickMath.MAX_TICK) {
                if (upper <= data.tickAtPrice) {
                    ticks[upper].feeGrowthOutside0 = feeGrowthGlobal0;
                    ticks[upper].feeGrowthOutside1 = feeGrowthGlobal1;
                    ticks[upper].secondsGrowthOutside = secondsGrowthGlobal;
                }
            }
        } else {
            // Inserting a new tick.
            IConcentratedLiquidityPoolStruct.Tick storage old = ticks[upperOld];
            int24 oldNextTick = old.nextTick;

            require(
                (old.liquidity != 0 || limitOrderTicks[upperOld].isActive || upperOld == TickMath.MAX_TICK) &&
                    oldNextTick > upper &&
                    upperOld < upper,
                "UPPER_ORDER"
            );

            if (upper <= data.tickAtPrice) {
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

        if (data.nearestTick < upper && upper <= data.tickAtPrice) {
            unchecked {
                data.nearestTick = upper;
            }
        } else if (data.nearestTick < lower && lower <= data.tickAtPrice) {
            unchecked {
                data.nearestTick = lower;
            }
        }

        return (data.nearestTick, data.tickCount);
    }

    function remove(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        mapping(int24 => IConcentratedLiquidityPoolStruct.LimitOrderTickData) storage limitOrderTicks,
        int24 lower,
        int24 upper,
        uint128 amount,
        int24 nearestTick,
        uint256 tickCount
    ) public returns (int24, uint256) {
        IConcentratedLiquidityPoolStruct.Tick storage current = ticks[lower];

        if (lower != TickMath.MIN_TICK && current.liquidity == amount && !limitOrderTicks[lower].isActive) {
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
            if (limitOrderTicks[lower].isActive && current.liquidity == 0) {
                current.feeGrowthOutside0 = 0;
                current.feeGrowthOutside1 = 0;
                current.secondsGrowthOutside = 0;
            }
        }

        current = ticks[upper];

        if (upper != TickMath.MAX_TICK && current.liquidity == amount && !limitOrderTicks[upper].isActive) {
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
            if (limitOrderTicks[upper].isActive && current.liquidity == 0) {
                current.feeGrowthOutside0 = 0;
                current.feeGrowthOutside1 = 0;
                current.secondsGrowthOutside = 0;
            }
        }

        return (nearestTick, tickCount);
    }

    function insertLimitOrderTick(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        mapping(int24 => IConcentratedLiquidityPoolStruct.LimitOrderTickData) storage limitOrderTicks,
        ILimitOrderStruct.CreateLimitOrderParams calldata params,
        uint24 tickSpacing
    ) public returns (uint256, int24) {
        Validators._ensureValidLimitOrderTick(ticks, limitOrderTicks, tickSpacing, params.tick, params.lowerOld, params.upperOld);

        int24 nearestTick = params.nearestTick;
        uint256 tickCount = params.tickCount;
        uint128 currentNormalLiquidity = ticks[params.tick].liquidity;
        uint256 token0limitOrderLiquidity = limitOrderTicks[params.tick].token0Liquidity;
        uint256 token1limitOrderLiquidity = limitOrderTicks[params.tick].token1Liquidity;
        if (
            currentNormalLiquidity != 0 ||
            limitOrderTicks[params.tick].isActive ||
            params.tick == TickMath.MAX_TICK ||
            params.tick == TickMath.MIN_TICK
        ) {
            if (params.zeroForOne) {
                token0limitOrderLiquidity += params.amountIn;
            } else {
                token1limitOrderLiquidity += params.amountIn;
            }
        } else {
            // We are inserting a new tick.
            IConcentratedLiquidityPoolStruct.Tick storage oldLower = ticks[params.lowerOld];

            IConcentratedLiquidityPoolStruct.Tick storage oldUpper = ticks[params.upperOld];

            require(
                (oldLower.liquidity != 0 || params.lowerOld == TickMath.MIN_TICK || limitOrderTicks[params.lowerOld].isActive) &&
                    (oldUpper.liquidity != 0 || params.upperOld == TickMath.MAX_TICK || limitOrderTicks[params.upperOld].isActive) &&
                    (params.lowerOld < params.tick) &&
                    (params.tick < oldLower.nextTick) &&
                    (oldUpper.previousTick < params.tick) &&
                    (params.upperOld > params.tick),
                "LUO"
            );

            if (params.zeroForOne) {
                token0limitOrderLiquidity = params.amountIn;
            } else {
                token1limitOrderLiquidity = params.amountIn;
            }

            ticks[params.tick] = IConcentratedLiquidityPoolStruct.Tick(params.lowerOld, params.upperOld, 0, 0, 0, 0);
            oldLower.nextTick = params.tick;
            ticks[params.upperOld].previousTick = params.tick;

            int24 tickAtPrice = TickMath.getTickAtSqrtRatio(params.price);

            if (params.nearestTick < params.tick && params.tick <= tickAtPrice) {
                nearestTick = params.tick;
            }
            unchecked {
                tickCount++;
            }
        }
        if (params.zeroForOne) {
            limitOrderTicks[params.tick].token0Liquidity = token0limitOrderLiquidity;
        } else {
            limitOrderTicks[params.tick].token1Liquidity = token1limitOrderLiquidity;
        }
        if (!limitOrderTicks[params.tick].isActive) limitOrderTicks[params.tick].isActive = true;

        return (tickCount, nearestTick);
    }

    function claimLimitOrderTick(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        mapping(int24 => IConcentratedLiquidityPoolStruct.LimitOrderTickData) storage limitOrderTicks,
        int24 tick,
        bool zeroForOne,
        uint256 amount,
        int24 nearestTick,
        uint256 tickCount
    ) public returns (int24, uint256) {
        require(zeroForOne ? limitOrderTicks[tick].token1Claimable >= amount : limitOrderTicks[tick].token0Claimable >= amount, "E2");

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
            limitOrderTicks[tick].isActive = false;
        }
        if (
            limitOrderTicks[tick].token0Liquidity == 0 &&
            limitOrderTicks[tick].token1Liquidity == 0 &&
            limitOrderTicks[tick].token0Claimable == 0 &&
            limitOrderTicks[tick].token1Claimable == 0
        ) delete limitOrderTicks[tick];
        return (nearestTick, tickCount);
    }

    function cancelLimitOrderTick(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        mapping(int24 => IConcentratedLiquidityPoolStruct.LimitOrderTickData) storage limitOrderTicks,
        int24 tick,
        bool zeroForOne,
        uint256 amount,
        int24 nearestTick,
        uint256 tickCount
    ) public returns (int24, uint256) {
        require(zeroForOne ? limitOrderTicks[tick].token0Liquidity >= amount : limitOrderTicks[tick].token1Liquidity >= amount, "E3");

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
            limitOrderTicks[tick].isActive = false;
        }
        if (
            limitOrderTicks[tick].token0Liquidity == 0 &&
            limitOrderTicks[tick].token1Liquidity == 0 &&
            limitOrderTicks[tick].token0Claimable == 0 &&
            limitOrderTicks[tick].token1Claimable == 0
        ) delete limitOrderTicks[tick];
        return (nearestTick, tickCount);
    }

    function updateInitialTicks(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        mapping(int24 => IConcentratedLiquidityPoolStruct.LimitOrderTickData) storage limitOrderTicks,
        int24 currentPriceTick
    ) public {
        ticks[TickMath.MIN_TICK] = IConcentratedLiquidityPoolStruct.Tick(TickMath.MIN_TICK, currentPriceTick, uint128(0), 0, 0, 0);
        ticks[currentPriceTick] = IConcentratedLiquidityPoolStruct.Tick(TickMath.MIN_TICK, TickMath.MAX_TICK, uint128(0), 0, 0, 0);
        ticks[TickMath.MAX_TICK] = IConcentratedLiquidityPoolStruct.Tick(currentPriceTick, TickMath.MAX_TICK, uint128(0), 0, 0, 0);
        limitOrderTicks[currentPriceTick].isActive = true;
        limitOrderTicks[TickMath.MIN_TICK].isActive = true;
        limitOrderTicks[TickMath.MAX_TICK].isActive = true;
    }

    function excecuteLimitOrder(
        mapping(int24 => IConcentratedLiquidityPoolStruct.LimitOrderTickData) storage limitOrderTicks,
        ILimitOrderStruct.ExecuteLimitOrderParams memory params,
        uint256 limitOrderLiquidity
    )
        internal
        returns (
            uint256,
            uint256,
            uint256,
            uint256,
            uint256,
            bool
        )
    {
        TickCache memory cache;

        if (!params.exactIn) {
            // uint256 limitOrderAmountIn;
            if (params.amountOut <= limitOrderLiquidity) {
                cache.limitOrderAmountIn = params.zeroForOne
                    ? FullMath.mulDiv(FullMath.mulDiv(params.amountOut, 2**96, params.sqrtpriceX96), 2**96, params.sqrtpriceX96)
                    : FullMath.mulDiv(FullMath.mulDiv(params.amountOut, params.sqrtpriceX96, 2**96), params.sqrtpriceX96, 2**96);
                // if (params.zeroForOne) {
                //     limitOrderTicks[params.tick].token1Liquidity -= params.amountOut;
                //     limitOrderTicks[params.tick].token0Claimable += cache.limitOrderAmountIn;
                //     limitOrderTicks[params.tick].token0ClaimableGrowth += cache.limitOrderAmountIn;
                // } else {
                //     limitOrderTicks[params.tick].token0Liquidity -= params.amountOut;
                //     limitOrderTicks[params.tick].token1Claimable += cache.limitOrderAmountIn;
                //     limitOrderTicks[params.tick].token1ClaimableGrowth += cache.limitOrderAmountIn;
                // }
                cache.tokenLiquidity = params.amountOut;
                params.limitOrderAmountOut += params.amountOut;
                params.amountOut = 0;
                params.cross = false;
            } else {
                cache.limitOrderAmountIn = params.zeroForOne
                    ? FullMath.mulDiv(FullMath.mulDiv(limitOrderLiquidity, 2**96, params.sqrtpriceX96), 2**96, params.sqrtpriceX96)
                    : FullMath.mulDiv(FullMath.mulDiv(limitOrderLiquidity, params.sqrtpriceX96, 2**96), params.sqrtpriceX96, 2**96);
                // if (params.zeroForOne) {
                //     limitOrderTicks[params.tick].token1Liquidity = 0;
                //     limitOrderTicks[params.tick].token0Claimable += cache.limitOrderAmountIn;
                //     limitOrderTicks[params.tick].token0ClaimableGrowth += cache.limitOrderAmountIn;
                // } else {
                //     limitOrderTicks[params.tick].token0Liquidity = 0;
                //     limitOrderTicks[params.tick].token1Claimable += cache.limitOrderAmountIn;
                //     limitOrderTicks[params.tick].token1ClaimableGrowth += cache.limitOrderAmountIn;
                // }
                cache.tokenLiquidity = 0;
                params.amountOut = params.amountOut - limitOrderLiquidity;
                params.limitOrderAmountOut += limitOrderLiquidity;
            }
            cache.tokenClaimable = cache.limitOrderAmountIn;
            cache.tokenClaimableGrowth = cache.limitOrderAmountIn;

            cache.limitFee = FullMath.mulDiv(cache.limitOrderAmountIn, params.limitOrderFee, 1e6 - params.limitOrderFee);
            params.limitOrderAmountIn += cache.limitOrderAmountIn;
            params.amountIn = cache.limitOrderAmountIn + cache.limitFee;
        } else {
            cache.amountIn = params.amountIn;
            cache.amountInRemaining = FullMath.mulDivRoundingUp(cache.amountIn, 1e6 - params.limitOrderFee, 1e6);

            cache.limitOrderAmountOut = params.zeroForOne
                ? FullMath.mulDiv(FullMath.mulDiv(cache.amountInRemaining, params.sqrtpriceX96, 2**96), params.sqrtpriceX96, 2**96)
                : FullMath.mulDiv(FullMath.mulDiv(cache.amountInRemaining, 2**96, params.sqrtpriceX96), 2**96, params.sqrtpriceX96);
            if (limitOrderLiquidity >= cache.limitOrderAmountOut) {
                // console.log("LIMIT 2");
                // console.logUint(cache.limitOrderAmountOut);
                params.amountIn = cache.amountInRemaining;
                // if (params.zeroForOne) {
                //     limitOrderTicks[params.tick].token1Liquidity -= cache.limitOrderAmountOut;
                //     limitOrderTicks[params.tick].token0Claimable += cache.amountInRemaining;
                //     limitOrderTicks[params.tick].token0ClaimableGrowth += cache.amountInRemaining;
                // } else {
                //     limitOrderTicks[params.tick].token0Liquidity -= cache.limitOrderAmountOut;
                //     limitOrderTicks[params.tick].token1Claimable += cache.amountInRemaining;
                //     limitOrderTicks[params.tick].token1ClaimableGrowth += cache.amountInRemaining;
                // }
                cache.tokenLiquidity = params.limitOrderAmountOut;
                cache.tokenClaimable = cache.amountInRemaining;
                cache.tokenClaimableGrowth = cache.amountInRemaining;

                params.limitOrderAmountIn += params.amountIn;
                cache.limitFee = cache.amountIn - params.amountIn;
                params.amountIn = 0;
                params.amountOut = cache.limitOrderAmountOut;
                params.cross = false;
                params.limitOrderAmountOut += params.amountOut;
            } else {
                cache.limitOrderAmountIn = params.zeroForOne
                    ? FullMath.mulDiv(FullMath.mulDiv(limitOrderLiquidity, 2**96, params.sqrtpriceX96), 2**96, params.sqrtpriceX96)
                    : FullMath.mulDiv(FullMath.mulDiv(limitOrderLiquidity, params.sqrtpriceX96, 2**96), params.sqrtpriceX96, 2**96);
                params.amountIn -= cache.limitOrderAmountIn;
                cache.limitFee = FullMath.mulDiv(cache.limitOrderAmountIn, params.limitOrderFee, 1e6 - params.limitOrderFee);
                params.amountIn -= cache.limitFee;
                params.limitOrderAmountIn += cache.limitOrderAmountIn;
                // if (params.zeroForOne) {
                //     limitOrderTicks[params.tick].token1Liquidity = 0;
                //     limitOrderTicks[params.tick].token0Claimable += cache.limitOrderAmountIn;
                //     limitOrderTicks[params.tick].token0ClaimableGrowth += cache.limitOrderAmountIn;
                // } else {
                //     limitOrderTicks[params.tick].token0Liquidity = 0;
                //     limitOrderTicks[params.tick].token1Claimable += cache.limitOrderAmountIn;
                //     limitOrderTicks[params.tick].token1ClaimableGrowth += cache.limitOrderAmountIn;
                // }
                cache.tokenLiquidity = 0;
                cache.tokenClaimable = cache.limitOrderAmountIn;
                cache.tokenClaimableGrowth = cache.limitOrderAmountIn;

                params.limitOrderAmountOut += limitOrderLiquidity;
                params.amountOut = limitOrderLiquidity;
            }
        }
        if (params.zeroForOne) {
            limitOrderTicks[params.tick].token1Liquidity = cache.tokenLiquidity == 0
                ? 0
                : limitOrderTicks[params.tick].token1Liquidity - cache.tokenLiquidity;
            limitOrderTicks[params.tick].token0Claimable += cache.tokenClaimable;
            limitOrderTicks[params.tick].token0ClaimableGrowth += cache.tokenClaimableGrowth;
        } else {
            limitOrderTicks[params.tick].token0Liquidity = cache.tokenLiquidity == 0
                ? 0
                : limitOrderTicks[params.tick].token0Liquidity - cache.tokenLiquidity;
            limitOrderTicks[params.tick].token1Claimable += cache.tokenClaimable;
            limitOrderTicks[params.tick].token1ClaimableGrowth += cache.tokenClaimableGrowth;
        }
        return (cache.limitFee, params.amountIn, params.amountOut, params.limitOrderAmountOut, params.limitOrderAmountIn, params.cross);
    }
}
