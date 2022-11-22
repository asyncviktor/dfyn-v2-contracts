// SPDX-License-Identifier: GPL-2.0-or-later

pragma solidity >=0.8.0;

import "./FullMath.sol";

/// @notice Math library that facilitates fee handling for Dfyn's Concentrated Liquidity Pools.
library FeeHandler {
    struct FeeHandlerRequest {
        uint256 output;
        uint24 swapFee;
        uint256 dfynFee;
        uint256 currentLiquidity;
        uint256 totalFeeAmount;
        uint256 amountOut;
        uint256 protocolFee;
        uint256 feeGrowthGlobal;
    }
    struct FeeHandlerResponse {
        uint256 output;
        uint24 swapFee;
        uint256 dfynFee;
        uint256 currentLiquidity;
        uint256 totalFeeAmount;
        uint256 amountOut;
        uint256 protocolFee;
        uint256 feeGrowthGlobal;
    }

    function handleFees(FeeHandlerRequest memory request)
        internal
        pure
        returns (
            uint256,
            uint256,
            uint256,
            uint256
        )
    {
        // use exactIn
        uint256 feeAmount = FullMath.mulDivRoundingUp(request.output, request.swapFee, 1e6);

        request.totalFeeAmount += feeAmount;

        request.amountOut += request.output - feeAmount;

        // Calculate `protocolFee` and convert pips to bips.
        uint256 feeDelta = FullMath.mulDivRoundingUp(feeAmount, request.dfynFee, 1e4);

        request.protocolFee += feeDelta;

        // Updating `feeAmount` based on the protocolFee.
        feeAmount -= feeDelta;

        request.feeGrowthGlobal += FullMath.mulDiv(feeAmount, 0x100000000000000000000000000000000, request.currentLiquidity);

        return (request.totalFeeAmount, request.amountOut, request.protocolFee, request.feeGrowthGlobal);
    }

    function handleFeesAmountOut(uint256 amountIn, uint24 swapFee) internal pure returns (uint256 amountOut) {
        amountOut = FullMath.mulDivRoundingUp(amountIn, 1e6, 1e6 - swapFee);
    }

    function handleLimitOrderFees(
        bool zeroForOne,
        uint256 amountToClaim,
        uint256 limitOrderFee,
        uint256 totalLimitOrderFeeToken0,
        uint256 totalLimitOrderFeeToken1
    )
        internal
        pure
        returns (
            uint256,
            uint256,
            uint256
        )
    {
        uint256 feeAmount = FullMath.mulDivRoundingUp(amountToClaim, limitOrderFee, 1e6);
        uint256 amountOut = amountToClaim - feeAmount;

        if (zeroForOne) {
            totalLimitOrderFeeToken1 += feeAmount;
        } else {
            totalLimitOrderFeeToken0 += feeAmount;
        }

        return (amountOut, totalLimitOrderFeeToken0, totalLimitOrderFeeToken1);
    }
}
