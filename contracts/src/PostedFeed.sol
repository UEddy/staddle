// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {IFeed} from "./IFeed.sol";

/// @title PostedFeed
/// @notice STAND-IN. No ZEC price feed exists on BNB Smart Chain testnet, so one
/// named key signs the public market price and anyone may deliver the signature.
/// On a real chain this contract is replaced by an independent feed.
contract PostedFeed is IFeed, EIP712 {
    bytes32 private constant PRICE_TYPE = keccak256("Price(uint256 price,uint256 at)");

    /// One update may move the price by 10%, plus 1% for every minute since the last one.
    uint256 public constant STEP_BPS = 1000;
    uint256 public constant STEP_BPS_PER_MINUTE = 100;
    uint256 public constant MAX_AGE = 2 minutes;

    address public immutable keeper;
    address public signer;
    uint256 private _price;
    uint256 private _at;

    event Posted(uint256 price, uint256 at);
    event SignerChanged(address signer);

    error OnlyKeeper();
    error WrongSigner();
    error TooOld();
    error FromTheFuture();
    error JumpTooBig();
    error NoPrice();

    constructor(address signer_, uint256 firstPrice) EIP712("Staddle Posted Feed", "1") {
        if (firstPrice == 0) revert NoPrice();
        keeper = msg.sender;
        signer = signer_;
        _price = firstPrice;
        _at = block.timestamp;
        emit Posted(firstPrice, block.timestamp);
    }

    /// @notice Hand the price to another key, for when the test desk moves house.
    function setSigner(address next) external {
        if (msg.sender != keeper) revert OnlyKeeper();
        signer = next;
        emit SignerChanged(next);
    }

    function latest() external view returns (uint256, uint256) {
        return (_price, _at);
    }

    function update(bytes calldata data) external {
        if (data.length == 0) return;
        (uint256 price, uint256 at, bytes memory sig) = abi.decode(data, (uint256, uint256, bytes));
        if (at <= _at) return;
        if (price == 0) revert NoPrice();
        if (at > block.timestamp + 30) revert FromTheFuture();
        if (at + MAX_AGE < block.timestamp) revert TooOld();
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(PRICE_TYPE, price, at)));
        if (ECDSA.recover(digest, sig) != signer) revert WrongSigner();

        uint256 allowed = STEP_BPS + ((at - _at) / 1 minutes) * STEP_BPS_PER_MINUTE;
        uint256 move = price > _price ? price - _price : _price - price;
        if (move * 10_000 > _price * allowed) revert JumpTooBig();

        _price = price;
        _at = at;
        emit Posted(price, at);
    }
}
