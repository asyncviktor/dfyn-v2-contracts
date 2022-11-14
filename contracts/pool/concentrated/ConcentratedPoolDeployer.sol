// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;
import "./ConcentratedLiquidityPool.sol";

contract ConcentratedPoolDeployer {
    address public factory;

    function deployConcentratedPool(bytes32 salt) external returns (address pool) {
        factory = msg.sender;
        pool = address(new ConcentratedLiquidityPool{salt: salt}());
    }

    function poolInitCode() external pure returns (bytes32) {
        return keccak256(type(ConcentratedLiquidityPool).creationCode);
    }
}
