// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {Test} from "forge-std/Test.sol";
import {Staddle} from "../src/Staddle.sol";
import {PostedFeed} from "../src/PostedFeed.sol";
import {TestDollar} from "../src/TestDollar.sol";
import {Desk} from "../src/Desk.sol";
import {IFeed} from "../src/IFeed.sol";

/// Price can be set at will, always fresh unless told otherwise.
contract FreeFeed is IFeed {
    uint256 public price;
    uint256 public at;
    bool public frozen;

    function set(uint256 p) external {
        price = p;
        at = block.timestamp;
    }

    function freeze(bool f) external {
        frozen = f;
        at = block.timestamp;
    }

    function update(bytes calldata) external {}

    function latest() external view returns (uint256, uint256) {
        return (price, frozen ? at : block.timestamp);
    }
}

abstract contract Base is Test {
    TestDollar dollar;
    FreeFeed feed;
    Staddle s;
    address treasury = makeAddr("treasury");
    address riser = makeAddr("riser");
    address ann;
    uint256 annKey;

    function setUp() public virtual {
        vm.warp(1_798_000_000);
        (ann, annKey) = makeAddrAndKey("ann");
        dollar = new TestDollar();
        dollar.setDesk(address(this));
        feed = new FreeFeed();
        feed.set(500e18);
        s = new Staddle(dollar, feed, treasury);
        dollar.approve(address(s), type(uint256).max);
        _supply(riser, 10_000e18);
    }

    function _supply(address who, uint256 amount) internal {
        dollar.mint(who, amount);
        vm.startPrank(who);
        dollar.approve(address(s), amount);
        s.supply(amount, "");
        vm.stopPrank();
    }

    function _domain() internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("Staddle"),
                keccak256("1"),
                block.chainid,
                address(s)
            )
        );
    }

    function _sign(uint256 key, bytes32 structHash) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 ss) = vm.sign(key, keccak256(abi.encodePacked("\x19\x01", _domain(), structHash)));
        return abi.encodePacked(r, ss, v);
    }

    function _signHold(uint256 key, uint256 zec) internal view returns (bytes memory) {
        address o = vm.addr(key);
        return _sign(
            key,
            keccak256(
                abi.encode(
                    keccak256("Hold(address owner,uint256 zec,uint256 nonce,uint256 deadline)"),
                    o,
                    zec,
                    s.nonces(o),
                    block.timestamp + 1 hours
                )
            )
        );
    }

    function _hold(uint256 key, uint256 zec, uint256 dollars) internal {
        dollar.mint(address(this), dollars);
        s.hold(vm.addr(key), zec, dollars, block.timestamp + 1 hours, _signHold(key, zec), "");
    }

    function _bet(address o) internal view returns (uint256 bet) {
        (, bet,,,) = s.keeps(o);
    }

    function _now(address o) internal view returns (uint256 dollars) {
        (uint256 p,) = feed.latest();
        (dollars,,) = s.worth(o, p);
    }
}
