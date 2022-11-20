// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.5.0;

library PoolHelper {
    bytes32 internal constant POOL_INIT_CODE_HASH = 0x86c3d688baddd7f1cd828f0e4139eba71c2a8fdd208b256592e34465673f527f;

    // bytes32 internal constant POOL_INIT_CODE_HASH = 0x346a69e912ad4c98c5960d91b576ac68e01cf72d9fba65fa485ccc09a6e0d2d4;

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
