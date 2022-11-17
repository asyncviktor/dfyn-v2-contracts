// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;
import "../interfaces/IConcentratedLiquidityPool.sol";
import "../interfaces/ILimitOrder.sol";
import "./DyDxMath.sol";

import "./Ticks.sol";
import "./FeeHandler.sol";

library SwapExcecuter {
    function _executeConcentrateLiquidity(
        IConcentratedLiquidityPool.SwapCache memory cache,
        bool zeroForOne,
        uint256 nextTickPrice,
        bool cross
    )
        external
        pure
        returns (
            uint256,
            uint256,
            bool,
            uint256
        )
    {
        // uint256 output;
        bool exactOut = true;
        uint256 amountOut = 0;
        uint256 amountIn = 0;
        if (zeroForOne) {
            // Trading token 0 (x) for token 1 (y).
            // Price is decreasing.
            // Maximum input amount within current tick range: Δx = Δ(1/√𝑃) · L.
            if (exactOut) {
                {
                    uint256 maxDy = DyDxMath.getDy(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);

                    if (amountOut <= maxDy) {
                        uint256 newPrice = cache.currentPrice -
                            FullMath.mulDiv(amountOut, 0x1000000000000000000000000, cache.currentLiquidity);
                        amountIn = DyDxMath.getDx(cache.currentLiquidity, newPrice, cache.currentPrice, false);
                        cross = false;
                    } else {
                        amountIn = DyDxMath.getDx(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);
                        amountOut -= maxDy;
                        cross = true;
                    }
                }
            } else {
                {
                    uint256 maxDx = DyDxMath.getDx(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);

                    if (cache.input <= maxDx) {
                        // We can swap within the current range.
                        uint256 liquidityPadded = cache.currentLiquidity << 96;
                        // Calculate new price after swap: √𝑃[new] =  L · √𝑃 / (L + Δx · √𝑃)
                        // This is derived from Δ(1/√𝑃) = Δx/L
                        // where Δ(1/√𝑃) is 1/√𝑃[old] - 1/√𝑃[new] and we solve for √𝑃[new].
                        // In case of an overflow we can use: √𝑃[new] = L / (L / √𝑃 + Δx).
                        // This is derived by dividing the original fraction by √𝑃 on both sides.
                        uint256 newPrice = uint256(
                            FullMath.mulDivRoundingUp(
                                liquidityPadded,
                                cache.currentPrice,
                                liquidityPadded + cache.currentPrice * cache.input
                            )
                        );

                        if (!(nextTickPrice <= newPrice && newPrice < cache.currentPrice)) {
                            // Overflow. We use a modified version of the formula.
                            newPrice = uint160(
                                UnsafeMath.divRoundingUp(liquidityPadded, liquidityPadded / cache.currentPrice + cache.input)
                            );
                        }
                        // Based on the price difference calculate the output of th swap: Δy = Δ√P · L.
                        amountOut = DyDxMath.getDy(cache.currentLiquidity, newPrice, cache.currentPrice, false);
                        cache.currentPrice = newPrice;
                        amountIn = 0;
                    } else {
                        // Execute swap step and cross the tick.
                        amountOut = DyDxMath.getDy(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);
                        cache.currentPrice = nextTickPrice;
                        cross = true;
                        amountIn -= maxDx;
                        // console.logUint(cache.input);
                    }
                }
            }
        } else {
            // Price is increasing.
            // Maximum swap amount within the current tick range: Δy = Δ√P · L.
            if (exactOut) {
                {
                    uint256 maxDx = DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                    if (amountOut <= maxDx) {
                        uint256 liquidityPadded = cache.currentLiquidity << 96;
                        uint256 newPrice = uint256(
                            FullMath.mulDivRoundingUp(liquidityPadded, cache.currentPrice, liquidityPadded - cache.currentPrice * amountOut)
                        );
                        amountIn = DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, newPrice, false);
                    } else {
                        amountOut -= maxDx;
                        amountIn = DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                        cross = true;
                    }
                }
            } else {
                {
                    uint256 maxDy = DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                    if (cache.input <= maxDy) {
                        // We can swap within the current range.
                        // Calculate new price after swap: ΔP = Δy/L.
                        uint256 newPrice = cache.currentPrice +
                            FullMath.mulDiv(cache.input, 0x1000000000000000000000000, cache.currentLiquidity);
                        // Calculate output of swap
                        // - Δx = Δ(1/√P) · L.
                        amountOut = DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, newPrice, false);
                        cache.currentPrice = newPrice;
                        amountIn = 0;
                    } else {
                        // Swap & cross the tick.
                        amountOut = DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                        cache.currentPrice = nextTickPrice;
                        cross = true;
                        amountIn -= maxDy;
                    }
                }
            }
        }

        return (amountIn, cache.currentPrice, cross, amountOut);
    }

    function _executeLimitOrder(
        ILimitOrderStruct.ExecuteLimitOrderParams memory data,
        mapping(int24 => ILimitOrderStruct.LimitOrderTickData) storage limitOrderTicks,
        uint256 limitOrderFee
    )
        external
        returns (
            uint256 input,
            uint256 amountIn,
            uint256 amountOut,
            bool cross,
            uint256 token0LimitOrderFee,
            uint256 token1LimitOrderFee
        )
    {
        uint256 limitOrderLiquidity = data.zeroForOne
            ? limitOrderTicks[data.tick].token1Liquidity
            : limitOrderTicks[data.tick].token0Liquidity;

        if (limitOrderLiquidity != 0) {
            (input, amountIn, amountOut, cross) = Ticks.excecuteLimitOrder(limitOrderTicks, data);
            (amountOut, token0LimitOrderFee, token1LimitOrderFee) = FeeHandler.handleLimitOrderFees(
                data.zeroForOne,
                amountOut,
                limitOrderFee,
                data.token0LimitOrderFee,
                data.token1LimitOrderFee
            );
        } else {
            input = data.input;
            amountOut = data.amountOut;
            amountIn = data.amountIn;
            cross = data.cross;
            token0LimitOrderFee = data.token0LimitOrderFee;
            token1LimitOrderFee = data.token1LimitOrderFee;
        }
    }
}
