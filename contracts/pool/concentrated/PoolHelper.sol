// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.5.0;

contract PoolHelper {
    bytes32 internal constant POOL_INIT_CODE_HASH = 0x5c07a632afeee1d86743182004065d55b1f77445849eaf70f62953bb4938d401;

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
