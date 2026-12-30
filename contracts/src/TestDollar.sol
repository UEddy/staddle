// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title TestDollar
/// @notice STAND-IN for USDT, worth nothing. 18 decimals, like USDT on BNB Chain.
contract TestDollar is ERC20 {
    uint256 public constant TAP = 10_000e18;

    address public immutable owner;
    address public desk;
    mapping(address => uint256) public lastTap;

    error OnlyOwner();
    error OnlyDesk();
    error OncePerDay();

    constructor() ERC20("Staddle Test Dollar", "tUSD") {
        owner = msg.sender;
    }

    /// @notice Set once, right after deployment.
    function setDesk(address desk_) external {
        if (msg.sender != owner || desk != address(0)) revert OnlyOwner();
        desk = desk_;
    }

    /// @notice Free test dollars, once a day for each address.
    function tap() external {
        uint256 last = lastTap[msg.sender];
        if (last != 0 && block.timestamp < last + 1 days) revert OncePerDay();
        lastTap[msg.sender] = block.timestamp;
        _mint(msg.sender, TAP);
    }

    function mint(address to, uint256 amount) external {
        if (msg.sender != desk) revert OnlyDesk();
        _mint(to, amount);
    }

    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }
}
