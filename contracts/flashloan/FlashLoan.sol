// SPDX-License-Identifier: GPL-3.0-or-later

pragma solidity >=0.8.0;
import "@boringcrypto/boring-solidity/contracts/libraries/BoringERC20.sol";
import ".././interfaces/IFlashLoan.sol";
import ".././interfaces/IVaultMinimal.sol";
import "./IPoolTrader.sol";

// A sample flashloan contract template for dfyn v2

contract FlashLoan is IFlashBorrower {
    using BoringERC20 for IERC20;
    address public vault;
    address public owner;
    event Loan(address borrower, address token, uint256 amount, uint256 fee);

    constructor(address _vault) {
        vault = _vault;
        // owner = msg.sender;
    }

    function onFlashLoan(
        address sender,
        IERC20 token,
        uint256 amount,
        uint256 fee,
        bytes calldata data
    ) external {
        (address treasury, uint256 profit, uint256 amount2, address token2) = abi.decode(data, (address, uint256, uint256, address));

        // require(IERC20(token).balanceOf(address(this)) >= amount,"Go Fuck");

        // require(sender==owner,"Go Fuck");

        //Transfer Dfyn to trader
        IERC20(token).safeTransfer(treasury, amount);

        //Receive Usdc from trader
        IPoolTrader(treasury).Swap(amount2, token2, address(this), amount);

        //Transfer usdc to trader
        IERC20(token2).safeTransfer(treasury, amount2);

        //Receive Dfyn from trader
        IPoolTrader(treasury).Swap(amount + profit, address(token), address(this), amount2);

        uint256 amountToReturn = amount + fee;

        token.safeTransfer(vault, amountToReturn);

        emit Loan(sender, address(token), amount, fee);
    }

    function withdrawProfit(address _receiver, IERC20 token) external {
        token.safeTransfer(_receiver, token.balanceOf(address(this)));
    }
}
