// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity >=0.8.0;
pragma abicoder v2;

/// @title Router token swapping functionality
/// @notice Functions for swapping tokens via Dfyn V2
interface IDfynRouterV2 {
    struct ExactInputSingleParams {
        bool unWrapVault;
        address tokenIn;
        address tokenOut;
        address recipient;
        uint256 deadline;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    /// @notice Swaps `amountIn` of one token for as much as possible of another token
    /// @param params The parameters necessary for the swap, encoded as `ExactInputSingleParams` in calldata
    /// @return amountOut The amount of the received token
    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);

    struct ExactInputParams {
        bool unWrapVault;
        bytes path;
        address recipient;
        uint256 deadline;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    /// @notice Swaps `amountIn` of one token for as much as possible of another along the specified path
    /// @param params The parameters necessary for the multi-hop swap, encoded as `ExactInputParams` in calldata
    /// @return amountOut The amount of the received token
    function exactInput(ExactInputParams calldata params) external payable returns (uint256 amountOut);

    // struct ExactOutputSingleParams {
    //     bool unWrapVault;
    //     address tokenIn;
    //     address tokenOut;
    //     address recipient;
    //     uint256 deadline;
    //     uint256 amountOut;
    //     uint256 amountInMaximum;
    // }

    // /// @notice Swaps as little as possible of one token for `amountOut` of another token
    // /// @param params The parameters necessary for the swap, encoded as `ExactOutputSingleParams` in calldata
    // /// @return amountIn The amount of the input token
    // function exactOutputSingle(ExactOutputSingleParams calldata params) external payable returns (uint256 amountIn);

    // struct ExactOutputParams {
    //     bool unWrapVault;
    //     bytes path;
    //     address recipient;
    //     uint256 deadline;
    //     uint256 amountOut;
    //     uint256 amountInMaximum;
    // }

    // /// @notice Swaps as little as possible of one token for `amountOut` of another along the specified path (reversed)
    // /// @param params The parameters necessary for the multi-hop swap, encoded as `ExactOutputParams` in calldata
    // /// @return amountIn The amount of the input token
    // function exactOutput(ExactOutputParams calldata params) external payable returns (uint256 amountIn);

    function swapCallBack(
        bool isExactInput,
        uint256 amountIn,
        uint256 amountOut,
        bytes calldata data
    ) external;
}
