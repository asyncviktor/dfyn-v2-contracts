// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;
import "@boringcrypto/boring-solidity/contracts/libraries/BoringERC20.sol";
import ".././interfaces/IFlashLoan.sol";
import "../interfaces/IVaultMinimal.sol";

// A sample flashloan contract template for dfyn v2

contract PoolTrader {
    using BoringERC20 for IERC20;
    address public owner;
    mapping(address => bool) public whitelistedCaller;

    // constructor(){
    //     // owner=msg.sender;
    // }

    function Swap(
        uint256 amount,
        address token,
        address manager,
        uint256 amount1
    ) external {
        IERC20(token).safeTransfer(manager, amount);
    }

    function withdrawProfit(address _receiver, IERC20 token) external {
        token.safeTransfer(_receiver, token.balanceOf(address(this)));
    }
}
