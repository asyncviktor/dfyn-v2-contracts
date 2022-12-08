// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;

import "@openzeppelin/contracts/access/Ownable.sol";
import "../../abstract/PoolDeployer.sol";
import "../../interfaces/IConcentratedLiquidityPool.sol";
import "./ConcentratedPoolDeployer.sol";

/// @notice Contract for deploying Dfyn exchange Concentrated Liquidity Pool with configurations.
contract ConcentratedLiquidityPoolFactory is Ownable, PoolDeployer {
    address public deployer;
    address public limitOrderManager;
    uint24 internal constant MIN_SWAP_FEE = 1000;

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

        (address tokenA, address tokenB, uint160 price, uint24 tickSpacing) = abi.decode(_deployData, (address, address, uint160, uint24));

        // Revert instead of switching tokens and inverting price.
        if (tokenA > tokenB) revert WrongTokenOrder();

        // Strips any extra data.
        // Don't include price in _deployData to enable predictable address calculation.
        _deployData = abi.encode(tokenA, tokenB, tickSpacing);
        bytes32 salt = keccak256(abi.encode(tokenA, tokenB));
        tokens = new address[](2);
        tokens[0] = tokenA;
        tokens[1] = tokenB;
        (pool) = ConcentratedPoolDeployer(deployer).deployConcentratedPool(salt);
        _registerPool(pool, tokens, keccak256(_deployData));
        IConcentratedLiquidityPool(pool).initialize(_deployData, masterDeployer, limitOrderManager);
        IConcentratedLiquidityPool(pool).setPrice(price);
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
