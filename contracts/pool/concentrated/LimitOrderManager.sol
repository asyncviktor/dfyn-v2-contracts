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
    mapping(uint256 => LimitOrder) public limitOrders;
    mapping(address => mapping(address => uint128)) public protocolLimitorderCharge;

    event CreateLImitOrder(address indexed pool, int24 indexed tick, uint256 id);
    event ClaimLimitOrder(address indexed pool, uint256 id, uint256 amount);
    event CancelLimitOrder(address indexed pool, uint256 id, uint256 amount);
    error OnlyOwner();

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
        pool.createLimitOrder(tick, lowerOld, upperOld, amountIn, native, zeroForOne);
        uint128 amountOut;
        if (zeroForOne) {
            require(sqrtpriceX96 > currentPoolPrice, "ISO");
            // amountOut = (amountIn * price) / 10**12;
            // amountOut = FullMath.mulDiv(amountIn, price, 10**12);
            amountOut = (FullMath.mulDiv(amountIn, sqrtpriceX96, 2**96)).toUint128();
            amountOut = (FullMath.mulDiv(amountOut, sqrtpriceX96, 2**96)).toUint128();
        } else {
            require(sqrtpriceX96 < currentPoolPrice, "IBO");
            // amountOut = (amountIn * 10**12) / price;
            amountOut = (FullMath.mulDiv(amountIn, 2**96, sqrtpriceX96)).toUint128();
            amountOut = (FullMath.mulDiv(amountOut, 2**96, sqrtpriceX96)).toUint128();
        }
        // amountOut = amountOut / 10**6;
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
            claimableGrowth1: limitTick.token1ClaimableGrowth
        });

        emit CreateLImitOrder(address(pool), tick, limitOrderId);
        return limitOrderId;
    }

    function limitOrderCallback(
        address token,
        uint256 amount,
        bool native
    ) external {
        require(msg.sender == cachedPool, "UNAUTHORIZED_CALLBACK");

        if (native) {
            _depositFromUserToVault(token, cachedMsgSender, msg.sender, amount);
        } else {
            vault.transfer(token, cachedMsgSender, msg.sender, amount);
        }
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

        uint256 totalClaimableAmount = limitOrder.amountOut - limitOrder.claimedAmount;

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

        limitOrder.pool.claimLimitOrder(amount, limitOrder.tick, limitOrder.zeroForOne);

        limitOrders[tokenId].claimedAmount += amount;

        (, , , , , , address _token0, address _token1) = limitOrder.pool.getImmutables();

        if (limitOrder.zeroForOne) {
            limitOrder.claimableGrowth1 = limitTick.token1ClaimableGrowth;
            if (limitOrderCharge != 0) {
                uint128 limitOrderChargeAmount = (FullMath.mulDivRoundingUp(amount, limitOrderCharge, 1e6)).toUint128();
                amount -= limitOrderChargeAmount;
                protocolLimitorderCharge[address(limitOrder.pool)][_token1] += limitOrderChargeAmount;
            }
            _transferOut(_token1, recipient, amount, unwrapVault);
        } else {
            limitOrder.claimableGrowth0 = limitTick.token0ClaimableGrowth;
            if (limitOrderCharge != 0) {
                uint128 limitOrderChargeAmount = (FullMath.mulDivRoundingUp(amount, limitOrderCharge, 1e6)).toUint128();
                amount -= limitOrderChargeAmount;
                protocolLimitorderCharge[address(limitOrder.pool)][_token0] += limitOrderChargeAmount;
            }
            _transferOut(_token0, recipient, amount, unwrapVault);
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
            limitOrder.pool.cancelLimitOrder(refundAmount, limitOrder.tick, limitOrder.zeroForOne);
            if (limitOrderCharge != 0) {
                uint128 limitOrderChargeAmount = (FullMath.mulDivRoundingUp(refundAmount, limitOrderCharge, 1e6)).toUint128();
                refundAmount -= limitOrderChargeAmount;
                protocolLimitorderCharge[address(limitOrder.pool)][_token1] += limitOrderChargeAmount;
            }
            _transferOut(_token0, msg.sender, refundAmount, unwrapVault);
        } else {
            // refundAmount = (limitOrder.price * totalClaimableAmount) / (10**12);
            refundAmount = FullMath.mulDivRoundingUp(limitOrder.sqrtpriceX96, totalClaimableAmount, 2**96);
            refundAmount = FullMath.mulDivRoundingUp(limitOrder.sqrtpriceX96, refundAmount, 2**96);
            limitOrder.pool.cancelLimitOrder(refundAmount, limitOrder.tick, limitOrder.zeroForOne);

            if (limitOrderCharge != 0) {
                uint128 limitOrderChargeAmount = (FullMath.mulDivRoundingUp(refundAmount, limitOrderCharge, 1e6)).toUint128();
                refundAmount -= limitOrderChargeAmount;
                protocolLimitorderCharge[address(limitOrder.pool)][_token0] += limitOrderChargeAmount;
            }
            _transferOut(_token1, msg.sender, refundAmount, unwrapVault);
        }
        limitOrderToken.burn(tokenId);
        limitOrders[tokenId].status = LimitOrderStatus.closed;

        emit CancelLimitOrder(address(limitOrder.pool), tokenId, refundAmount);
    }

    function setLimitOrderCharge(uint24 _limitOrderCharge) external onlyOwner {
        limitOrderCharge = _limitOrderCharge;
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
