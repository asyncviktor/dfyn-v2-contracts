// SPDX-License-Identifier: GPL-2.0-or-later

pragma solidity >=0.8.0;

import "./FullMath.sol";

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
}
