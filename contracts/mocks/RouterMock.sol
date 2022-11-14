// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;

import "../interfaces/IPoolFactory.sol";
import "../abstract/PoolDeployer.sol";
import "../DfynRouter.sol";

contract RouterMock is DfynRouter {
    constructor(
        IVaultMinimal vault,
        IMasterDeployer masterDeployer,
        address wETH
    ) DfynRouter(vault, masterDeployer, wETH) {
        //
    }
}
