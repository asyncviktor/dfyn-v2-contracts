// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;

interface IPoolTrader {
    function Swap(
        uint256 amount,
        address token,
        address manager,
        uint256 amount1
    ) external;
}
