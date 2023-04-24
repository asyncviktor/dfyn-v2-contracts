// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;

import "@openzeppelin/contracts/access/Ownable.sol";

import "../interfaces/IPoolFactory.sol";

/// @dev Custom Errors
error InvalidDfynFee();
error InvalidLimitOrderFee();
error ZeroAddress();
error NotWhitelisted();

contract MasterDeployer is Ownable {
    event DeployPool(address indexed factory, address indexed pool, bytes deployData);
    event AddToWhitelist(address indexed factory);
    event RemoveFromWhitelist(address indexed factory);
    event DfynFeeUpdated(uint256 indexed dfynFee);
    event LimitOrderFeeUpdated(uint256 indexed limitOrderFee);

    uint256 public dfynFee;
    uint256 public limitOrderFee;
    address public dfynFeeTo;
    uint256 public rebateRate;
    uint256 public limitOrderCharge;
    address public immutable vault;

    uint256 internal constant MAX_DFYN_FEE = 10000; // @dev 1%.
    uint256 internal constant MAX_LIMIT_FEE = 10000; // @dev 1%.

    mapping(address => bool) public pools;
    mapping(address => bool) public whitelistedFactories;

    constructor(
        uint256 _dfynFee,
        address _dfynFeeTo,
        address _vault,
        uint256 _limitOrderFee
    ) {
        if (_dfynFee >= MAX_DFYN_FEE) revert InvalidDfynFee();
        if (_limitOrderFee >= MAX_LIMIT_FEE) revert InvalidLimitOrderFee();
        if (_dfynFeeTo == address(0)) revert ZeroAddress();
        if (_vault == address(0)) revert ZeroAddress();

        dfynFee = _dfynFee;
        dfynFeeTo = _dfynFeeTo;
        vault = _vault;
        limitOrderFee = _limitOrderFee;
    }

    function deployPool(address _factory, bytes calldata _deployData) external returns (address pool) {
        if (!whitelistedFactories[_factory]) revert NotWhitelisted();
        pool = IPoolFactory(_factory).deployPool(_deployData);
        pools[pool] = true;
        emit DeployPool(_factory, pool, _deployData);
    }

    function addToWhitelist(address _factory) external onlyOwner {
        whitelistedFactories[_factory] = true;
        emit AddToWhitelist(_factory);
    }

    function removeFromWhitelist(address _factory) external onlyOwner {
        whitelistedFactories[_factory] = false;
        emit RemoveFromWhitelist(_factory);
    }

    function setDfynFee(uint256 _fee, bool _isLimit) external onlyOwner {
        if (!_isLimit) {
            if (_fee >= MAX_DFYN_FEE) revert InvalidDfynFee();
            dfynFee = _fee;
            emit DfynFeeUpdated(_fee);
        } else {
            if (_fee >= MAX_LIMIT_FEE) revert InvalidDfynFee();
            limitOrderFee = _fee;
            emit LimitOrderFeeUpdated(_fee);
        }
    }

    function setDfynFeeTo(address _dfynFeeTo) external onlyOwner {
        dfynFeeTo = _dfynFeeTo;
    }

    function setLimitOrderRebate(uint256 _rate) external onlyOwner {
        rebateRate = _rate;
    }

    function setLimitOrderCharge(uint256 _rate) external onlyOwner {
        limitOrderCharge = _rate;
    }

    function protocolFee()
        external
        view
        returns (
            uint256,
            uint256,
            address,
            uint256,
            uint256
        )
    {
        return (dfynFee, limitOrderFee, dfynFeeTo, rebateRate, limitOrderCharge);
    }
}
