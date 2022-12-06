// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.5.0;

library PoolHelper {
    bytes32 internal constant POOL_INIT_CODE_HASH = 0xf4efd998470a6b1d8183e0c788f0387594c9348caee353d9d085d015a535a368;

    function computeAddress(
        address factory,
        address token0,
        address token1
    ) public pure returns (address pool) {
        require(token0 < token1);
        pool = address(
            uint160(uint256(keccak256(abi.encodePacked(hex"ff", factory, keccak256(abi.encode(token0, token1)), POOL_INIT_CODE_HASH))))
        );
    }
}
