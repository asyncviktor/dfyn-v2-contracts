// SPDX-License-Identifier: GPL-2.0-or-later

pragma solidity >=0.8.0;

import "./FullMath.sol";
// import "./TickMath.sol";
import "./Ticks.sol";

import "../interfaces/IConcentratedLiquidityPool.sol";

/// @notice Math library that facilitates fee handling for Dfyn's Concentrated Liquidity Pools.
library FeeHandler {
    struct FeeHandlerRequest {
        uint256 feeAmount;
        uint256 dfynFee;
        uint256 currentLiquidity;
        uint256 protocolFee;
        uint256 feeGrowthGlobal;
    }

    function handleFees(FeeHandlerRequest memory request) internal pure returns (uint256, uint256) {
        // Calculate `protocolFee` and convert pips to bips.
        uint256 feeDelta = FullMath.mulDivRoundingUp(request.feeAmount, request.dfynFee, 1e4);

        request.protocolFee += feeDelta;

        // Updating `request.feeAmount` based on the protocolFee.
        request.feeAmount -= feeDelta;

        request.feeGrowthGlobal += FullMath.mulDivRoundingUp(
            request.feeAmount,
            0x100000000000000000000000000000000,
            request.currentLiquidity
        );

        return (request.protocolFee, request.feeGrowthGlobal);
    }

    function handleLimitOrderFees(
        bool zeroForOne,
        uint256 feeAmount,
        uint256 totalLimitOrderFeeToken0,
        uint256 totalLimitOrderFeeToken1
    ) internal pure returns (uint256, uint256) {
        if (zeroForOne) {
            totalLimitOrderFeeToken0 += feeAmount;
        } else {
            totalLimitOrderFeeToken1 += feeAmount;
        }

        return (totalLimitOrderFeeToken0, totalLimitOrderFeeToken1);
    }

    function rangeFeeGrowth(
        mapping(int24 => IConcentratedLiquidityPoolStruct.Tick) storage ticks,
        int24 lowerTick,
        int24 upperTick,
        uint160 price,
        uint256 _feeGrowthGlobal0,
        uint256 _feeGrowthGlobal1
    ) external view returns (uint256 feeGrowthInside0, uint256 feeGrowthInside1) {
        int24 currentTick = TickMath.getTickAtSqrtRatio(price);

        // Calculate fee growth below & above.
        uint256 feeGrowthBelow0;
        uint256 feeGrowthBelow1;
        uint256 feeGrowthAbove0;
        uint256 feeGrowthAbove1;
        {
            IConcentratedLiquidityPoolStruct.Tick storage lower = ticks[lowerTick];
            if (lowerTick <= currentTick) {
                feeGrowthBelow0 = lower.feeGrowthOutside0;
                feeGrowthBelow1 = lower.feeGrowthOutside1;
            } else {
                feeGrowthBelow0 = _feeGrowthGlobal0 - lower.feeGrowthOutside0;
                feeGrowthBelow1 = _feeGrowthGlobal1 - lower.feeGrowthOutside1;
            }
        }
        {
            IConcentratedLiquidityPoolStruct.Tick storage upper = ticks[upperTick];
            if (currentTick < upperTick) {
                feeGrowthAbove0 = upper.feeGrowthOutside0;
                feeGrowthAbove1 = upper.feeGrowthOutside1;
            } else {
                feeGrowthAbove0 = _feeGrowthGlobal0 - upper.feeGrowthOutside0;
                feeGrowthAbove1 = _feeGrowthGlobal1 - upper.feeGrowthOutside1;
            }
        }
        {
            feeGrowthInside0 = _feeGrowthGlobal0 - feeGrowthBelow0 - feeGrowthAbove0;
            feeGrowthInside1 = _feeGrowthGlobal1 - feeGrowthBelow1 - feeGrowthAbove1;
        }
    }
}
