// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;

import "./LimitOrderToken.sol";
import "../../interfaces/IMasterDeployer.sol";
import "../../interfaces/ILimitOrder.sol";
import "../../abstract/Multicall.sol";

import "../../interfaces/IVaultMinimal.sol";
import "../../libraries/Ticks.sol";
import "../../libraries/SafeCast.sol";

import "hardhat/console.sol";

contract LimitOrderManager is ILimitOrderStruct, Multicall {
    /**
     * Error Codes
     *
     * MFL-Max Fee Limit
     * EXR-Excess Rebate Rate
     *
     */

    using SafeCast for uint256;
    LimitOrderToken public limitOrderToken;
    IMasterDeployer public immutable masterDeployer;
    IVaultMinimal public immutable vault;
    struct ForwarderMeta {
        uint128 forwarderRebateAmount;
        address forwarder;
    }
    address internal cachedMsgSender = address(1);
    address internal cachedPool = address(1);
    address internal owner;
    address internal immutable wETH;
    uint256 public limitOrderId;
    uint24 internal constant MAX_FEE = 100000;
    uint24 internal MIN_PROTOCOL_FEE = 200;

    mapping(uint256 => LimitOrder) public limitOrders;
    mapping(uint256 => ForwarderMeta) public forwarderMeta;
    mapping(address => ForwarderData) public forwarder;
    mapping(address => mapping(address => uint128)) forwarderRebateAmount;

    event CreateLImitOrder(address indexed pool, int24 indexed tick, uint256 id);
    event ClaimLimitOrder(address indexed pool, uint256 id, uint256 amount);
    event LimitOrderChargeUpdated(address indexed pool, bool isRebate, uint24 amount);
    event CancelLimitOrder(address indexed pool, uint256 id, uint256 amount);
    error OnlyOwner();
    error ExcessRebate();

    constructor(address _masterDeployer, address _weth) {
        limitOrderToken = new LimitOrderToken("DfynLOT", "DLOT");
        masterDeployer = IMasterDeployer(_masterDeployer);
        IVaultMinimal _vault = IVaultMinimal(IMasterDeployer(_masterDeployer).vault());
        _vault.registerProtocol();
        vault = _vault;
        wETH = _weth;
        owner = msg.sender;
    }

    struct RebateData {
        uint128 chargeAmount;
        uint128 rebateAmount;
        uint128 forwarderRebate;
    }
    struct LimitOrderData {
        int24 tick;
        int24 lowerOld;
        int24 upperOld;
        bool native;
        uint128 amountIn;
        bool zeroForOne;
        address recepient;
    }

    struct ForwarderData {
        bool isWhitelisted;
        uint24 fee;
    }

    /// @notice Function to create limitorder
    /// @param pool pool address
    /// @param tick limitorder tick
    /// @param lowerOld tick below limitorder tick
    /// @param upperOld tick above limitorder tick
    /// @param native user wallet/vault
    /// @param amountIn amount in
    /// @param zeroForOne direction of limitorder
    /// @return limitOrder Id
    function createLimitOrder(
        IConcentratedLiquidityPool pool,
        int24 tick,
        int24 lowerOld,
        int24 upperOld,
        bool native,
        uint128 amountIn,
        bool zeroForOne,
        address recepient
    ) external payable returns (uint256) {
        require(masterDeployer.pools(address(pool)), "INVALID_POOL");
        require(amountIn != 0, "Amount:Zero");
        cachedPool = address(pool);
        cachedMsgSender = recepient;
        (uint160 currentPoolPrice, ) = pool.getPriceAndNearestTicks();
        uint160 sqrtpriceX96 = TickMath.getSqrtRatioAtTick(tick);
        IConcentratedLiquidityPool.LimitOrderTickData memory limitTick = pool.limitOrderTicks(tick);
        uint128 amountOut;
        if (zeroForOne) {
            require(sqrtpriceX96 > currentPoolPrice, "ISO");
            amountOut = (FullMath.mulDiv(amountIn, sqrtpriceX96, 2**96)).toUint128();
            amountOut = (FullMath.mulDiv(amountOut, sqrtpriceX96, 2**96)).toUint128();
        } else {
            require(sqrtpriceX96 < currentPoolPrice, "IBO");
            amountOut = (FullMath.mulDiv(amountIn, 2**96, sqrtpriceX96)).toUint128();
            amountOut = (FullMath.mulDiv(amountOut, 2**96, sqrtpriceX96)).toUint128();
        }
        limitOrderId++;
        limitOrderToken.mint(recepient, limitOrderId);

        RebateData memory rebateData = getRebateAndCharge(pool, amountOut, msg.sender);
        pool.createLimitOrder(tick, lowerOld, upperOld, amountIn, native, zeroForOne, rebateData.rebateAmount + rebateData.forwarderRebate);

        limitOrders[limitOrderId] = LimitOrder({
            pool: pool,
            id: limitOrderId,
            tick: tick,
            sqrtpriceX96: uint256(sqrtpriceX96),
            zeroForOne: zeroForOne,
            amountIn: amountIn,
            amountOut: amountOut,
            claimedAmount: 0,
            status: LimitOrderStatus.active,
            claimableGrowth0: limitTick.token0ClaimableGrowth,
            claimableGrowth1: limitTick.token1ClaimableGrowth,
            chargeAmount: rebateData.chargeAmount,
            rebateAmount: rebateData.rebateAmount
            // forwarderRebateAmount: rebateData.forwarderRebate
            // forwarder: msg.sender
        });
        forwarderMeta[limitOrderId] = ForwarderMeta({forwarderRebateAmount: rebateData.forwarderRebate, forwarder: address(msg.sender)});

        if (msg.value > amountIn) {
            (bool success, ) = (msg.sender).call{value: msg.value - amountIn}(new bytes(0));
            require(success, "STE");
        }

        emit CreateLImitOrder(address(pool), tick, limitOrderId);
        return limitOrderId;
    }

    function getRebateAndCharge(
        IConcentratedLiquidityPool pool,
        uint128 amountOut,
        address caller
    ) internal returns (RebateData memory rebateData) {
        uint256 limitCharge = pool.limitOrderCharge();
        uint256 rebateRate = pool.rebateRate();
        uint256 limitOrderFee = pool.limitOrderFee();
        rebateData.chargeAmount = (FullMath.mulDivRoundingUp(amountOut, limitCharge, 1e6)).toUint128();
        if (forwarder[caller].isWhitelisted) {
            rebateData.forwarderRebate = (FullMath.mulDivRoundingUp(amountOut, forwarder[caller].fee, 1e6)).toUint128();
            if ((forwarder[caller].fee + rebateRate + MIN_PROTOCOL_FEE) > limitOrderFee) {
                rebateRate = limitOrderFee - forwarder[caller].fee - MIN_PROTOCOL_FEE;
            }
        }
        rebateData.rebateAmount = (FullMath.mulDivRoundingUp(amountOut, rebateRate, 1e6)).toUint128();
    }

    //
    // updatedRebate = limitFee(10) - protocolfee(2) - forwarderFee(5)
    /**
     * @dev Callback function for limit orders. Transfers the specified token amount from the user to the vault.
     * @param token The address of the token to be transferred.
     * @param amount The amount of the token to be transferred.
     * @param native A boolean indicating whether the token is a native token or not.
     */
    function limitOrderCallback(
        address token,
        uint256 amount,
        bool native
    ) external {
        // Only the cached pool address is allowed to call this function
        require(msg.sender == cachedPool, "UNAUTHORIZED_CALLBACK");

        // If the token is a native token, call _depositFromUserToVault function, otherwise call transfer function
        if (native) {
            _depositFromUserToVault(token, cachedMsgSender, msg.sender, amount);
        } else {
            vault.transfer(token, cachedMsgSender, msg.sender, amount);
        }
        // reset the cachedMsgSender and cachedPool variables
        cachedMsgSender = address(1);
        cachedPool = address(1);
    }

    /// @notice To Claim LimitOrder
    /// @param tokenId limit order id
    /// @param unwrapVault to user wallet/vault
    function claimLimitOrder(uint256 tokenId, bool unwrapVault) public {
        // require(msg.sender == limitOrderToken.ownerOf(tokenId), "NOT_ID_OWNER");

        address recipient = limitOrderToken.ownerOf(tokenId);

        LimitOrder memory limitOrder = limitOrders[tokenId];
        ForwarderMeta memory forwarderData = forwarderMeta[tokenId];
        IConcentratedLiquidityPoolStruct.LimitOrderTickData memory limitTick = limitOrder.pool.limitOrderTicks(limitOrder.tick);

        require(limitOrder.status != LimitOrderStatus.closed, "Limit Order: Inactive");

        uint256 totalClaimableAmount = ((limitOrder.amountOut + limitOrder.rebateAmount) - limitOrder.chargeAmount) -
            limitOrder.claimedAmount;
        uint256 amount;
        if (limitOrder.zeroForOne) {
            amount = limitTick.token1ClaimableGrowth > limitOrder.claimableGrowth1
                ? (limitTick.token1Claimable >= totalClaimableAmount ? totalClaimableAmount : limitTick.token1Claimable)
                : 0;
        } else {
            amount = limitTick.token0ClaimableGrowth > limitOrder.claimableGrowth0
                ? (limitTick.token0Claimable >= totalClaimableAmount ? totalClaimableAmount : limitTick.token0Claimable)
                : 0;
        }
        require(amount > 0, "cant claim zero");
        console.log("amoount", amount);
        console.log("totalclaim", totalClaimableAmount);
        console.log("amoountOUT", limitOrder.amountOut);
        uint128 fee = (FullMath.mulDiv(amount, limitOrder.chargeAmount, limitOrder.amountOut)).toUint128();
        uint128 rebate = (FullMath.mulDiv(amount, limitOrder.rebateAmount, limitOrder.amountOut)).toUint128();

        uint128 forwarderRebate = (FullMath.mulDiv(amount, forwarderData.forwarderRebateAmount, limitOrder.amountOut)).toUint128();

        limitOrder.chargeAmount -= fee;
        limitOrder.rebateAmount -= rebate;
        console.log(fee);
        console.log(rebate);
        forwarderData.forwarderRebateAmount -= forwarderRebate;

        limitOrder.pool.claimLimitOrder(amount, limitOrder.tick, limitOrder.zeroForOne, fee, rebate + forwarderRebate);

        limitOrders[tokenId].claimedAmount += amount;

        (, , , , , , address _token0, address _token1) = limitOrder.pool.getImmutables();

        if (limitOrder.zeroForOne) {
            limitOrder.claimableGrowth1 = limitTick.token1ClaimableGrowth;
            _transferOut(_token1, recipient, amount + rebate - fee, unwrapVault);
            if (forwarderRebate > 0) {
                _transferOut(_token1, forwarderData.forwarder, forwarderRebate, true);
            }
        } else {
            limitOrder.claimableGrowth0 = limitTick.token0ClaimableGrowth;
            _transferOut(_token0, recipient, amount + rebate - fee, unwrapVault);
            if (forwarderRebate > 0) {
                _transferOut(_token0, forwarderData.forwarder, forwarderRebate, true);
            }
        }
        if (limitOrders[tokenId].claimedAmount == limitOrders[tokenId].amountOut) {
            limitOrderToken.burn(tokenId);
            delete limitOrder;
            delete forwarderData;
        }
        emit ClaimLimitOrder(address(limitOrder.pool), tokenId, amount);
    }

    /// @notice Function to cancel limitorder
    /// @param tokenId limitorder id
    /// @param unwrapVault to user wallet/vault
    function cancelLimitOrder(uint256 tokenId, bool unwrapVault) public {
        require(msg.sender == limitOrderToken.ownerOf(tokenId), "NOT_ID_OWNER");

        LimitOrder memory limitOrder = limitOrders[tokenId];
        ForwarderMeta memory forwarderData = forwarderMeta[tokenId];

        require(limitOrder.status != LimitOrderStatus.closed, "Limit Order:Inactive");

        (, , , , , , address _token0, address _token1) = limitOrder.pool.getImmutables();

        uint256 totalClaimableAmount = limitOrder.amountOut - limitOrder.claimedAmount;
        uint256 refundAmount;
        if (limitOrder.zeroForOne) {
            // refundAmount = (totalClaimableAmount * 10**12) / limitOrder.price;
            refundAmount = FullMath.mulDivRoundingUp(totalClaimableAmount, 2**96, limitOrder.sqrtpriceX96);
            refundAmount = FullMath.mulDivRoundingUp(refundAmount, 2**96, limitOrder.sqrtpriceX96);
            limitOrder.pool.cancelLimitOrder(
                refundAmount,
                limitOrder.tick,
                limitOrder.zeroForOne,
                limitOrder.rebateAmount + forwarderData.forwarderRebateAmount
            );
            _transferOut(_token0, msg.sender, refundAmount, unwrapVault);
        } else {
            // refundAmount = (limitOrder.price * totalClaimableAmount) / (10**12);
            refundAmount = FullMath.mulDivRoundingUp(limitOrder.sqrtpriceX96, totalClaimableAmount, 2**96);
            refundAmount = FullMath.mulDivRoundingUp(limitOrder.sqrtpriceX96, refundAmount, 2**96);
            limitOrder.pool.cancelLimitOrder(
                refundAmount,
                limitOrder.tick,
                limitOrder.zeroForOne,
                limitOrder.rebateAmount + forwarderData.forwarderRebateAmount
            );
            _transferOut(_token1, msg.sender, refundAmount, unwrapVault);
        }
        limitOrderToken.burn(tokenId);
        delete limitOrders[tokenId];
        delete forwarderMeta[tokenId];

        emit CancelLimitOrder(address(limitOrder.pool), tokenId, refundAmount);
    }

    function setLimitOrderCharge(
        uint24 _rate,
        address _pool,
        bool _isRebate
    ) external onlyOwner {
        require(_rate < MAX_FEE, "MFL");
        IConcentratedLiquidityPool pool = IConcentratedLiquidityPool(_pool);
        //  if (_rate > limitOrderFee) revert ExcessRebate();
        if (_isRebate) {
            require(_rate < pool.limitOrderFee(), "EXR");
        }
        pool.setLimitOrderCharge(_isRebate, _rate);
        emit LimitOrderChargeUpdated(_pool, _isRebate, _rate);
    }

    function authorizeForwarder(
        address _forwarder,
        uint24 _fee,
        bool _authorize
    ) external onlyOwner {
        forwarder[_forwarder] = ForwarderData({isWhitelisted: _authorize, fee: _fee});
    }

    function _depositFromUserToVault(
        address token,
        address sender,
        address recipient,
        uint256 amount
    ) internal {
        if (token == wETH && address(this).balance > 0) {
            // 'amount' is in Vault share units.
            uint256 ethAmount = vault.toAmount(token, amount, true);
            if (address(this).balance >= ethAmount) {
                vault.deposit{value: ethAmount}(address(0), sender, recipient, 0, amount);
                return;
            }
        }
        vault.deposit(token, sender, recipient, 0, amount);
    }

    function _transferOut(
        address token,
        address to,
        uint256 shares,
        bool unwrapVault
    ) internal {
        if (unwrapVault) {
            vault.withdraw(token, address(this), to, 0, shares);
        } else {
            vault.transfer(token, address(this), to, shares);
        }
    }

    modifier onlyOwner() {
        _onlyOwner();
        _;
    }

    function _onlyOwner() internal view {
        if (msg.sender != owner) revert OnlyOwner();
    }
}
