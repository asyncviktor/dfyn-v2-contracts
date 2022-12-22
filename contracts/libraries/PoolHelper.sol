// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.5.0;

library PoolHelper {
    bytes32 internal constant POOL_INIT_CODE_HASH = 0x5f9cf7218501af20e8a9e7cf6814f82940090793c07ca0f9bbf36f595ffcdfe1;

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
