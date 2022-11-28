// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;
import "../interfaces/IConcentratedLiquidityPool.sol";
import "../interfaces/ILimitOrder.sol";
import "./DyDxMath.sol";

import "./Ticks.sol";
import "./FeeHandler.sol";
import "hardhat/console.sol";

library SwapExcecuter {
    // 	address constant CONSOLE_ADDRESS = address(0x000000000000000000636F6e736F6c652e6c6f67);

    // function _sendLogPayload(bytes memory payload) private view {
    // 	uint256 payloadLength = payload.length;
    // 	address consoleAddress = CONSOLE_ADDRESS;
    // 	assembly {
    // 		let payloadStart := add(payload, 32)
    // 		let r := staticcall(gas(), consoleAddress, payloadStart, payloadLength, 0, 0)
    // 	}
    // }
    // function logUintt(uint p0) internal view {
    // 	_sendLogPayload(abi.encodeWithSignature("log(uint)", p0));
    // }
    function _executeConcentrateLiquidity(
        IConcentratedLiquidityPool.SwapCache memory cache,
        bool zeroForOne,
        uint256 nextTickPrice,
        bool cross,
        uint24 swapFee
    )
        external
        view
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
        if ((!zeroForOne && swapExecute.exactOut) || (zeroForOne && !swapExecute.exactOut)) {
            // Trading token 0 (x) for token 1 (y).
            // Price is decreasing.
            // Maximum input amount within current tick range: Δx = Δ(1/√𝑃) · L.
            {
                // (!zeroForOne && swapExecute.exactOut) || (zeroForOne && !swapExecute.exactOut)
                swapExecute.maxDx = swapExecute.exactOut
                    ? DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false)
                    : DyDxMath.getDx(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);

                swapExecute.fee = FullMath.mulDiv(swapExecute.amountIn, swapFee, 1e6);
                // console.logUint(swapExecute.fee);

                if (swapExecute.fee >= swapExecute.amountIn) {
                    swapExecute.fee = cache.amountIn;
                    cache.amountIn = 0;
                    cross = false;
                    return (cache.amountIn, cache.currentPrice, cross, cache.amountOut, swapExecute.fee);
                }

                cache.amountIn = swapExecute.exactOut ? cache.amountIn : FullMath.mulDiv(cache.amountIn, 1e6 - swapFee, 1e6);
                // uint jojo = ;
                if (
                    (cache.amountIn <= swapExecute.maxDx && !swapExecute.exactOut) ||
                    (cache.amountOut <= swapExecute.maxDx && swapExecute.exactOut)
                ) {
                    // We can swap within the current range.
                    uint256 liquidityPadded = cache.currentLiquidity << 96;
                    // Calculate new price after swap: √𝑃[new] =  L · √𝑃 / (L + Δx · √𝑃)
                    // This is derived from Δ(1/√𝑃) = Δx/L
                    // where Δ(1/√𝑃) is 1/√𝑃[old] - 1/√𝑃[new] and we solve for √𝑃[new].
                    // In case of an overflow we can use: √𝑃[new] = L / (L / √𝑃 + Δx).
                    // This is derived by dividing the original fraction by √𝑃 on both sides.
                    swapExecute.newPrice = uint256(
                        FullMath.mulDivRoundingUp(
                            liquidityPadded,
                            cache.currentPrice,
                            swapExecute.exactOut
                                ? liquidityPadded - cache.currentPrice * cache.amountOut
                                : liquidityPadded + cache.currentPrice * cache.amountIn
                        )
                    );

                    if (!(nextTickPrice <= swapExecute.newPrice && swapExecute.newPrice < cache.currentPrice && !swapExecute.exactOut)) {
                        // Overflow. We use a modified version of the formula.
                        swapExecute.newPrice = uint160(
                            UnsafeMath.divRoundingUp(liquidityPadded, liquidityPadded / cache.currentPrice + cache.amountIn)
                        );
                    }
                    // Based on the price difference calculate the output of th swap: Δy = Δ√P · L.

                    cache.amountOut = swapExecute.exactOut
                        ? 0
                        : DyDxMath.getDy(cache.currentLiquidity, swapExecute.newPrice, cache.currentPrice, false);
                    cache.currentPrice = swapExecute.newPrice;
                    cache.amountIn = swapExecute.exactOut
                        ? DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, swapExecute.newPrice, false)
                        : 0;

                    swapExecute.fee = swapExecute.exactOut
                        ? FullMath.mulDivRoundingUp(cache.amountIn, swapFee, 1e6 - swapFee)
                        : FullMath.mulDiv(swapExecute.amountIn, swapFee, 1e6);

                    cache.amountIn = swapExecute.exactOut ? cache.amountIn + swapExecute.fee : cache.amountIn;
                } else {
                    // Execute swap step and cross the tick.
                    cache.amountOut = swapExecute.exactOut
                        ? cache.amountOut - swapExecute.maxDx
                        : DyDxMath.getDy(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false);
                    cache.currentPrice = nextTickPrice;
                    cache.amountIn = swapExecute.exactOut
                        ? DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false)
                        : swapExecute.amountIn - swapExecute.maxDx;
                    cross = true;
                    swapExecute.fee = swapExecute.exactOut
                        ? FullMath.mulDivRoundingUp(cache.amountIn, swapFee, 1e6 - swapFee)
                        : FullMath.mulDiv(swapExecute.maxDx, swapFee, 1e6);
                    if (swapExecute.fee > cache.amountIn) swapExecute.fee = cache.amountIn;
                    cache.amountIn = swapExecute.exactOut ? cache.amountIn + swapExecute.fee : cache.amountIn - swapExecute.fee;
                    return (cache.amountIn, cache.currentPrice, cross, cache.amountOut, swapExecute.fee);
                }
            }
        } else {
            // Price is increasing.
            // Maximum swap amount within the current tick range: Δy = Δ√P · L.
            {
                swapExecute.maxDy = swapExecute.exactOut
                    ? DyDxMath.getDy(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false)
                    : DyDxMath.getDy(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                swapExecute.amountIn = cache.amountIn;

                swapExecute.fee = FullMath.mulDiv(swapExecute.amountIn, swapFee, 1e6);
                console.logUint(swapExecute.fee);

                if (swapExecute.fee >= swapExecute.amountIn) {
                    swapExecute.fee = cache.amountIn;
                    cache.amountIn = 0;
                    cross = false;
                    return (cache.amountIn, cache.currentPrice, cross, cache.amountOut, swapExecute.fee);
                }

                cache.amountIn = swapExecute.exactOut ? cache.amountIn : FullMath.mulDiv(cache.amountIn, 1e6 - swapFee, 1e6);

                if (
                    (cache.amountIn <= swapExecute.maxDy && !swapExecute.exactOut) ||
                    (cache.amountOut <= swapExecute.maxDy && swapExecute.exactOut)
                ) {
                    // We can swap within the current range.
                    // Calculate new price after swap: ΔP = Δy/L.
                    swapExecute.newPrice = swapExecute.exactOut
                        ? cache.currentPrice - FullMath.mulDiv(cache.amountIn, 0x1000000000000000000000000, cache.currentLiquidity)
                        : cache.currentPrice + FullMath.mulDiv(cache.amountIn, 0x1000000000000000000000000, cache.currentLiquidity);
                    // Calculate output of swap
                    // - Δx = Δ(1/√P) · L.
                    cache.amountOut = swapExecute.exactOut
                        ? 0
                        : DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, swapExecute.newPrice, false);
                    cache.currentPrice = swapExecute.newPrice;
                    cache.amountIn = swapExecute.exactOut
                        ? DyDxMath.getDx(cache.currentLiquidity, swapExecute.newPrice, cache.currentPrice, false)
                        : 0;

                    swapExecute.fee = swapExecute.exactOut
                        ? FullMath.mulDivRoundingUp(cache.amountIn, swapFee, 1e6 - swapFee)
                        : FullMath.mulDiv(swapExecute.amountIn, swapFee, 1e6);

                    cache.amountIn = swapExecute.exactOut ? cache.amountIn + swapExecute.fee : cache.amountIn;
                } else {
                    // Swap & cross the tick.
                    cache.amountOut = swapExecute.exactOut
                        ? cache.amountOut - swapExecute.maxDy
                        : DyDxMath.getDx(cache.currentLiquidity, cache.currentPrice, nextTickPrice, false);
                    cache.currentPrice = nextTickPrice;
                    cross = true;
                    cache.amountIn = swapExecute.exactOut
                        ? DyDxMath.getDx(cache.currentLiquidity, nextTickPrice, cache.currentPrice, false)
                        : swapExecute.amountIn - swapExecute.maxDy;
                    swapExecute.fee = swapExecute.exactOut
                        ? FullMath.mulDivRoundingUp(cache.amountIn, swapFee, 1e6 - swapFee)
                        : FullMath.mulDiv(swapExecute.maxDy, swapFee, 1e6);

                    if (swapExecute.fee > cache.amountIn) swapExecute.fee = cache.amountIn;
                    cache.amountIn = swapExecute.exactOut ? cache.amountIn + swapExecute.fee : cache.amountIn - swapExecute.fee;
                    return (cache.amountIn, cache.currentPrice, cross, cache.amountOut, swapExecute.fee);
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
        mapping(int24 => ILimitOrderStruct.LimitOrderTickData) storage limitOrderTicks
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
