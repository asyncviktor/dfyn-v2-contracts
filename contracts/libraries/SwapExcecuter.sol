// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;
// import "../interfaces/IConcentratedLiquidityPool.sol";
import "../interfaces/ILimitOrder.sol";
import "./DyDxMath.sol";

import "./Ticks.sol";
import "./FeeHandler.sol";

library SwapExcecuter {
    // function _executeConcentrateLiquidity(
    //     IConcentratedLiquidityPool.SwapCache memory cache,
    //     bool zeroForOne,
    //     uint256 nextTickPrice,
    //     // bool cross,
    //     uint24 swapFee
    // )
    //     external
    //     pure
    //     returns (
    //         uint256,
    //         uint256,
    //         bool,
    //         uint256,
    //         uint256
    //     )
    // {
    //     bool cross = false;
    //     IConcentratedLiquidityPoolStruct.SwapExecuteCache memory swapExecute = IConcentratedLiquidityPoolStruct.SwapExecuteCache({
    //         exactOut: !cache.exactIn,
    //         maxDx: 0,
    //         maxDy: 0,
    //         newPrice: 0,
    //         amountIn: cache.amountIn,
    //         fee: 0
    //     });
    //     if ((!zeroForOne && swapExecute.exactOut) || (zeroForOne && !swapExecute.exactOut)) {
    //         // Trading token 0 (x) for token 1 (y).
    //         // Price is decreasing.
    //         // Maximum input amount within current tick range: Δx = Δ(1/√𝑃) · L.
    //         {
    //             // (!zeroForOne && swapExecute.exactOut) || (zeroForOne && !swapExecute.exactOut)
    //             swapExecute.maxDx = swapExecute.exactOut
    //                 ? DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false)
    //                 : DyDxMath.getDx(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);
    //             cache.amountIn = swapExecute.exactOut ? cache.amountIn : FullMath.mulDiv(cache.amountIn, 1e6 - swapFee, 1e6);
    //             if (
    //                 (cache.amountIn == swapExecute.maxDx && !swapExecute.exactOut) ||
    //                 (cache.amountOut == swapExecute.maxDx && swapExecute.exactOut)
    //             ) swapExecute.newPrice = nextTickPrice;
    //             if (
    //                 (cache.amountIn <= swapExecute.maxDx && !swapExecute.exactOut) ||
    //                 (cache.amountOut <= swapExecute.maxDx && swapExecute.exactOut)
    //             ) {
    //                 // We can swap within the current range.
    //                 uint256 liquidityPadded = cache.currentLiquidity << 96;
    //                 // Calculate new price after swap: √𝑃[new] =  L · √𝑃 / (L + Δx · √𝑃)
    //                 // This is derived from Δ(1/√𝑃) = Δx/L
    //                 // where Δ(1/√𝑃) is 1/√𝑃[old] - 1/√𝑃[new] and we solve for √𝑃[new].
    //                 // In case of an overflow we can use: √𝑃[new] = L / (L / √𝑃 + Δx).
    //                 // This is derived by dividing the original fraction by √𝑃 on both sides.
    //                 if (swapExecute.newPrice != nextTickPrice) {
    //                     swapExecute.newPrice = uint256(
    //                         FullMath.mulDiv(
    //                             liquidityPadded,
    //                             cache.currentPrice,
    //                             swapExecute.exactOut
    //                                 ? liquidityPadded - cache.currentPrice * cache.amountOut
    //                                 : liquidityPadded + cache.currentPrice * cache.amountIn
    //                         )
    //                     );
    //                     if (
    //                         !(nextTickPrice <= swapExecute.newPrice && swapExecute.newPrice < cache.currentPrice) && !swapExecute.exactOut
    //                     ) {
    //                         // Overflow. We use a modified version of the formula.
    //                         swapExecute.newPrice = uint160(
    //                             UnsafeMath.divRoundingUp(liquidityPadded, liquidityPadded / cache.currentPrice + cache.amountIn)
    //                         );
    //                     } else if (
    //                         !(cache.currentPrice < swapExecute.newPrice && swapExecute.newPrice <= nextTickPrice) && swapExecute.exactOut
    //                     ) {
    //                         // Overflow. We use a modified version of the formula.
    //                         swapExecute.newPrice = uint160(
    //                             UnsafeMath.divRoundingUp(liquidityPadded, liquidityPadded / cache.currentPrice - cache.amountOut)
    //                         );
    //                     }
    //                 }
    //                 // Based on the price difference calculate the output of th swap: Δy = Δ√P · L.
    //                 cache.amountOut = swapExecute.exactOut
    //                     ? 0
    //                     : DyDxMath.getDy(cache.currentLiquidity, swapExecute.newPrice, cache.currentPrice, false);
    //                 cache.amountIn = swapExecute.exactOut
    //                     ? DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, swapExecute.newPrice, false)
    //                     : 0;
    //                 cache.currentPrice = swapExecute.newPrice;
    //                 swapExecute.fee = swapExecute.exactOut
    //                     ? FullMath.mulDiv(cache.amountIn, swapFee, 1e6 - swapFee)
    //                     : FullMath.mulDiv(swapExecute.amountIn, swapFee, 1e6);
    //                 cache.amountIn = swapExecute.exactOut ? cache.amountIn + swapExecute.fee : cache.amountIn;
    //             } else {
    //                 // Execute swap step and cross the tick.
    //                 cache.amountOut = swapExecute.exactOut
    //                     ? cache.amountOut - swapExecute.maxDx
    //                     : DyDxMath.getDy(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);
    //                 cache.amountIn = swapExecute.exactOut
    //                     ? DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false)
    //                     : swapExecute.amountIn - swapExecute.maxDx;
    //                 cache.currentPrice = nextTickPrice;
    //                 cross = true;
    //                 swapExecute.fee = swapExecute.exactOut
    //                     ? FullMath.mulDiv(cache.amountIn, swapFee, 1e6 - swapFee)
    //                     : FullMath.mulDiv(swapExecute.maxDx, swapFee, 1e6 - swapFee);
    //                 if (swapExecute.fee > cache.amountIn) swapExecute.fee = cache.amountIn;
    //                 cache.amountIn = swapExecute.exactOut ? cache.amountIn + swapExecute.fee : cache.amountIn - swapExecute.fee;
    //             }
    //         }
    //     } else {
    //         // Price is increasing.
    //         // Maximum swap amount within the current tick range: Δy = Δ√P · L.
    //         {
    //             swapExecute.maxDy = swapExecute.exactOut
    //                 ? DyDxMath.getDy(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false)
    //                 : DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
    //             swapExecute.amountIn = cache.amountIn;
    //             cache.amountIn = swapExecute.exactOut ? cache.amountIn : FullMath.mulDivRoundingDown(cache.amountIn, 1e6 - swapFee, 1e6);
    //             if (
    //                 (cache.amountIn == swapExecute.maxDy && !swapExecute.exactOut) ||
    //                 (cache.amountOut == swapExecute.maxDy && swapExecute.exactOut)
    //             ) swapExecute.newPrice = nextTickPrice;
    //             if (
    //                 (cache.amountIn <= swapExecute.maxDy && !swapExecute.exactOut) ||
    //                 (cache.amountOut <= swapExecute.maxDy && swapExecute.exactOut)
    //             ) {
    //                 // We can swap within the current range.
    //                 // Calculate new price after swap: ΔP = Δy/L.
    //                 if (swapExecute.newPrice != nextTickPrice)
    //                     swapExecute.newPrice = swapExecute.exactOut
    //                         ? cache.currentPrice - FullMath.mulDiv(cache.amountOut, 0x1000000000000000000000000, cache.currentLiquidity)
    //                         : cache.currentPrice + FullMath.mulDiv(cache.amountIn, 0x1000000000000000000000000, cache.currentLiquidity);
    //                 // Calculate output of swap
    //                 // - Δx = Δ(1/√P) · L.
    //                 cache.amountOut = swapExecute.exactOut
    //                     ? 0
    //                     : DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, swapExecute.newPrice, false);
    //                 cache.amountIn = swapExecute.exactOut
    //                     ? DyDxMath.getDx(cache.currentLiquidity, swapExecute.newPrice, cache.currentPrice, false)
    //                     : 0;
    //                 cache.currentPrice = swapExecute.newPrice;
    //                 swapExecute.fee = swapExecute.exactOut
    //                     ? FullMath.mulDiv(cache.amountIn, swapFee, 1e6 - swapFee)
    //                     : FullMath.mulDiv(swapExecute.amountIn, swapFee, 1e6);
    //                 cache.amountIn = swapExecute.exactOut ? cache.amountIn + swapExecute.fee : cache.amountIn;
    //             } else {
    //                 // Swap & cross the tick.
    //                 cache.amountOut = swapExecute.exactOut
    //                     ? cache.amountOut - swapExecute.maxDy
    //                     : DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
    //                 cross = true;
    //                 cache.amountIn = swapExecute.exactOut
    //                     ? DyDxMath.getDx(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false)
    //                     : swapExecute.amountIn - swapExecute.maxDy;
    //                 cache.currentPrice = nextTickPrice;
    //                 swapExecute.fee = swapExecute.exactOut
    //                     ? FullMath.mulDiv(cache.amountIn, swapFee, 1e6 - swapFee)
    //                     : FullMath.mulDiv(swapExecute.maxDy, swapFee, 1e6 - swapFee);
    //                 if (swapExecute.fee > cache.amountIn) swapExecute.fee = cache.amountIn;
    //                 cache.amountIn = swapExecute.exactOut ? cache.amountIn + swapExecute.fee : cache.amountIn - swapExecute.fee;
    //             }
    //         }
    //     }
    //     return (cache.amountOut, cache.currentPrice, cross, cache.amountIn, swapExecute.fee);
    // }

    function _executeConcentrateLiquidity(
        IConcentratedLiquidityPool.SwapCache memory cache,
        bool zeroForOne,
        uint256 nextTickPrice,
        // bool cross,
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
        IConcentratedLiquidityPool.SwapCache memory cache,
        bool zeroForOne,
        uint256 nextTickPrice,
        // bool cross,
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
        IConcentratedLiquidityPoolStruct.SwapExecuteCache memory swapExecute = IConcentratedLiquidityPoolStruct.SwapExecuteCache({
            exactOut: !cache.exactIn,
            maxDx: 0,
            maxDy: 0,
            newPrice: 0,
            amountIn: cache.amountIn,
            fee: 0
        });
        if (zeroForOne) {
            // Price is increasing.
            // Maximum swap amount within the current tick range: Δy = Δ√P · L.
            {
                swapExecute.maxDy = DyDxMath.getDy(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);
                // swapExecute.amountIn = cache.amountIn;
                // cache.amountIn = swapExecute.exactOut ? cache.amountIn : FullMath.mulDivRoundingDown(cache.amountIn, 1e6 - swapFee, 1e6);
                if (cache.amountOut == swapExecute.maxDy) swapExecute.newPrice = nextTickPrice;
                if (cache.amountOut <= swapExecute.maxDy && swapExecute.exactOut) {
                    // We can swap within the current range.
                    // Calculate new price after swap: ΔP = Δy/L.
                    if (swapExecute.newPrice != nextTickPrice)
                        swapExecute.newPrice =
                            cache.currentPrice -
                            FullMath.mulDiv(cache.amountOut, 0x1000000000000000000000000, cache.currentLiquidity);
                    // Calculate output of swap
                    // - Δx = Δ(1/√P) · L.
                    // cache.amountOut = 0;
                    cache.amountIn = DyDxMath.getDx(cache.currentLiquidity, swapExecute.newPrice, cache.currentPrice, false);
                    // cache.currentPrice = swapExecute.newPrice;
                    swapExecute.fee = FullMath.mulDiv(cache.amountIn, swapFee, 1e6 - swapFee);
                    // cache.amountIn = swapExecute.exactOut ? cache.amountIn + swapExecute.fee : cache.amountIn;
                    return (0, swapExecute.newPrice, false, cache.amountIn, swapExecute.fee);
                } else {
                    // Swap & cross the tick.
                    cache.amountOut = cache.amountOut - swapExecute.maxDy;
                    // cross = true;
                    cache.amountIn = DyDxMath.getDx(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);
                    // cache.currentPrice = nextTickPrice;
                    swapExecute.fee = FullMath.mulDiv(cache.amountIn, swapFee, 1e6 - swapFee);
                    if (swapExecute.fee > cache.amountIn) swapExecute.fee = cache.amountIn;
                    cache.amountIn = cache.amountIn + swapExecute.fee;
                    return (cache.amountOut, nextTickPrice, true, cache.amountIn, swapExecute.fee);
                }
            }
        } else {
            // Trading token 0 (x) for token 1 (y).
            // Price is decreasing.
            // Maximum input amount within current tick range: Δx = Δ(1/√𝑃) · L.
            {
                // (!zeroForOne && swapExecute.exactOut) || (zeroForOne && !swapExecute.exactOut)
                swapExecute.maxDx = DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                // cache.amountIn = swapExecute.exactOut ? cache.amountIn : FullMath.mulDiv(cache.amountIn, 1e6 - swapFee, 1e6);
                if ((cache.amountOut == swapExecute.maxDx && swapExecute.exactOut)) swapExecute.newPrice = nextTickPrice;
                if ((cache.amountOut <= swapExecute.maxDx && swapExecute.exactOut)) {
                    // We can swap within the current range.
                    uint256 liquidityPadded = cache.currentLiquidity << 96;
                    // Calculate new price after swap: √𝑃[new] =  L · √𝑃 / (L + Δx · √𝑃)
                    // This is derived from Δ(1/√𝑃) = Δx/L
                    // where Δ(1/√𝑃) is 1/√𝑃[old] - 1/√𝑃[new] and we solve for √𝑃[new].
                    // In case of an overflow we can use: √𝑃[new] = L / (L / √𝑃 + Δx).
                    // This is derived by dividing the original fraction by √𝑃 on both sides.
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
                    // cache.amountOut = 0;
                    cache.amountIn = DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, swapExecute.newPrice, false);
                    cache.currentPrice = swapExecute.newPrice;
                    swapExecute.fee = FullMath.mulDiv(cache.amountIn, swapFee, 1e6 - swapFee);
                    cache.amountIn = cache.amountIn + swapExecute.fee;
                    return (0, swapExecute.newPrice, false, cache.amountIn, swapExecute.fee);
                } else {
                    // Execute swap step and cross the tick.
                    cache.amountOut = cache.amountOut - swapExecute.maxDx;
                    cache.amountIn = DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                    // cache.currentPrice = nextTickPrice;
                    // cross = true;
                    swapExecute.fee = FullMath.mulDiv(cache.amountIn, swapFee, 1e6 - swapFee);
                    if (swapExecute.fee > cache.amountIn) swapExecute.fee = cache.amountIn;
                    cache.amountIn = cache.amountIn + swapExecute.fee;
                    return (cache.amountOut, nextTickPrice, true, cache.amountIn, swapExecute.fee);
                }
            }
        }
        // return (cache.amountOut, cache.currentPrice, cross, cache.amountIn, swapExecute.fee);
    }

    function _swapExactIn(
        IConcentratedLiquidityPool.SwapCache memory cache,
        bool zeroForOne,
        uint256 nextTickPrice,
        // bool cross,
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
        IConcentratedLiquidityPoolStruct.SwapExecuteCache memory swapExecute = IConcentratedLiquidityPoolStruct.SwapExecuteCache({
            exactOut: !cache.exactIn,
            maxDx: 0,
            maxDy: 0,
            newPrice: 0,
            amountIn: cache.amountIn,
            fee: 0
        });
        if (zeroForOne) {
            // Trading token 0 (x) for token 1 (y).
            // Price is decreasing.
            // Maximum input amount within current tick range: Δx = Δ(1/√𝑃) · L.
            {
                // (!zeroForOne && swapExecute.exactOut) || (zeroForOne && !swapExecute.exactOut)
                swapExecute.maxDx = DyDxMath.getDx(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);
                cache.amountIn = FullMath.mulDiv(cache.amountIn, 1e6 - swapFee, 1e6);
                if ((cache.amountIn == swapExecute.maxDx)) swapExecute.newPrice = nextTickPrice;
                if ((cache.amountIn <= swapExecute.maxDx)) {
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
                    // cache.amountIn = 0;
                    // cache.currentPrice = swapExecute.newPrice;
                    swapExecute.fee = FullMath.mulDiv(swapExecute.amountIn, swapFee, 1e6);
                    return (cache.amountOut, swapExecute.newPrice, false, 0, swapExecute.fee);
                } else {
                    // Execute swap step and cross the tick.

                    cache.amountOut = DyDxMath.getDy(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);
                    cache.amountIn = swapExecute.amountIn - swapExecute.maxDx;
                    // cache.currentPrice = nextTickPrice;
                    // cross = true;
                    swapExecute.fee = FullMath.mulDiv(swapExecute.maxDx, swapFee, 1e6 - swapFee);
                    if (swapExecute.fee > cache.amountIn) (swapExecute.fee, cache.amountIn) = (cache.amountIn, 0);
                    else cache.amountIn = cache.amountIn - swapExecute.fee;
                    return (cache.amountOut, nextTickPrice, true, cache.amountIn, swapExecute.fee);
                }
            }
        } else {
            // Price is increasing.
            // Maximum swap amount within the current tick range: Δy = Δ√P · L.
            {
                swapExecute.maxDy = DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                swapExecute.amountIn = cache.amountIn;

                cache.amountIn = FullMath.mulDivRoundingDown(cache.amountIn, 1e6 - swapFee, 1e6);

                if (cache.amountIn == swapExecute.maxDy) swapExecute.newPrice = nextTickPrice;
                if (cache.amountIn <= swapExecute.maxDy) {
                    // We can swap within the current range.
                    // Calculate new price after swap: ΔP = Δy/L.
                    if (swapExecute.newPrice != nextTickPrice)
                        swapExecute.newPrice =
                            cache.currentPrice +
                            FullMath.mulDiv(cache.amountIn, 0x1000000000000000000000000, cache.currentLiquidity);
                    // Calculate output of swap
                    // - Δx = Δ(1/√P) · L.
                    cache.amountOut = DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, swapExecute.newPrice, false);
                    // cache.amountIn = 0;
                    // cache.currentPrice = swapExecute.newPrice;
                    swapExecute.fee = FullMath.mulDiv(swapExecute.amountIn, swapFee, 1e6);
                    return (cache.amountOut, swapExecute.newPrice, false, 0, swapExecute.fee);
                } else {
                    // Swap & cross the tick.
                    cache.amountOut = DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                    // cross = true;
                    cache.amountIn = swapExecute.amountIn - swapExecute.maxDy;
                    // cache.currentPrice = nextTickPrice;
                    swapExecute.fee = FullMath.mulDiv(swapExecute.maxDy, swapFee, 1e6 - swapFee);

                    if (swapExecute.fee > cache.amountIn) (swapExecute.fee, cache.amountIn) = (cache.amountIn, 0);
                    else cache.amountIn = cache.amountIn - swapExecute.fee;
                    return (cache.amountOut, nextTickPrice, true, cache.amountIn, swapExecute.fee);
                }
            }
        }
        // return (cache.amountOut, cache.currentPrice, cross, cache.amountIn, swapExecute.fee);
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
        mapping(int24 => IConcentratedLiquidityPoolStruct.LimitOrderTickData) storage limitOrderTicks
    ) external returns (ExecuteLimitResponse memory response) {
        uint256 limitOrderLiquidity = data.zeroForOne
            ? limitOrderTicks[data.tick].token1Liquidity
            : limitOrderTicks[data.tick].token0Liquidity;
        if (limitOrderLiquidity != 0) {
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
        } else {
            response.amountOut = data.amountOut;
            response.amountIn = data.amountIn;
            response.cross = data.cross;
            response.token0LimitOrderFee = data.token0LimitOrderFee;
            response.token1LimitOrderFee = data.token1LimitOrderFee;
            response.limitOrderAmountOut = data.limitOrderAmountOut;
            response.limitOrderAmountIn = data.limitOrderAmountIn;
        }
    }
}
