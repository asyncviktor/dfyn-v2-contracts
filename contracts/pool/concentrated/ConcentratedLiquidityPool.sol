// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;
import "../../interfaces/IVaultMinimal.sol";
import "../../interfaces/IMasterDeployer.sol";
// import "../../interfaces/IDfynCallee.sol";
import "../../interfaces/IDfynRouter.sol";
import "../../interfaces/IPoolDeployer.sol";
import "../../interfaces/IPositionManager.sol";
// import "../../interfaces/IConcentratedLiquidityPool.sol";
import "../../interfaces/ILimitOrder.sol";
import "../../interfaces/ILimitOrderManager.sol";
import "../../libraries/FullMath.sol";
import "../../libraries/TickMath.sol";
// import "../../libraries/UnsafeMath.sol";
import "../../libraries/DyDxMath.sol";
import "../../libraries/FeeHandler.sol";
import "../../libraries/Ticks.sol";
import "../../libraries/SwapExcecuter.sol";
import "../../libraries/Validators.sol";
import "../../interfaces/IDfynCallBack.sol";

// import "hardhat/console.sol";

/// @notice Dfyn's Concentrated liquidity pool implementation.
/// @dev Amounts are considered to be in Vault shared
contract ConcentratedLiquidityPool is IConcentratedLiquidityPoolStruct, ILimitOrderStruct {
    using Ticks for mapping(int24 => Tick);
    event Mint(address indexed owner, uint256 amount0, uint256 amount1, int24 tickLower, int24 tickUpper);
    event Burn(address indexed owner, uint256 amount0, uint256 amount1, int24 tickLower, int24 tickUpper);
    event Collect(address indexed sender, uint256 amount0, uint256 amount1);
    event Swap(address indexed recipient, uint256 amountIn, uint256 amountOut, bool zeroForOne, int24 tick);
    event SwapFeeUpdated(uint256 newSwapFee);
    event LimitOrderFeeUpdated(uint256 newLimitOrderFee);
    event CreateLimitOrder(int24 tick, uint256 amount, bool zeroForOne);
    event ClaimLimitOrder(int24 tick, uint256 amount, bool zeroForOne);
    event CancelLimitOrder(int24 tick, uint256 amount, bool zeroForOne);

    uint24 internal constant MAX_FEE = 100000; /// @dev Maximum `swapFee` is 10%.
    uint24 internal constant MIN_FEE = 100; /// @dev Maximum `swapFee` is 10%.
    /// @dev Reference: tickSpacing of 100 -> 2% between ticks.
    uint24 internal tickSpacing;
    uint24 internal swapFee; /// @dev 1000 corresponds to 0.1% fee. Fee is measured in pips.
    uint128 internal MAX_TICK_LIQUIDITY;

    address internal dfynFeeTo;
    IVaultMinimal internal vault;
    IMasterDeployer internal masterDeployer;

    address internal token0;
    address internal token1;
    /// @dev Owner of the pool, i.e. factory
    address public owner;
    address public limitOrderManager;

    uint128 public liquidity;

    uint160 internal secondsGrowthGlobal; /// @dev Multiplied by 2^128.
    uint32 internal lastObservation;

    uint256 public feeGrowthGlobal0; /// @dev All fee growth counters are multiplied by 2^128.
    uint256 public feeGrowthGlobal1;

    uint256 public dfynFee;
    uint256 public limitOrderFee;

    uint256 public token0LimitOrderFee;
    uint256 public token1LimitOrderFee;

    uint128 internal token0ProtocolFee;
    uint128 internal token1ProtocolFee;

    uint128 public reserve0; /// @dev `vault` share balance tracker.
    uint128 public reserve1;

    uint256 public limitOrderReserve0;
    uint256 public limitOrderReserve1;

    uint160 internal price; /// @dev Sqrt of price aka. √(y/x), multiplied by 2^96.
    int24 public nearestTick; /// @dev Tick that is just below the current price.

    uint256 internal unlocked;

    uint256 public tickCount;

    mapping(int24 => Tick) public ticks;
    mapping(int24 => LimitOrderTickData) public limitOrderTicks;
    mapping(address => mapping(int24 => mapping(int24 => Position))) public positions;

    /// @dev Error list to optimize around pool requirements.
    error Locked();
    error ZeroAddress();
    error InvalidToken();
    error InvalidFee();
    error InvalidLimitOrderFee();
    error LiquidityOverflow();
    error Token0Missing();
    error Token1Missing();
    error InvalidTick();
    error LowerEven();
    error UpperOdd();
    error MaxTickLiquidity();
    error Overflow();
    error OnlyOwner();
    error ZeroAmount();
    error OnlyLimitOrderManager();

    /*
    Error Codes
    E1-ZeroAmount
    E2-LimitOrder:Out OF Fund
    E3-LimitOrder:Fund Liquidated
    E4-Swap:Tick out of bounds
    E5-Limitorder:Invalid LowerOld
    E6-Limitorder:Invalid UpperOld
    E7-Limitorder:Invalid Tick Order
    TM-Token missing
     */

    constructor() {
        owner = IPoolDeployer(msg.sender).factory();
    }

    function initialize(
        bytes memory _deployData,
        address _masterDeployer,
        address _limitOrderManager,
        uint160 _price
    ) external onlyOwner {
        (token0, token1, tickSpacing) = abi.decode(_deployData, (address, address, uint24));
        if (token0 == address(0) || token1 == address(0)) revert ZeroAddress();
        masterDeployer = IMasterDeployer(_masterDeployer);
        vault = IVaultMinimal(masterDeployer.vault());
        dfynFeeTo = masterDeployer.dfynFeeTo();
        MAX_TICK_LIQUIDITY = Ticks.getMaxLiquidity(tickSpacing);
        setPrice(_price);
        unlocked = 1;
        lastObservation = uint32(block.timestamp);
        limitOrderManager = _limitOrderManager;
        tickCount = 3;
    }

    /// @dev Only set immutable variables here - state changes made here will not be used.
    /// @dev Called only once from the factory.
    /// @dev Price is not a constructor parameter to allow for predictable address calculation.
    function setPrice(uint160 _price) internal {
        if (price == 0) {
            TickMath.validatePrice(_price, tickSpacing);
            int24 currentPriceTick = TickMath.getTickAtSqrtRatio(_price);
            currentPriceTick = currentPriceTick - (currentPriceTick % int24(tickSpacing));
            ticks[TickMath.MIN_TICK] = Tick(TickMath.MIN_TICK, currentPriceTick, uint128(0), 0, 0, 0);
            ticks[currentPriceTick] = Tick(TickMath.MIN_TICK, TickMath.MAX_TICK, uint128(0), 0, 0, 0);
            ticks[TickMath.MAX_TICK] = Tick(currentPriceTick, TickMath.MAX_TICK, uint128(0), 0, 0, 0);
            limitOrderTicks[currentPriceTick].isActive = true;
            limitOrderTicks[TickMath.MIN_TICK].isActive = true;
            limitOrderTicks[TickMath.MAX_TICK].isActive = true;
            nearestTick = currentPriceTick;
            price = _price;
        }
    }

    /// @dev Mints LP tokens - should be called via the CL pool manager contract.
    function mint(MintParams memory mintParams) public lock returns (uint256 liquidityMinted) {
        Validators._ensureTickSpacing(mintParams.lower, mintParams.upper, tickSpacing);
        uint256 priceLower = uint256(TickMath.getSqrtRatioAtTick(mintParams.lower));

        uint256 priceUpper = uint256(TickMath.getSqrtRatioAtTick(mintParams.upper));
        uint256 currentPrice = uint256(price);

        liquidityMinted = DyDxMath.getLiquidityForAmounts(
            priceLower,
            priceUpper,
            currentPrice,
            uint256(mintParams.amount1Desired),
            uint256(mintParams.amount0Desired)
        );

        // Ensure no overflow happens when we cast from uint256 to int128.
        if (liquidityMinted > uint128(type(int128).max)) revert Overflow();

        _updateSecondsPerLiquidity(uint256(liquidity));

        unchecked {
            (uint256 amount0Fees, uint256 amount1Fees) = _updatePosition(
                msg.sender,
                mintParams.lower,
                mintParams.upper,
                int128(uint128(liquidityMinted))
            );
            if (amount0Fees > 0) {
                _transfer(token0, amount0Fees, msg.sender, false);
                reserve0 -= uint128(amount0Fees);
            }
            if (amount1Fees > 0) {
                _transfer(token1, amount1Fees, msg.sender, false);
                reserve1 -= uint128(amount1Fees);
            }

            if (priceLower <= currentPrice && currentPrice < priceUpper) liquidity += uint128(liquidityMinted);
        }
        InsertTickParams memory data = InsertTickParams({
            nearestTick: nearestTick,
            currentPrice: uint160(currentPrice),
            tickCount: tickCount,
            amount: uint128(liquidityMinted)
        });

        (nearestTick, tickCount) = Ticks.insert(
            ticks,
            limitOrderTicks,
            feeGrowthGlobal0,
            feeGrowthGlobal1,
            secondsGrowthGlobal,
            mintParams.lowerOld,
            mintParams.lower,
            mintParams.upperOld,
            mintParams.upper,
            data
        );

        (uint128 amount0Actual, uint128 amount1Actual) = DyDxMath.getAmountsForLiquidity(
            priceLower,
            priceUpper,
            currentPrice,
            liquidityMinted,
            true
        );

        IPositionManager(msg.sender).mintCallback(token0, token1, amount0Actual, amount1Actual, mintParams.native);

        if (amount0Actual != 0) {
            reserve0 += amount0Actual;
            if (reserve0 + limitOrderReserve0 > _balance(token0)) revert Token0Missing();
        }

        if (amount1Actual != 0) {
            reserve1 += amount1Actual;
            if (reserve1 + limitOrderReserve1 > _balance(token1)) revert Token1Missing();
        }

        emit Mint(msg.sender, amount0Actual, amount1Actual, mintParams.lower, mintParams.upper);
    }

    /// @notice Burns a limit order position
    /// @param lower lower tick
    /// @param upper upper tick
    /// @param amount amount to burn
    function burn(
        int24 lower,
        int24 upper,
        uint128 amount
    )
        public
        lock
        returns (
            uint256 token0Amount,
            uint256 token1Amount,
            uint256 token0Fees,
            uint256 token1Fees
        )
    {
        uint160 priceLower = TickMath.getSqrtRatioAtTick(lower);
        uint160 priceUpper = TickMath.getSqrtRatioAtTick(upper);
        uint160 currentPrice = price;

        _updateSecondsPerLiquidity(uint256(liquidity));

        unchecked {
            if (priceLower <= currentPrice && currentPrice < priceUpper) liquidity -= amount;
        }

        (token0Amount, token1Amount) = DyDxMath.getAmountsForLiquidity(
            uint256(priceLower),
            uint256(priceUpper),
            uint256(currentPrice),
            uint256(amount),
            false
        );

        // Ensure no overflow happens when we cast from uint128 to int128.
        if (amount > uint128(type(int128).max)) revert Overflow();

        (token0Fees, token1Fees) = _updatePosition(msg.sender, lower, upper, -int128(amount));

        uint256 amount0;
        uint256 amount1;

        unchecked {
            amount0 = token0Amount + token0Fees;
            amount1 = token1Amount + token1Fees;
            reserve0 -= uint128(amount0);
            reserve1 -= uint128(amount1);
        }

        _transferBothTokens(msg.sender, amount0, amount1);

        (nearestTick, tickCount) = Ticks.remove(ticks, limitOrderTicks, lower, upper, amount, nearestTick, tickCount);

        emit Burn(msg.sender, amount0, amount1, lower, upper);
    }

    function collect(int24 lower, int24 upper) public lock returns (uint256 amount0fees, uint256 amount1fees) {
        (amount0fees, amount1fees) = _updatePosition(msg.sender, lower, upper, 0);

        reserve0 -= uint128(amount0fees);
        reserve1 -= uint128(amount1fees);

        _transferBothTokens(msg.sender, amount0fees, amount1fees);

        emit Collect(msg.sender, amount0fees, amount1fees);
    }

    /// @dev Swaps one token for another. The router must prefund this contract and ensure there isn't too much slippage.
    function swap(bytes memory data, bytes memory path) public lock returns (uint256 amountOut, uint256 amountIn) {
        // TODO:[amountOut] change uint256(inAmount) to int256(tradeAmount)
        // console.log("hello");
        (bool zeroForOne, address recipient, bool unwrapVault, int256 quantity) = abi.decode(data, (bool, address, bool, int256));

        // bool exactIn = quantity > 0;
        // TODO:[amountOut] add int(remainingAmount) and set to int256(tradeAmount)
        SwapCache memory cache = SwapCache({
            feeAmount: 0,
            protocolFee: 0,
            feeGrowthGlobalA: zeroForOne ? feeGrowthGlobal1 : feeGrowthGlobal0,
            feeGrowthGlobalB: zeroForOne ? feeGrowthGlobal0 : feeGrowthGlobal1,
            currentPrice: uint256(price),
            currentLiquidity: uint256(liquidity),
            amountIn: quantity > 0 ? uint256(quantity) : 0,
            amountOut: quantity > 0 ? 0 : uint256(-quantity),
            totalAmount: 0,
            exactIn: quantity > 0,
            nextTickToCross: zeroForOne ? nearestTick : ticks[nearestTick].nextTick,
            limitOrderAmountOut: 0, //amount of output given by limitorder
            limitOrderAmountIn: 0, //amount of input limitorder consumed
            limitOrderReserve: zeroForOne ? limitOrderReserve0 : limitOrderReserve1
        });
        _updateSecondsPerLiquidity(cache.currentLiquidity);
        // TODO:[amountOut] create exactIn var depending on direction of remaining amount
        // TODO:[amountOut] update to cache.remainingAmount and check while entry
        while ((cache.exactIn ? cache.amountIn != 0 : cache.amountOut != 0)) {
            SwapCacheLocal memory swapLocal = SwapCacheLocal({
                nextTickPrice: uint256(TickMath.getSqrtRatioAtTick(cache.nextTickToCross)),
                cross: false,
                fee: 0,
                amountIn: 0,
                amountOut: 0
            });
            // console.logUint(cache.amountIn);
            // console.logUint(cache.amountOut);
            // console.logInt(cache.nextTickToCross);

            require(cache.nextTickToCross != TickMath.MIN_TICK && cache.nextTickToCross != TickMath.MAX_TICK, "E4");

            // TODO:[amountOut] this should return amount out and amount in
            (cache.amountOut, cache.currentPrice, swapLocal.cross, cache.amountIn, swapLocal.fee) = SwapExcecuter
                ._executeConcentrateLiquidity(cache, zeroForOne, swapLocal.nextTickPrice, swapLocal.cross, swapFee);
            // console.logUint(cache.amountIn);
            // console.logUint(cache.amountOut);
            // reset amountIn and amountOut and update totalAmount
            cache.totalAmount += cache.exactIn ? cache.amountOut : cache.amountIn;
            (cache.amountOut, cache.amountIn) = cache.exactIn ? (uint256(0), cache.amountIn) : (cache.amountOut, uint256(0));

            // TODO:[amountOut] update remaining amount depending on exactIn or exactOut
            // cache.feeGrowthGlobalA is the feeGrowthGlobal counter for the output token.
            // It increases each swap step.
            // TODO:[amountOut] see how the fee growth will be impacted by amount out
            // console.logUint(swapLocal.fee);
            // console.logUint(dfynFee);
            // console.logUint(cache.feeGrowthGlobalB);
            // console.logUint(cache.feeGrowthGlobalA);
            // console.logUint(cache.currentLiquidity);

            if (swapLocal.fee != 0)
                (cache.protocolFee, cache.feeGrowthGlobalB) = FeeHandler.handleFees(
                    FeeHandler.FeeHandlerRequest({
                        feeAmount: swapLocal.fee,
                        dfynFee: dfynFee,
                        protocolFee: cache.protocolFee,
                        currentLiquidity: cache.currentLiquidity,
                        feeGrowthGlobal: cache.feeGrowthGlobalB
                    })
                );

            // console.log(swapLocal.cross);
            // console.logUint(cache.feeGrowthGlobalB);
            // console.logUint(cache.feeGrowthGlobalA);
            //checks limit order liquidity exist in next tick & excecutes if liquidity exist
            if (swapLocal.cross) {
                {
                    SwapExcecuter.ExecuteLimitResponse memory response = SwapExcecuter._executeLimitOrder(
                        ExecuteLimitOrderParams({
                            sqrtpriceX96: swapLocal.nextTickPrice,
                            tick: cache.nextTickToCross,
                            zeroForOne: zeroForOne,
                            amountIn: cache.amountIn,
                            amountOut: cache.amountOut,
                            limitOrderAmountOut: cache.limitOrderAmountOut,
                            limitOrderAmountIn: cache.limitOrderAmountIn,
                            cross: swapLocal.cross,
                            token0LimitOrderFee: token0LimitOrderFee,
                            token1LimitOrderFee: token1LimitOrderFee,
                            exactIn: cache.exactIn,
                            limitOrderFee: limitOrderFee
                        }),
                        limitOrderTicks
                    );
                    // Set the state of cache and other variables in scope
                    cache.amountIn = response.amountIn;
                    cache.amountOut = response.amountOut;
                    swapLocal.cross = response.cross;
                    token0LimitOrderFee = response.token0LimitOrderFee;
                    token1LimitOrderFee = response.token1LimitOrderFee;
                    cache.limitOrderAmountOut = response.limitOrderAmountOut;
                    cache.limitOrderAmountIn = response.limitOrderAmountIn;

                    // reset amountIn and amountOut and update totalAmount
                    cache.totalAmount += cache.exactIn ? cache.amountOut : cache.amountIn;
                    (cache.amountOut, cache.amountIn) = cache.exactIn ? (uint256(0), cache.amountIn) : (cache.amountOut, uint256(0));
                }
                if (swapLocal.cross)
                    (cache.currentLiquidity, cache.nextTickToCross) = Ticks.cross(
                        ticks,
                        Ticks.TickCrossRequest({
                            nextTickToCross: cache.nextTickToCross,
                            secondsGrowthGlobal: secondsGrowthGlobal,
                            currentLiquidity: cache.currentLiquidity,
                            feeGrowthGlobalA: cache.feeGrowthGlobalA,
                            feeGrowthGlobalB: cache.feeGrowthGlobalB,
                            zeroForOne: zeroForOne,
                            tickSpacing: tickSpacing
                        })
                    );
            }
        }

        price = uint160(cache.currentPrice);

        int24 newNearestTick = zeroForOne ? cache.nextTickToCross : ticks[cache.nextTickToCross].previousTick;

        if (nearestTick != newNearestTick) {
            nearestTick = newNearestTick;
            liquidity = uint128(cache.currentLiquidity);
        }

        (amountOut, amountIn) = cache.exactIn ? (cache.totalAmount, uint256(quantity)) : (uint256(-quantity), cache.totalAmount);

        if (zeroForOne) {
            _transfer(token1, amountOut, recipient, unwrapVault);
            emit Swap(recipient, amountIn, amountOut, zeroForOne, cache.nextTickToCross);
        } else {
            _transfer(token0, amountOut, recipient, unwrapVault);
            emit Swap(recipient, amountIn, amountOut, zeroForOne, cache.nextTickToCross);
        }

        IDfynCallBack(msg.sender).swapCallBack(cache.exactIn, unwrapVault, amountIn, amountOut, path);

        require(
            amountIn ==
                _balance(zeroForOne ? token0 : token1) -
                    ((zeroForOne ? reserve0 : reserve1) + (zeroForOne ? limitOrderReserve0 : limitOrderReserve1)),
            "TM"
        );
        _updateFees(zeroForOne, cache.feeGrowthGlobalB, uint128(cache.protocolFee));
        _updateReserves(zeroForOne, uint128(amountIn), amountOut, cache.limitOrderAmountIn, cache.limitOrderAmountOut);
        // adding limitOrder liquidity with normal liquidity
    }

    // --------------------------LimitOrder Functions----------------------------------- //
    function createLimitOrder(
        int24 tick,
        int24 lowerOld,
        int24 upperOld,
        uint256 amountIn,
        bool native,
        bool zeroForOne
    ) external lock {
        Validators._ensureValidLimitOrderTick(ticks, limitOrderTicks, tickSpacing, tick, lowerOld, upperOld);
        CreateLImitOrderParams memory params = CreateLImitOrderParams({
            tick: tick,
            lowerOld: lowerOld,
            upperOld: upperOld,
            zeroForOne: zeroForOne,
            amountIn: amountIn,
            price: price,
            nearestTick: nearestTick,
            tickCount: tickCount
        });
        (tickCount, nearestTick) = Ticks.insertLimitOrderTick(ticks, limitOrderTicks, params);
        ILimitOrderManager(msg.sender).limitOrderCallback(zeroForOne ? token0 : token1, amountIn, native);

        if (zeroForOne) {
            limitOrderReserve0 += amountIn;
            if (reserve0 + limitOrderReserve0 > _balance(token0)) revert Token0Missing();
        } else {
            limitOrderReserve1 += amountIn;
            if (reserve1 + limitOrderReserve1 > _balance(token1)) revert Token1Missing();
        }
        emit CreateLimitOrder(tick, amountIn, zeroForOne);
    }

    function claimLimitOrder(
        uint256 amountToClaim,
        int24 tick,
        bool zeroForOne
    ) external onlyLimitOrderManager lock {
        require(
            zeroForOne ? limitOrderTicks[tick].token1Claimable >= amountToClaim : limitOrderTicks[tick].token0Claimable >= amountToClaim,
            "E2"
        );

        (nearestTick, tickCount) = Ticks.claimLimitOrderTick(
            ticks,
            limitOrderTicks,
            tick,
            zeroForOne,
            amountToClaim,
            nearestTick,
            tickCount
        );

        if (zeroForOne) {
            limitOrderReserve1 -= amountToClaim;
            _transferToken(token1, msg.sender, amountToClaim);
        } else {
            limitOrderReserve0 -= amountToClaim;
            _transferToken(token0, msg.sender, amountToClaim);
        }
        if (
            limitOrderTicks[tick].token0Liquidity == 0 &&
            limitOrderTicks[tick].token1Liquidity == 0 &&
            limitOrderTicks[tick].token0Claimable == 0 &&
            limitOrderTicks[tick].token1Claimable == 0
        ) delete limitOrderTicks[tick];
        emit ClaimLimitOrder(tick, amountToClaim, zeroForOne);
    }

    function cancelLimitOrder(
        uint256 amount,
        int24 tick,
        bool zeroForOne
    ) external onlyLimitOrderManager lock {
        require(zeroForOne ? limitOrderTicks[tick].token0Liquidity >= amount : limitOrderTicks[tick].token1Liquidity >= amount, "E3");

        (nearestTick, tickCount) = Ticks.cancelLimitOrderTick(ticks, limitOrderTicks, tick, zeroForOne, amount, nearestTick, tickCount);

        if (
            limitOrderTicks[tick].token0Liquidity == 0 &&
            limitOrderTicks[tick].token1Liquidity == 0 &&
            limitOrderTicks[tick].token0Claimable == 0 &&
            limitOrderTicks[tick].token1Claimable == 0
        ) delete limitOrderTicks[tick];

        if (zeroForOne) {
            limitOrderReserve0 -= amount;
            _transferToken(token0, msg.sender, amount);
        } else {
            limitOrderReserve1 -= amount;
            _transferToken(token1, msg.sender, amount);
        }
        emit CancelLimitOrder(tick, amount, zeroForOne);
    }

    // -------------------------- LimitOrder Functions----------------------------------- //

    // --------------------------Fee Functions----------------------------------- //

    /// @dev Collects fees for dfyn protocol.
    function collectProtocolFee() public lock returns (uint128 amount0, uint128 amount1) {
        if (token0ProtocolFee > 1) {
            amount0 = token0ProtocolFee - 1;
            token0ProtocolFee = 1;
            reserve0 -= amount0;
            _transfer(token0, amount0, dfynFeeTo, false);
        }
        if (token1ProtocolFee > 1) {
            amount1 = token1ProtocolFee - 1;
            token1ProtocolFee = 1;
            reserve1 -= amount1;
            _transfer(token1, amount1, dfynFeeTo, false);
        }
    }

    /// @dev Collects LimitOrder Fee for dfyn protocol.
    function collectLimitOrderFee() public lock returns (uint256 amount0, uint256 amount1) {
        if (token0LimitOrderFee > 1) {
            amount0 = token0LimitOrderFee - 1;
            token0LimitOrderFee = 1;
            _transfer(token0, amount0, dfynFeeTo, false);
        }
        if (token1LimitOrderFee > 1) {
            amount1 = token1LimitOrderFee - 1;
            token1LimitOrderFee = 1;
            _transfer(token1, amount1, dfynFeeTo, false);
        }
    }

    /// @dev Updates `dfynFee` for Dfyn protocol Fee.
    function updateProtocolFee() external {
        (dfynFee, limitOrderFee) = IMasterDeployer(masterDeployer).protocolFee();
    }

    function updateSwapFee(uint24 _swapFee) external onlyOwner {
        if (_swapFee > MAX_FEE || _swapFee < MIN_FEE) revert InvalidFee();
        swapFee = _swapFee;
        emit SwapFeeUpdated(_swapFee);
    }

    /// @dev Generic formula for fee growth inside a range: (globalGrowth - growthBelow - growthAbove)
    /// - available counters: global, outside u, outside v.

    ///                  u         ▼         v
    /// ----|----|-------|xxxxxxxxxxxxxxxxxxx|--------|--------- (global - feeGrowthOutside(u) - feeGrowthOutside(v))

    ///             ▼    u                   v
    /// ----|----|-------|xxxxxxxxxxxxxxxxxxx|--------|--------- (global - (global - feeGrowthOutside(u)) - feeGrowthOutside(v))

    ///                  u                   v    ▼
    /// ----|----|-------|xxxxxxxxxxxxxxxxxxx|--------|--------- (global - feeGrowthOutside(u) - (global - feeGrowthOutside(v)))

    /// @notice Calculates the fee growth inside a range (per unit of liquidity).
    /// @dev Multiply `rangeFeeGrowth` delta by the provided liquidity to get accrued fees for some period.
    function rangeFeeGrowth(int24 lowerTick, int24 upperTick) public view returns (uint256 feeGrowthInside0, uint256 feeGrowthInside1) {
        int24 currentTick = TickMath.getTickAtSqrtRatio(price);

        Tick storage lower = ticks[lowerTick];
        Tick storage upper = ticks[upperTick];

        // Calculate fee growth below & above.
        uint256 _feeGrowthGlobal0 = feeGrowthGlobal0;
        uint256 _feeGrowthGlobal1 = feeGrowthGlobal1;
        uint256 feeGrowthBelow0;
        uint256 feeGrowthBelow1;
        uint256 feeGrowthAbove0;
        uint256 feeGrowthAbove1;

        if (lowerTick <= currentTick) {
            feeGrowthBelow0 = lower.feeGrowthOutside0;
            feeGrowthBelow1 = lower.feeGrowthOutside1;
        } else {
            feeGrowthBelow0 = _feeGrowthGlobal0 - lower.feeGrowthOutside0;
            feeGrowthBelow1 = _feeGrowthGlobal1 - lower.feeGrowthOutside1;
        }

        if (currentTick < upperTick) {
            feeGrowthAbove0 = upper.feeGrowthOutside0;
            feeGrowthAbove1 = upper.feeGrowthOutside1;
        } else {
            feeGrowthAbove0 = _feeGrowthGlobal0 - upper.feeGrowthOutside0;
            feeGrowthAbove1 = _feeGrowthGlobal1 - upper.feeGrowthOutside1;
        }

        feeGrowthInside0 = _feeGrowthGlobal0 - feeGrowthBelow0 - feeGrowthAbove0;
        feeGrowthInside1 = _feeGrowthGlobal1 - feeGrowthBelow1 - feeGrowthAbove1;
    }

    // --------------------------Fee Functions----------------------------------- //

    // --------------------------Internal Functions----------------------------------- //
    function _updateReserves(
        bool zeroForOne,
        uint128 inAmount,
        uint256 amountOut,
        uint256 limitOrderAmountIn,
        uint256 limitOrderAmountOut
    ) internal {
        if (zeroForOne) {
            uint128 newBalance = reserve0 + (inAmount - uint128(limitOrderAmountIn));
            if (uint256(newBalance) > _balance(token0)) revert Token0Missing();
            reserve0 = newBalance;
            unchecked {
                reserve1 -= uint128(amountOut - limitOrderAmountOut);
            }

            limitOrderReserve0 += limitOrderAmountIn;
            limitOrderReserve1 -= limitOrderAmountOut;
        } else {
            uint128 newBalance = reserve1 + (inAmount - uint128(limitOrderAmountIn));
            if (uint256(newBalance) > _balance(token1)) revert Token1Missing();
            reserve1 = newBalance;
            unchecked {
                reserve0 -= uint128(amountOut - limitOrderAmountOut);
            }

            limitOrderReserve0 -= limitOrderAmountOut;
            limitOrderReserve1 += limitOrderAmountIn;
        }
    }

    function _updateFees(
        bool zeroForOne,
        uint256 feeGrowthGlobal,
        uint128 protocolFee
    ) internal {
        if (zeroForOne) {
            feeGrowthGlobal0 = feeGrowthGlobal;
            token0ProtocolFee += protocolFee;
        } else {
            feeGrowthGlobal1 = feeGrowthGlobal;
            token1ProtocolFee += protocolFee;
        }
    }

    function _updatePosition(
        address _owner,
        int24 lower,
        int24 upper,
        int128 amount
    ) internal returns (uint256 amount0Fees, uint256 amount1Fees) {
        Position storage position = positions[_owner][lower][upper];

        (uint256 rangeFeeGrowth0, uint256 rangeFeeGrowth1) = rangeFeeGrowth(lower, upper);
        if (position.feeGrowthInside0Last <= rangeFeeGrowth0) {
            amount0Fees = FullMath.mulDiv(
                rangeFeeGrowth0 - position.feeGrowthInside0Last,
                position.liquidity,
                0x100000000000000000000000000000000
            );
            position.feeGrowthInside0Last = rangeFeeGrowth0;
        }
        if (position.feeGrowthInside1Last <= rangeFeeGrowth1) {
            amount1Fees = FullMath.mulDiv(
                rangeFeeGrowth1 - position.feeGrowthInside1Last,
                position.liquidity,
                0x100000000000000000000000000000000
            );
            position.feeGrowthInside1Last = rangeFeeGrowth1;
        }

        if (amount < 0) {
            position.liquidity -= uint128(-amount);
        }

        if (amount > 0) {
            position.liquidity += uint128(amount);
            // Prevents a global liquidity overflow in even if all ticks are initialised.
            if (position.liquidity > MAX_TICK_LIQUIDITY) revert LiquidityOverflow();
        }
    }

    function _updateSecondsPerLiquidity(uint256 currentLiquidity) internal {
        unchecked {
            uint256 diff = block.timestamp - uint256(lastObservation);
            if (diff > 0 && currentLiquidity > 0) {
                lastObservation = uint32(block.timestamp); // Overfyarnlow in 2106. Don't do staking rewards in the year 2106.
                secondsGrowthGlobal += uint160((diff << 128) / currentLiquidity);
            }
        }
    }

    function _balance(address token) private view returns (uint256 balance) {
        balance = vault.balanceOf(token, address(this));
    }

    function _transfer(
        address token,
        uint256 shares,
        address to,
        bool unwrapVault
    ) internal {
        if (unwrapVault) {
            vault.withdraw(token, address(this), to, 0, shares);
        } else {
            vault.transfer(token, address(this), to, shares);
        }
    }

    function _transferBothTokens(
        address to,
        uint256 shares0,
        uint256 shares1
    ) internal {
        vault.transfer(token0, address(this), to, shares0);
        vault.transfer(token1, address(this), to, shares1);
    }

    function _transferToken(
        address token,
        address to,
        uint256 shares
    ) internal {
        vault.transfer(token, address(this), to, shares);
    }

    // --------------------------Internal Functions----------------------------------- //

    // --------------------------Getter Functions----------------------------------- //

    function getAssets() public view returns (address[] memory assets) {
        assets = new address[](2);
        assets[0] = token0;
        assets[1] = token1;
    }

    function getImmutables()
        public
        view
        returns (
            uint128 _MAX_TICK_LIQUIDITY,
            uint24 _tickSpacing,
            uint24 _swapFee,
            address _dfynFeeTo,
            IVaultMinimal _vault,
            IMasterDeployer _masterDeployer,
            address _token0,
            address _token1
        )
    {
        _MAX_TICK_LIQUIDITY = MAX_TICK_LIQUIDITY;
        _tickSpacing = tickSpacing;
        _swapFee = swapFee; // 1000 corresponds to 0.1% fee.
        _dfynFeeTo = dfynFeeTo;
        _vault = vault;
        _masterDeployer = masterDeployer;
        _token0 = token0;
        _token1 = token1;
    }

    function getPriceAndNearestTicks() external view returns (uint160 _price, int24 _nearestTick) {
        _price = price;
        _nearestTick = nearestTick;
    }

    function getTokenProtocolFees() external view returns (uint128 _token0ProtocolFee, uint128 _token1ProtocolFee) {
        _token0ProtocolFee = token0ProtocolFee;
        _token1ProtocolFee = token1ProtocolFee;
    }

    function getReserves() external view returns (uint128 _reserve0, uint128 _reserve1) {
        _reserve0 = reserve0;
        _reserve1 = reserve1;
    }

    function getSecondsGrowthAndLastObservation() public view returns (uint160 _secondsGrowthGlobal, uint32 _lastObservation) {
        _secondsGrowthGlobal = secondsGrowthGlobal;
        _lastObservation = lastObservation;
    }

    // --------------------------Getter Functions----------------------------------- //

    // --------------------------Modifiers----------------------------------- //
    modifier lock() {
        if (unlocked == 2) revert Locked();
        unlocked = 2;
        _;
        unlocked = 1;
    }

    modifier onlyOwner() {
        _onlyOwner();
        _;
    }

    modifier onlyLimitOrderManager() {
        _onlyLimitOrderManager();
        _;
    }

    function _onlyOwner() internal view {
        if (msg.sender != owner) revert OnlyOwner();
    }

    function _onlyLimitOrderManager() internal view {
        if (msg.sender != limitOrderManager) revert OnlyLimitOrderManager();
    }

    // --------------------------Modifiers----------------------------------- //
}
