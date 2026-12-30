// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {TestDollar} from "./TestDollar.sol";
import {Staddle} from "./Staddle.sol";

/// @title Desk
/// @notice STAND-IN for the swap between shielded ZEC and dollars. NEAR Intents does
/// this on the real chains and has no test network, so one named operator watches
/// Zcash testnet, pays out test dollars, and sends shielded ZEC back. Holders have to
/// trust it to do that. It can never reach dollars that are already in Staddle.
contract Desk {
    TestDollar public immutable dollar;
    Staddle public immutable staddle;
    address public immutable operator;

    /// One shielded payment can be used once. The key is keccak256(Zcash txid, a secret
    /// only the payer and the desk know), so the chain never shows which Zcash payment
    /// belongs to which address, and the payer can still prove it.
    mapping(bytes32 => bool) public used;
    /// For each release (keccak256 of its transaction hash and log index), the same
    /// kind of receipt for the shielded ZEC that was sent back.
    mapping(bytes32 => bytes32) public returned;

    event PaidIn(address indexed owner, bytes32 indexed receipt, uint256 dollars);
    event PaidOut(address indexed owner, bytes32 indexed releaseId, bytes32 receipt, uint256 dollars);
    /// An order that couldn't be carried out: its ZEC went straight back.
    event Refused(bytes32 indexed receipt);

    error OnlyOperator();
    error AlreadyUsed();

    constructor(TestDollar dollar_, Staddle staddle_, address operator_) {
        dollar = dollar_;
        staddle = staddle_;
        operator = operator_;
        dollar_.approve(address(staddle_), type(uint256).max);
    }

    modifier onlyOperator() {
        if (msg.sender != operator) revert OnlyOperator();
        _;
    }

    function _spend(bytes32 receipt) private {
        if (used[receipt]) revert AlreadyUsed();
        used[receipt] = true;
    }

    /// @notice Shielded ZEC arrived with a signed order in its memo: start holding.
    function payHold(
        bytes32 receipt,
        address owner,
        uint256 zec,
        uint256 dollars,
        uint256 deadline,
        bytes calldata sig,
        bytes calldata priceUpdate
    ) external onlyOperator {
        _spend(receipt);
        dollar.mint(address(this), dollars);
        staddle.hold(owner, zec, dollars, deadline, sig, priceUpdate);
        emit PaidIn(owner, receipt, dollars);
    }

    /// @notice Shielded ZEC arrived to refill a keep.
    function payRefill(bytes32 receipt, address owner, uint256 dollars, bytes calldata priceUpdate)
        external
        onlyOperator
    {
        _spend(receipt);
        dollar.mint(address(this), dollars);
        staddle.refill(owner, dollars, priceUpdate);
        emit PaidIn(owner, receipt, dollars);
    }

    /// @notice Shielded ZEC was sent back for dollars that a release paid to this desk.
    function settle(bytes32 releaseId, address owner, bytes32 receipt, uint256 dollars) external onlyOperator {
        if (returned[releaseId] != 0) revert AlreadyUsed();
        returned[releaseId] = receipt;
        dollar.burn(dollars);
        emit PaidOut(owner, releaseId, receipt, dollars);
    }

    /// @notice Mark a payment whose order was invalid, once its ZEC has gone back.
    function refuse(bytes32 receipt) external onlyOperator {
        _spend(receipt);
        emit Refused(receipt);
    }
}
