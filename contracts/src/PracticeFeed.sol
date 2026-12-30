// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {IFeed} from "./IFeed.sol";

/// @title PracticeFeed
/// @notice For rehearsals only: its owner plays back past prices, to show on the real test
/// network what the contract does when ZEC climbs. No live balance ever uses it.
contract PracticeFeed is IFeed {
    address public immutable owner = msg.sender;
    uint256 private _price;
    uint256 private _at;

    event Posted(uint256 price, uint256 at);

    function play(uint256 price) external {
        require(msg.sender == owner, "owner only");
        _price = price;
        _at = block.timestamp;
        emit Posted(price, block.timestamp);
    }

    function update(bytes calldata) external {}

    function latest() external view returns (uint256, uint256) {
        return (_price, _at);
    }
}
