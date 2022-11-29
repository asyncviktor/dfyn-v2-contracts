// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;

import "../interfaces/IPeripheryImmutableStateV1.sol";

/// @title Immutable state
/// @notice Immutable state used by periphery contracts
abstract contract PeripheryImmutableStateV1 is IPeripheryImmutableStateV1 {
    /// @inheritdoc IPeripheryImmutableStateV1
    address public immutable override dfynV2Factory;
    /// @inheritdoc IPeripheryImmutableStateV1
    address public immutable override WETH9;

    constructor(address _dfynV2Factory, address _WETH9) {
        dfynV2Factory = _dfynV2Factory;
        WETH9 = _WETH9;
    }
}
