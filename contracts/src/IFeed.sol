// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

/// @notice Where Staddle reads the dollar price of one ZEC, in 18 decimals.
interface IFeed {
    /// @notice Hand over a newer price. Empty or older input changes nothing.
    function update(bytes calldata data) external;

    /// @return price dollars per ZEC, 18 decimals
    /// @return at when that price was true, in unix seconds
    function latest() external view returns (uint256 price, uint256 at);
}
