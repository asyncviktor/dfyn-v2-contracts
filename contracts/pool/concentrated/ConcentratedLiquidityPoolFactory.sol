// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;

import "@openzeppelin/contracts/access/Ownable.sol";
import "../../abstract/PoolDeployer.sol";
import "../../interfaces/IConcentratedLiquidityPool.sol";
import "./ConcentratedPoolDeployer.sol";

/// @notice Contract for deploying Dfyn exchange Concentrated Liquidity Pool with configurations.
contract ConcentratedLiquidityPoolFactory is Ownable, PoolDeployer {
    /**
     * ZTA-Zero Token Address
     */
    address public deployer;
    address public limitOrderManager;
    uint24 internal constant MIN_SWAP_FEE = 1500;
    uint24 internal constant TICK_SPACING = 10;

    constructor(
        address _masterDeployer,
        address _limitOrderManager,
        address _deployer
    ) PoolDeployer(_masterDeployer) {
        limitOrderManager = _limitOrderManager;
        deployer = _deployer;
    }

    error WrongTokenOrder();

    function deployPool(bytes memory _deployData) external returns (address pool) {
        address[] memory tokens;

        (address tokenA, address tokenB, uint160 price) = abi.decode(_deployData, (address, address, uint160));
        require(tokenA != address(0) && tokenB != address(0), "ZTA");
        // Revert instead of switching tokens and inverting price.
        if (tokenA > tokenB) revert WrongTokenOrder();

        // Strips any extra data.
        // Don't include price in _deployData to enable predictable address calculation.
        _deployData = abi.encode(tokenA, tokenB, TICK_SPACING);
        bytes32 salt = keccak256(abi.encode(tokenA, tokenB));
        tokens = new address[](2);
        tokens[0] = tokenA;
        tokens[1] = tokenB;
        (pool) = ConcentratedPoolDeployer(deployer).deployConcentratedPool(salt);
        _registerPool(pool, tokens, salt);
        IConcentratedLiquidityPool(pool).initialize(_deployData, masterDeployer, limitOrderManager, price);
        IConcentratedLiquidityPool(pool).updateSwapFee(MIN_SWAP_FEE);
        IConcentratedLiquidityPool(pool).updateProtocolFee();
    }

    function setDeployer(address _deployer) external onlyOwner {
        deployer = _deployer;
    }

    function updateSwapFee(address pool, uint24 swapFee) external onlyOwner {
        IConcentratedLiquidityPool(pool).updateSwapFee(swapFee);
    }
}
