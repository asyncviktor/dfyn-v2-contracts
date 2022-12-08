// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;
import "./IConcentratedLiquidityPool.sol";

interface ILimitOrderStruct {
    // struct LimitOrderTickData {
    //     uint256 token0Liquidity;
    //     uint256 token1Liquidity;
    //     uint256 token0Claimable;
    //     uint256 token1Claimable;
    //     bool isActive;
    // }

    struct CreateLImitOrderParams {
        int24 tick;
        int24 lowerOld;
        int24 upperOld;
        bool zeroForOne;
        uint256 amountIn;
        uint160 price;
        int24 nearestTick;
        uint256 tickCount;
    }

    struct ExecuteLimitOrderParams {
        int24 tick;
        bool cross;
        bool exactIn;
        bool zeroForOne;
        uint256 sqrtpriceX96;
        uint256 amountIn;
        uint256 amountOut;
        uint256 limitOrderAmountOut;
        uint256 limitOrderAmountIn;
        uint256 limitOrderFee;
        uint256 token0LimitOrderFee;
        uint256 token1LimitOrderFee;
    }

    enum LimitOrderStatus {
        closed,
        active
    }

    struct LimitOrder {
        IConcentratedLiquidityPool pool;
        uint256 id;
        int24 tick;
        uint256 sqrtpriceX96;
        bool zeroForOne;
        uint256 amountIn;
        uint256 amountOut;
        uint256 claimedAmount;
        LimitOrderStatus status;
    }
}

interface ILimitOrder {
    function limitOrderTicks(int24 _tick) external view returns (IConcentratedLiquidityPoolStruct.LimitOrderTickData memory);

    function updateLimitOrderFee(uint24 _barFee) external;

    function createLimitOrder(
        int24 tick,
        int24 lowerOld,
        int24 upperOld,
        uint256 amountIn,
        bool native,
        bool zeroForOne
    ) external;

    function claimLimitOrder(
        uint256 amount,
        int24 tick,
        bool zeroForOne
    ) external;

    function cancelLimitOrder(
        uint256 amount,
        int24 tick,
        bool zeroForOne
    ) external;
}
