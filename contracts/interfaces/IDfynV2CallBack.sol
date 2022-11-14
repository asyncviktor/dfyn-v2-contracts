// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;

/// @notice Dfyn NFT interface.
interface IDfynV2CallBack {
    function swapCallBack(
        uint256,
        uint160,
        int24
    ) external view returns (address);
}
