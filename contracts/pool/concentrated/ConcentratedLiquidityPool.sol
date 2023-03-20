// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;
import "../../interfaces/IVaultMinimal.sol";
import "../../interfaces/IMasterDeployer.sol";
// import "../../interfaces/IDfynCallee.sol";
// import "../../interfaces/IDfynRouter.sol";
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
// import "../../libraries/PositionHandler.sol";
import "../../interfaces/IDfynCallBack.sol";

// import "hardhat/console.sol";

/// @notice Dfyn's Concentrated liquidity pool implementation.
/// @dev Amounts are considered to be in Vault shares
contract ConcentratedLiquidityPool is IConcentratedLiquidityPoolStruct, ILimitOrderStruct {
    using Ticks for mapping(int24 => Tick);
    event Mint(address indexed owner, uint256 amount0, uint256 amount1, int24 tickLower, int24 tickUpper);
    event Burn(address indexed owner, uint256 amount0, uint256 amount1, int24 tickLower, int24 tickUpper);
    event Collect(address indexed sender, uint256 amount0, uint256 amount1);
    event Swap(address indexed recipient, uint256 amountIn, uint256 amountOut, bool zeroForOne, int24 tick, uint160 price);
    event SwapFeeUpdated(uint256 newSwapFee);
    event LimitOrderFeeUpdated(uint256 newLimitOrderFee);
    event CreateLimitOrder(int24 tick, uint256 amount, bool zeroForOne);
    event ClaimLimitOrder(int24 tick, uint256 amount, bool zeroForOne, uint128 rebate, uint256 fee);
    event CancelLimitOrder(int24 tick, uint256 amount, bool zeroForOne);

    uint24 internal constant MAX_FEE = 100000; /// @dev Maximum `swapFee` is 10%.
    uint24 internal constant MIN_FEE = 100; /// @dev Minimum `swapFee` is 0.01%.
    /// @dev Reference: tickSpacing of 100 -> 2% between ticks.
    uint24 internal tickSpacing;
    uint24 internal swapFee;
    uint24 public limitOrderCharge;
    uint24 public rebateRate; /// @dev 1000 corresponds to 0.1% fee. Fee is measured in pips.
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
    uint256 public token0Rebate;
    uint256 public token1Rebate;

    uint128 internal token0ProtocolFee;
    uint128 internal token1ProtocolFee;

    uint128 public reserve0; /// @dev `vault` share balance tracker.
    uint128 public reserve1;

    uint256 public limitOrderReserve0;
    uint256 public limitOrderReserve1;

    uint160 internal price; /// @dev Sqrt of price aka. √(y/x), multiplied by 2^96.
    uint160 public nearestPrice; // todo make internal later
    int24 public nearestTick; /// @dev Tick that is just below the current price.

    uint256 internal unlocked;

    uint256 public tickCount;
    bool private initialized;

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
    error WrongRate();
    error ExcessRebate();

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
    AI-Already Initialized
     */

    constructor() {
        owner = IPoolDeployer(msg.sender).factory();
    }

    function initialize(
        bytes memory _deployData,
        address _masterDeployer,
        address _limitOrderManager,
        uint160 _price
    ) external onlyOwner initializer {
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
        initialized = true;
    }

    /// @dev Only set immutable variables here - state changes made here will not be used.
    /// @dev Called only once from the factory.
    /// @dev Price is not a constructor parameter to allow for predictable address calculation.
    function setPrice(uint160 _price) internal {
        if (price == 0) {
            int24 currentPriceTick = TickMath.validNearestTick(_price, tickSpacing);
            Ticks.updateInitialTicks(ticks, limitOrderTicks, currentPriceTick);
            nearestTick = currentPriceTick;
            price = _price;
            nearestPrice = _price;
        }
    }

    function setLimitOrderCharge(bool _isRebate, uint24 _rate) external onlyLimitOrderManager {
        if (_isRebate) {
            rebateRate = _rate;
        } else {
            limitOrderCharge = _rate;
        }
    }

    function setDfynTo() external {
        dfynFeeTo = IMasterDeployer(masterDeployer).dfynFeeTo();
    }

    /// @dev Mints LP tokens - should be called via the CL pool manager contract.
    function mint(MintParams memory mintParams) public lock returns (uint256 liquidityMinted) {
        Validators._ensureTickSpacing(mintParams.lower, mintParams.upper, tickSpacing);
        uint256 priceLower = uint256(TickMath.getSqrtRatioAtTick(mintParams.lower));

        uint256 priceUpper = uint256(TickMath.getSqrtRatioAtTick(mintParams.upper));
        uint256 currentPrice = uint256(nearestPrice);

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

        InsertTickParams memory data = InsertTickParams({
            nearestTick: nearestTick,
            currentPrice: uint160(currentPrice),
            tickCount: tickCount,
            amount: uint128(liquidityMinted),
            tickAtPrice: TickMath.getTickAtSqrtRatio(uint160(currentPrice))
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

        unchecked {
            (uint256 amount0Fees, uint256 amount1Fees) = _updatePosition(
                msg.sender,
                mintParams.lower,
                mintParams.upper,
                int128(uint128(liquidityMinted))
            );
            if (amount0Fees != 0) {
                _transfer(token0, amount0Fees, msg.sender, false);
                reserve0 -= uint128(amount0Fees);
            }
            if (amount1Fees != 0) {
                _transfer(token1, amount1Fees, msg.sender, false);
                reserve1 -= uint128(amount1Fees);
            }

            if (priceLower <= currentPrice && currentPrice < priceUpper) liquidity += uint128(liquidityMinted);
        }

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
            if (reserve0 + limitOrderReserve0 + token0LimitOrderFee > _balance(token0)) revert Token0Missing();
        }

        if (amount1Actual != 0) {
            reserve1 += amount1Actual;
            if (reserve1 + limitOrderReserve1 + token1LimitOrderFee > _balance(token1)) revert Token1Missing();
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
    function swap(bytes memory data, bytes calldata path) public lock returns (uint256 amountOut, uint256 amountIn) {
        (bool zeroForOne, address recipient, bool unwrapVault, int256 quantity) = abi.decode(data, (bool, address, bool, int256));

        SwapCache memory cache = SwapCache({
            protocolFee: 0,
            feeGrowthGlobalA: zeroForOne ? feeGrowthGlobal1 : feeGrowthGlobal0,
            feeGrowthGlobalB: zeroForOne ? feeGrowthGlobal0 : feeGrowthGlobal1,
            currentPrice: uint256(price),
            nearestPriceCached: uint256(nearestPrice),
            currentLiquidity: uint256(liquidity),
            amountIn: quantity > 0 ? uint256(quantity) : 0,
            amountOut: quantity > 0 ? 0 : uint256(-quantity),
            totalAmount: 0,
            exactIn: quantity > 0,
            nextTickToCross: zeroForOne ? nearestTick : ticks[nearestTick].nextTick,
            limitOrderAmountOut: 0, //amount of output given by limitorder
            limitOrderAmountIn: 0, //amount of input limitorder consumed
            limitOrderReserve: zeroForOne ? limitOrderReserve0 : limitOrderReserve1,
            limitOrderFeeGrowth: zeroForOne ? token0LimitOrderFee : token1LimitOrderFee,
            token0LimitOrderFee: token0LimitOrderFee,
            token1LimitOrderFee: token1LimitOrderFee
        });
        _updateSecondsPerLiquidity(cache.currentLiquidity);

        while ((cache.exactIn ? cache.amountIn != 0 : cache.amountOut != 0)) {
            SwapCacheLocal memory swapLocal = SwapCacheLocal({
                nextTickPrice: uint256(TickMath.getSqrtRatioAtTick(cache.nextTickToCross)),
                cross: false,
                fee: 0,
                amountIn: 0,
                amountOut: 0
            });

            require(cache.nextTickToCross != TickMath.MIN_TICK && cache.nextTickToCross != TickMath.MAX_TICK, "E4");
            if (cache.currentLiquidity != 0) {
                (cache.amountOut, cache.currentPrice, swapLocal.cross, cache.amountIn, swapLocal.fee) = SwapExcecuter
                    ._executeConcentrateLiquidity(
                        ConcStruct({
                            currentPrice: cache.currentPrice,
                            amountIn: cache.amountIn,
                            amountOut: cache.amountOut,
                            exactIn: cache.exactIn,
                            currentLiquidity: cache.currentLiquidity
                        }),
                        zeroForOne,
                        swapLocal.nextTickPrice,
                        swapFee
                    );
                // console.log(gasswap - gasleft());
                cache.totalAmount += cache.exactIn ? cache.amountOut : cache.amountIn;
                (cache.amountOut, cache.amountIn) = cache.exactIn ? (uint256(0), cache.amountIn) : (cache.amountOut, uint256(0));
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
            } else {
                cache.currentPrice = uint256(TickMath.getSqrtRatioAtTick(cache.nextTickToCross));
                swapLocal.cross = true;
            }
            if (!swapLocal.cross && cache.currentPrice == swapLocal.nextTickPrice && !zeroForOne)
                cache.nearestPriceCached = cache.currentPrice - 1;
            else cache.nearestPriceCached = cache.currentPrice;
            //checks limit order liquidity exist in next tick & excecutes if liquidity exist
            if (swapLocal.cross) {
                {
                    uint256 limitOrderLiquidity = zeroForOne
                        ? limitOrderTicks[cache.nextTickToCross].token1Liquidity
                        : limitOrderTicks[cache.nextTickToCross].token0Liquidity;
                    if (limitOrderLiquidity != 0) {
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
                                token0LimitOrderFee: cache.token0LimitOrderFee,
                                token1LimitOrderFee: cache.token1LimitOrderFee,
                                exactIn: cache.exactIn,
                                limitOrderFee: limitOrderFee
                            }),
                            limitOrderTicks,
                            limitOrderLiquidity
                        );
                        // Set the state of cache and other variables in scope
                        cache.amountIn = response.amountIn;
                        cache.amountOut = response.amountOut;
                        swapLocal.cross = response.cross;
                        cache.token0LimitOrderFee = response.token0LimitOrderFee;
                        cache.token1LimitOrderFee = response.token1LimitOrderFee;
                        cache.limitOrderAmountOut = response.limitOrderAmountOut;
                        cache.limitOrderAmountIn = response.limitOrderAmountIn;

                        // reset amountIn and amountOut and update totalAmount
                        cache.totalAmount += cache.exactIn ? cache.amountOut : cache.amountIn;
                        (cache.amountOut, cache.amountIn) = cache.exactIn ? (uint256(0), cache.amountIn) : (cache.amountOut, uint256(0));
                    }
                }
                if (swapLocal.cross) {
                    (cache.currentLiquidity, cache.nextTickToCross) = Ticks.cross(
                        ticks,
                        Ticks.TickCrossRequest({nextTickToCross: cache.nextTickToCross, currentLiquidity: cache.currentLiquidity}),
                        secondsGrowthGlobal,
                        cache.feeGrowthGlobalA,
                        cache.feeGrowthGlobalB,
                        zeroForOne,
                        tickSpacing
                    );
                } else {
                    cache.nearestPriceCached = zeroForOne ? cache.currentPrice + 1 : cache.currentPrice - 1;
                }
            }
        }
        price = uint160(cache.currentPrice);
        nearestPrice = uint160(cache.nearestPriceCached);
        int24 newNearestTick = zeroForOne ? cache.nextTickToCross : ticks[cache.nextTickToCross].previousTick;
        token0LimitOrderFee = cache.token0LimitOrderFee;
        token1LimitOrderFee = cache.token1LimitOrderFee;
        if (nearestTick != newNearestTick) {
            nearestTick = newNearestTick;
            liquidity = uint128(cache.currentLiquidity);
        }

        (amountOut, amountIn) = cache.exactIn ? (cache.totalAmount, uint256(quantity)) : (uint256(-quantity), cache.totalAmount);

        if (zeroForOne) {
            _transfer(token1, amountOut, recipient, unwrapVault);
        } else {
            _transfer(token0, amountOut, recipient, unwrapVault);
        }
        emit Swap(recipient, amountIn, amountOut, zeroForOne, cache.nextTickToCross, price);

        IDfynCallBack(msg.sender).swapCallBack(cache.exactIn, unwrapVault, amountIn, amountOut, path);

        require(
            amountIn <=
                _balance(zeroForOne ? token0 : token1) -
                    (
                        zeroForOne
                            ? reserve0 + limitOrderReserve0 + cache.limitOrderFeeGrowth
                            : reserve1 + limitOrderReserve1 + cache.limitOrderFeeGrowth
                    ),
            "TM"
        );
        cache.amountIn =
            amountIn -
            (zeroForOne ? (token0LimitOrderFee - cache.limitOrderFeeGrowth) : (token1LimitOrderFee - cache.limitOrderFeeGrowth));
        _updateFees(zeroForOne, cache.feeGrowthGlobalB, uint128(cache.protocolFee));
        _updateReserves(zeroForOne, uint128(cache.amountIn), amountOut, cache.limitOrderAmountIn, cache.limitOrderAmountOut);
    }

    // --------------------------LimitOrder Functions----------------------------------- //
    function createLimitOrder(
        int24 tick,
        int24 lowerOld,
        int24 upperOld,
        uint256 amountIn,
        bool native,
        bool zeroForOne,
        uint128 rebate
    ) external onlyLimitOrderManager lock {
        (tickCount, nearestTick) = Ticks.insertLimitOrderTick(
            ticks,
            limitOrderTicks,
            CreateLimitOrderParams({
                tick: tick,
                lowerOld: lowerOld,
                upperOld: upperOld,
                zeroForOne: zeroForOne,
                amountIn: amountIn,
                price: nearestPrice,
                nearestTick: nearestTick,
                tickCount: tickCount
            }),
            tickSpacing
        );
        ILimitOrderManager(msg.sender).limitOrderCallback(zeroForOne ? token0 : token1, amountIn, native);

        if (zeroForOne) {
            limitOrderReserve0 += amountIn;
            token1Rebate += rebate;
            if (reserve0 + limitOrderReserve0 + token0LimitOrderFee > _balance(token0)) revert Token0Missing();
        } else {
            limitOrderReserve1 += amountIn;
            token0Rebate += rebate;
            if (reserve1 + limitOrderReserve1 + token1LimitOrderFee > _balance(token1)) revert Token1Missing();
        }
        emit CreateLimitOrder(tick, amountIn, zeroForOne);
    }

    function claimLimitOrder(
        uint256 amountToClaim,
        int24 tick,
        bool zeroForOne,
        uint128 fee,
        uint128 rebate
    ) external onlyLimitOrderManager lock {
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
            token1LimitOrderFee = token1LimitOrderFee + fee - rebate;
            amountToClaim = amountToClaim + rebate - fee;
            token1Rebate -= rebate;
            _transferToken(token1, msg.sender, amountToClaim);
        } else {
            limitOrderReserve0 -= amountToClaim;
            token0LimitOrderFee = token0LimitOrderFee + fee - rebate;
            amountToClaim = amountToClaim + rebate - fee;
            token0Rebate -= rebate;
            _transferToken(token0, msg.sender, amountToClaim);
        }
        emit ClaimLimitOrder(tick, amountToClaim, zeroForOne, rebate, fee);
    }

    function cancelLimitOrder(
        uint256 amount,
        int24 tick,
        bool zeroForOne,
        uint128 rebate
    ) external onlyLimitOrderManager lock {
        // require(zeroForOne ? limitOrderTicks[tick].token0Liquidity >= amount : limitOrderTicks[tick].token1Liquidity >= amount, "E3");
        (nearestTick, tickCount) = Ticks.cancelLimitOrderTick(ticks, limitOrderTicks, tick, zeroForOne, amount, nearestTick, tickCount);

        if (zeroForOne) {
            limitOrderReserve0 -= amount;
            token1Rebate -= rebate;
            _transferToken(token0, msg.sender, amount);
        } else {
            limitOrderReserve1 -= amount;
            token0Rebate -= rebate;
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
        if (token0LimitOrderFee > token0Rebate) {
            amount0 = token0LimitOrderFee - token0Rebate;
            token0LimitOrderFee = token0Rebate;
            _transfer(token0, amount0, dfynFeeTo, false);
        }
        if (token1LimitOrderFee > token1Rebate) {
            amount1 = token1LimitOrderFee - token1Rebate;
            token1LimitOrderFee = token1Rebate;
            _transfer(token1, amount1, dfynFeeTo, false);
        }
    }

    /// @dev Updates `dfynFee` for Dfyn protocol Fee.
    function updateProtocolFee() external {
        (dfynFee, limitOrderFee) = IMasterDeployer(masterDeployer).protocolFee();
        if (rebateRate >= limitOrderFee) revert ExcessRebate();
    }

    function updateSwapFee(uint24 _swapFee) external onlyOwner {
        if (_swapFee >= MAX_FEE || _swapFee <= MIN_FEE) revert InvalidFee();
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
        (feeGrowthInside0, feeGrowthInside1) = FeeHandler.rangeFeeGrowth(
            ticks,
            lowerTick,
            upperTick,
            price,
            feeGrowthGlobal0,
            feeGrowthGlobal1
        );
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
        (uint256 rangeFeeGrowth0, uint256 rangeFeeGrowth1) = rangeFeeGrowth(lower, upper);
        (amount0Fees, amount1Fees) = SwapExcecuter.updatePosition(
            positions,
            _owner,
            lower,
            upper,
            amount,
            rangeFeeGrowth0,
            rangeFeeGrowth1,
            MAX_TICK_LIQUIDITY
        );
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

    modifier initializer() {
        require(!initialized, "AI");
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
