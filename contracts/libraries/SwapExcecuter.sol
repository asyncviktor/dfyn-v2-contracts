// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;
// import "../interfaces/IConcentratedLiquidityPool.sol";
import "../interfaces/ILimitOrder.sol";
import "./DyDxMath.sol";

import "./Ticks.sol";
import "./FeeHandler.sol";
import "../libraries/FullMath.sol";

library SwapExcecuter {
    error LiquidityOverflow();

    function _executeConcentrateLiquidity(
        ILimitOrderStruct.ConcStruct memory cache,
        bool zeroForOne,
        uint256 nextTickPrice,
        uint24 swapFee
    )
        internal
        pure
        returns (
            uint256 amountOut,
            uint256 currentPrice,
            bool cross,
            uint256 amountIn,
            uint256 fee
        )
    {
        if (cache.exactIn) {
            (amountOut, currentPrice, cross, amountIn, fee) = _swapExactIn(cache, zeroForOne, nextTickPrice, swapFee);
        } else {
            (amountOut, currentPrice, cross, amountIn, fee) = _swapExactOut(cache, zeroForOne, nextTickPrice, swapFee);
        }
    }

    function _swapExactOut(
        ILimitOrderStruct.ConcStruct memory cache,
        bool zeroForOne,
        uint256 nextTickPrice,
        uint24 swapFee
    )
        internal
        pure
        returns (
            uint256,
            uint256,
            bool,
            uint256,
            uint256
        )
    {
        IConcentratedLiquidityPoolStruct.SwapExecuteCache memory swapExecute;
        swapExecute.amountIn = cache.amountIn;
        if (zeroForOne) {
            {
                swapExecute.max = DyDxMath.getDy(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);
                if (cache.amountOut == swapExecute.max) swapExecute.newPrice = nextTickPrice;
                if (cache.amountOut <= swapExecute.max) {
                    if (swapExecute.newPrice != nextTickPrice)
                        swapExecute.newPrice =
                            cache.currentPrice -
                            FullMath.mulDiv(cache.amountOut, 0x1000000000000000000000000, cache.currentLiquidity);
                    cache.amountIn = DyDxMath.getDx(cache.currentLiquidity, swapExecute.newPrice, cache.currentPrice, false);
                    swapExecute.fee = FullMath.mulDiv(cache.amountIn, swapFee, 1e6 - swapFee);
                    cache.amountIn = cache.amountIn + swapExecute.fee;
                    return (0, swapExecute.newPrice, false, cache.amountIn, swapExecute.fee);
                } else {
                    cache.amountOut = cache.amountOut - swapExecute.max;
                    cache.amountIn = DyDxMath.getDx(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);
                    swapExecute.fee = FullMath.mulDiv(cache.amountIn, swapFee, 1e6 - swapFee);
                    if (swapExecute.fee > cache.amountIn) swapExecute.fee = cache.amountIn;
                    cache.amountIn = cache.amountIn + swapExecute.fee;
                    return (cache.amountOut, nextTickPrice, true, cache.amountIn, swapExecute.fee);
                }
            }
        } else {
            {
                swapExecute.max = DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                if ((cache.amountOut == swapExecute.max)) swapExecute.newPrice = nextTickPrice;
                if ((cache.amountOut <= swapExecute.max)) {
                    uint256 liquidityPadded = cache.currentLiquidity << 96;
                    if (swapExecute.newPrice != nextTickPrice) {
                        swapExecute.newPrice = uint256(
                            FullMath.mulDiv(liquidityPadded, cache.currentPrice, liquidityPadded - cache.currentPrice * cache.amountOut)
                        );
                        if (!(cache.currentPrice < swapExecute.newPrice && swapExecute.newPrice <= nextTickPrice)) {
                            // Overflow. We use a modified version of the formula.
                            swapExecute.newPrice = uint160(
                                UnsafeMath.divRoundingUp(liquidityPadded, liquidityPadded / cache.currentPrice - cache.amountOut)
                            );
                        }
                    }
                    // Based on the price difference calculate the output of th swap: Δy = Δ√P · L.
                    cache.amountIn = DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, swapExecute.newPrice, false);
                    swapExecute.fee = FullMath.mulDiv(cache.amountIn, swapFee, 1e6 - swapFee);
                    cache.amountIn = cache.amountIn + swapExecute.fee;
                    return (0, swapExecute.newPrice, false, cache.amountIn, swapExecute.fee);
                } else {
                    // Execute swap step and cross the tick.
                    cache.amountOut = cache.amountOut - swapExecute.max;
                    cache.amountIn = DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                    swapExecute.fee = FullMath.mulDiv(cache.amountIn, swapFee, 1e6 - swapFee);
                    if (swapExecute.fee > cache.amountIn) swapExecute.fee = cache.amountIn;
                    cache.amountIn = cache.amountIn + swapExecute.fee;
                    return (cache.amountOut, nextTickPrice, true, cache.amountIn, swapExecute.fee);
                }
            }
        }
    }

    function _swapExactIn(
        ILimitOrderStruct.ConcStruct memory cache,
        bool zeroForOne,
        uint256 nextTickPrice,
        uint24 swapFee
    )
        internal
        pure
        returns (
            uint256,
            uint256,
            bool,
            uint256,
            uint256
        )
    {
        IConcentratedLiquidityPoolStruct.SwapExecuteCache memory swapExecute;
        swapExecute.amountIn = cache.amountIn;
        if (zeroForOne) {
            {
                swapExecute.max = DyDxMath.getDx(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);
                cache.amountIn = FullMath.mulDiv(cache.amountIn, 1e6 - swapFee, 1e6);
                if ((cache.amountIn == swapExecute.max)) swapExecute.newPrice = nextTickPrice;
                if ((cache.amountIn <= swapExecute.max)) {
                    // We can swap within the current range.
                    uint256 liquidityPadded = cache.currentLiquidity << 96;
                    if (swapExecute.newPrice != nextTickPrice) {
                        swapExecute.newPrice = uint256(
                            FullMath.mulDiv(liquidityPadded, cache.currentPrice, liquidityPadded + cache.currentPrice * cache.amountIn)
                        );

                        if (!(nextTickPrice <= swapExecute.newPrice && swapExecute.newPrice < cache.currentPrice)) {
                            // Overflow. We use a modified version of the formula.
                            swapExecute.newPrice = uint160(
                                UnsafeMath.divRoundingUp(liquidityPadded, liquidityPadded / cache.currentPrice + cache.amountIn)
                            );
                        }
                    }
                    // Based on the price difference calculate the output of th swap: Δy = Δ√P · L.
                    cache.amountOut = DyDxMath.getDy(cache.currentLiquidity, swapExecute.newPrice, cache.currentPrice, false);
                    swapExecute.fee = FullMath.mulDiv(swapExecute.amountIn, swapFee, 1e6);
                    return (cache.amountOut, swapExecute.newPrice, false, 0, swapExecute.fee);
                } else {
                    // Execute swap step and cross the tick.

                    cache.amountOut = DyDxMath.getDy(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);
                    cache.amountIn = swapExecute.amountIn - swapExecute.max;
                    swapExecute.fee = FullMath.mulDiv(swapExecute.max, swapFee, 1e6 - swapFee);
                    if (swapExecute.fee > cache.amountIn) (swapExecute.fee, cache.amountIn) = (cache.amountIn, 0);
                    else cache.amountIn = cache.amountIn - swapExecute.fee;
                    return (cache.amountOut, nextTickPrice, true, cache.amountIn, swapExecute.fee);
                }
            }
        } else {
            // Price is increasing.
            // Maximum swap amount within the current tick range: Δy = Δ√P · L.
            {
                swapExecute.max = DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                cache.amountIn = FullMath.mulDivRoundingDown(cache.amountIn, 1e6 - swapFee, 1e6);

                if (cache.amountIn == swapExecute.max) swapExecute.newPrice = nextTickPrice;
                if (cache.amountIn <= swapExecute.max) {
                    // We can swap within the current range.
                    // Calculate new price after swap: ΔP = Δy/L.
                    if (swapExecute.newPrice != nextTickPrice)
                        swapExecute.newPrice =
                            cache.currentPrice +
                            FullMath.mulDiv(cache.amountIn, 0x1000000000000000000000000, cache.currentLiquidity);
                    // Calculate output of swap
                    // - Δx = Δ(1/√P) · L.
                    cache.amountOut = DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, swapExecute.newPrice, false);
                    swapExecute.fee = FullMath.mulDiv(swapExecute.amountIn, swapFee, 1e6);
                    return (cache.amountOut, swapExecute.newPrice, false, 0, swapExecute.fee);
                } else {
                    // Swap & cross the tick.
                    cache.amountOut = DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                    cache.amountIn = swapExecute.amountIn - swapExecute.max;
                    swapExecute.fee = FullMath.mulDiv(swapExecute.max, swapFee, 1e6 - swapFee);

                    if (swapExecute.fee > cache.amountIn) (swapExecute.fee, cache.amountIn) = (cache.amountIn, 0);
                    else cache.amountIn = cache.amountIn - swapExecute.fee;
                    return (cache.amountOut, nextTickPrice, true, cache.amountIn, swapExecute.fee);
                }
            }
        }
    }

    struct ExecuteLimitResponse {
        uint256 amountIn;
        uint256 amountOut;
        bool cross;
        uint256 token0LimitOrderFee;
        uint256 token1LimitOrderFee;
        uint256 limitOrderAmountOut;
        uint256 limitOrderAmountIn;
    }

    function _executeLimitOrder(
        ILimitOrderStruct.ExecuteLimitOrderParams memory data,
        mapping(int24 => IConcentratedLiquidityPoolStruct.LimitOrderTickData) storage limitOrderTicks,
        uint256 limitOrderLiquidity
    ) internal returns (ExecuteLimitResponse memory response) {
        uint256 feeAmount;
        (
            feeAmount,
            response.amountIn,
            response.amountOut,
            response.limitOrderAmountOut,
            response.limitOrderAmountIn,
            response.cross
        ) = Ticks.excecuteLimitOrder(limitOrderTicks, data, limitOrderLiquidity);
        (response.token0LimitOrderFee, response.token1LimitOrderFee) = FeeHandler.handleLimitOrderFees(
            data.zeroForOne,
            feeAmount,
            data.token0LimitOrderFee,
            data.token1LimitOrderFee
        );
    }

    function updatePosition(
        mapping(address => mapping(int24 => mapping(int24 => IConcentratedLiquidityPoolStruct.Position))) storage positions,
        address _owner,
        int24 lower,
        int24 upper,
        int128 amount,
        uint256 rangeFeeGrowth0,
        uint256 rangeFeeGrowth1,
        uint128 maxTickLiquidity
    ) external returns (uint256 amount0Fees, uint256 amount1Fees) {
        // (uint256 rangeFeeGrowth0, uint256 rangeFeeGrowth1) = rangeFeeGrowth(lower, upper);

        IConcentratedLiquidityPoolStruct.Position storage position = positions[_owner][lower][upper];
        uint128 positionLiquidity = position.liquidity;
        amount0Fees = FullMath.mulDiv(
            rangeFeeGrowth0 - position.feeGrowthInside0Last,
            positionLiquidity,
            0x100000000000000000000000000000000
        );

        amount1Fees = FullMath.mulDiv(
            rangeFeeGrowth1 - position.feeGrowthInside1Last,
            positionLiquidity,
            0x100000000000000000000000000000000
        );

        if (amount < 0) {
            positionLiquidity -= uint128(-amount);
            position.liquidity = positionLiquidity;
        }

        if (amount > 0) {
            positionLiquidity += uint128(amount);
            position.liquidity = positionLiquidity;
            // Prevents a global liquidity overflow in even if all ticks are initialised.
            if (positionLiquidity > maxTickLiquidity) revert LiquidityOverflow();
        }

        if (amount <= 0 && positionLiquidity == 0) {
            delete positions[_owner][lower][upper];
        } else {
            position.feeGrowthInside0Last = rangeFeeGrowth0;
            position.feeGrowthInside1Last = rangeFeeGrowth1;
        }
    }
}
