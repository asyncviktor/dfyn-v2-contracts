// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;

import "./LimitOrderToken.sol";
import "../../interfaces/IMasterDeployer.sol";
import "../../interfaces/ILimitOrder.sol";
import "../../abstract/Multicall.sol";

import "../../interfaces/IVaultMinimal.sol";
import "../../libraries/Ticks.sol";
import "../../libraries/SafeCast.sol";

contract LimitOrderManager is ILimitOrderStruct, Multicall {
    using SafeCast for uint256;
    LimitOrderToken public limitOrderToken;
    IMasterDeployer public immutable masterDeployer;
    IVaultMinimal public immutable vault;
    address internal cachedMsgSender = address(1);
    address internal cachedPool = address(1);
    address internal owner;
    address internal immutable wETH;
    uint256 public limitOrderId;
    uint24 public limitOrderCharge;
    uint24 public rebateRate;
    mapping(uint256 => LimitOrder) public limitOrders;
    mapping(address => mapping(address => uint128)) public protocolLimitorderCharge;

    event CreateLImitOrder(address indexed pool, int24 indexed tick, uint256 id);
    event ClaimLimitOrder(address indexed pool, uint256 id, uint256 amount);
    event CancelLimitOrder(address indexed pool, uint256 id, uint256 amount);
    error OnlyOwner();
    error WrongRate();

    constructor(address _masterDeployer, address _weth) {
        limitOrderToken = new LimitOrderToken("DfynLOT", "DLOT");
        masterDeployer = IMasterDeployer(_masterDeployer);
        IVaultMinimal _vault = IVaultMinimal(IMasterDeployer(_masterDeployer).vault());
        _vault.registerProtocol();
        vault = _vault;
        wETH = _weth;
        owner = msg.sender;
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
        bool zeroForOne
    ) external payable returns (uint256) {
        require(masterDeployer.pools(address(pool)), "INVALID_POOL");
        require(amountIn != 0, "Amount:Zero");
        cachedPool = address(pool);
        cachedMsgSender = msg.sender;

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

        uint128 chargeAmount = (FullMath.mulDivRoundingUp(amountOut, limitOrderCharge, 1e6)).toUint128();
        uint128 rebateAmount = (FullMath.mulDivRoundingUp(amountOut, rebateRate, 1e6)).toUint128();
        pool.createLimitOrder(tick, lowerOld, upperOld, amountIn, native, zeroForOne, rebateAmount);

        limitOrderId++;

        limitOrderToken.mint(msg.sender, limitOrderId);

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
            chargeAmount: chargeAmount,
            rebateAmount: rebateAmount
        });

        emit CreateLImitOrder(address(pool), tick, limitOrderId);
        return limitOrderId;
    }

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
        if (amount == 0) return;
        uint128 fee = (FullMath.mulDiv(amount, limitOrder.chargeAmount, limitOrder.amountOut)).toUint128();
        uint128 rebate = (FullMath.mulDiv(amount, limitOrder.rebateAmount, limitOrder.amountOut)).toUint128();

        limitOrder.chargeAmount -= fee;
        limitOrder.rebateAmount -= rebate;

        limitOrder.pool.claimLimitOrder(amount, limitOrder.tick, limitOrder.zeroForOne, fee, rebate);

        limitOrders[tokenId].claimedAmount += amount;

        (, , , , , , address _token0, address _token1) = limitOrder.pool.getImmutables();

        if (limitOrder.zeroForOne) {
            limitOrder.claimableGrowth1 = limitTick.token1ClaimableGrowth;
            _transferOut(_token1, recipient, amount + rebate - fee, unwrapVault);
        } else {
            limitOrder.claimableGrowth0 = limitTick.token0ClaimableGrowth;
            _transferOut(_token0, recipient, amount + rebate - fee, unwrapVault);
        }
        if (limitOrders[tokenId].claimedAmount == limitOrders[tokenId].amountOut) {
            limitOrder.status = LimitOrderStatus.closed;
            limitOrderToken.burn(tokenId);
        }
        emit ClaimLimitOrder(address(limitOrder.pool), tokenId, amount);
    }

    /// @notice Function to cancel limitorder
    /// @param tokenId limitorder id
    /// @param unwrapVault to user wallet/vault
    function cancelLimitOrder(uint256 tokenId, bool unwrapVault) public {
        require(msg.sender == limitOrderToken.ownerOf(tokenId), "NOT_ID_OWNER");

        LimitOrder memory limitOrder = limitOrders[tokenId];

        require(limitOrder.status != LimitOrderStatus.closed, "Limit Order:Inactive");

        (, , , , , , address _token0, address _token1) = limitOrder.pool.getImmutables();

        uint256 totalClaimableAmount = limitOrder.amountOut - limitOrder.claimedAmount;
        uint256 refundAmount;
        if (limitOrder.zeroForOne) {
            // refundAmount = (totalClaimableAmount * 10**12) / limitOrder.price;
            refundAmount = FullMath.mulDivRoundingUp(totalClaimableAmount, 2**96, limitOrder.sqrtpriceX96);
            refundAmount = FullMath.mulDivRoundingUp(refundAmount, 2**96, limitOrder.sqrtpriceX96);
            limitOrder.pool.cancelLimitOrder(refundAmount, limitOrder.tick, limitOrder.zeroForOne, limitOrder.rebateAmount);
            _transferOut(_token0, msg.sender, refundAmount, unwrapVault);
        } else {
            // refundAmount = (limitOrder.price * totalClaimableAmount) / (10**12);
            refundAmount = FullMath.mulDivRoundingUp(limitOrder.sqrtpriceX96, totalClaimableAmount, 2**96);
            refundAmount = FullMath.mulDivRoundingUp(limitOrder.sqrtpriceX96, refundAmount, 2**96);
            limitOrder.pool.cancelLimitOrder(refundAmount, limitOrder.tick, limitOrder.zeroForOne, limitOrder.rebateAmount);
            _transferOut(_token1, msg.sender, refundAmount, unwrapVault);
        }
        limitOrderToken.burn(tokenId);
        limitOrders[tokenId].status = LimitOrderStatus.closed;

        emit CancelLimitOrder(address(limitOrder.pool), tokenId, refundAmount);
    }

    function setLimitOrderCharge(uint24 _limitOrderCharge, bool _isRebate) external onlyOwner {
        if (_isRebate) {
            // if (_limitOrderCharge > limitOrderCharge) revert WrongRate();
            rebateRate = _limitOrderCharge;
        } else {
            // if (_limitOrderCharge > rebateRate) revert WrongRate();
            limitOrderCharge = _limitOrderCharge;
        }
    }

    function getClaimableAmount(uint256 tokenId) public view returns (uint256 amountOut) {
        LimitOrder memory limitOrder = limitOrders[tokenId];
        require(limitOrder.status != LimitOrderStatus.closed, "Limit Order: Inactive");
        uint256 claimableAmount = limitOrder.amountOut - limitOrder.claimedAmount;
        uint256 totalClaimableAmount;
        IConcentratedLiquidityPool pool = limitOrder.pool;
        if (limitOrder.zeroForOne) {
            totalClaimableAmount = pool.limitOrderTicks(limitOrder.tick).token1Claimable;
        } else {
            totalClaimableAmount = pool.limitOrderTicks(limitOrder.tick).token0Claimable;
        }
        if (claimableAmount != 0) {
            if (totalClaimableAmount >= claimableAmount) {
                amountOut = claimableAmount;
            } else {
                amountOut = claimableAmount - totalClaimableAmount;
            }
        }
    }

    function collectLimitOrderCharge(
        address pool,
        address _token,
        address recipient,
        bool unwrapVault
    ) external onlyOwner {
        uint128 amount = protocolLimitorderCharge[pool][_token];
        protocolLimitorderCharge[pool][_token] = 0;
        _transferOut(_token, recipient, amount, unwrapVault);
    }

    function getLimitOrderTokenBalance(uint256 _owner) external view returns (address) {
        return limitOrderToken.ownerOf(_owner);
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
