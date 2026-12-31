// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {Test} from "forge-std/Test.sol";
import {Base} from "./Base.t.sol";
import {Desk} from "../src/Desk.sol";
import {TestDollar} from "../src/TestDollar.sol";
import {PostedFeed} from "../src/PostedFeed.sol";
import {Staddle} from "../src/Staddle.sol";

contract DeskTest is Base {
    Desk desk;
    address op = makeAddr("operator");

    function setUp() public override {
        super.setUp();
        TestDollar fresh = new TestDollar();
        dollar = fresh;
        s = new Staddle(dollar, feed, treasury);
        desk = new Desk(dollar, s, op);
        dollar.setDesk(address(desk));
        vm.startPrank(riser);
        dollar.tap();
        dollar.approve(address(s), type(uint256).max);
        s.supply(10_000e18, "");
        vm.stopPrank();
    }

    function test_one_payment_is_used_once() public {
        bytes32 receipt = keccak256("payment");
        bytes memory sig = _signHold(annKey, 1e18);
        uint256 d = block.timestamp + 1 hours;
        vm.expectRevert(Desk.OnlyOperator.selector);
        desk.payHold(receipt, ann, 1e18, 500e18, d, sig, "");
        vm.startPrank(op);
        desk.payHold(receipt, ann, 1e18, 500e18, d, sig, "");
        assertEq(_bet(ann), 1e18);
        vm.expectRevert(Desk.AlreadyUsed.selector);
        desk.payHold(receipt, ann, 1e18, 500e18, d, sig, "");
        vm.stopPrank();
        assertApproxEqAbs(_now(ann), 499.5e18, 1e6);
    }

    function test_round_trip_leaves_no_dollars_at_the_desk() public {
        bytes memory sig = _signHold(annKey, 1e18);
        vm.prank(op);
        desk.payHold("a", ann, 1e18, 500e18, block.timestamp + 1 hours, sig, "");
        feed.set(400e18);
        vm.prank(ann);
        uint256 out = s.release(ann, address(desk), 0, "", "");
        assertApproxEqAbs(out, 599.5e18, 1e6);
        vm.startPrank(op);
        desk.settle("release", ann, "b", out);
        assertEq(dollar.balanceOf(address(desk)), 0);
        assertEq(desk.returned("release"), bytes32("b"));
        vm.expectRevert(Desk.AlreadyUsed.selector);
        desk.settle("release", ann, "c", 0);
        vm.stopPrank();
    }

    function test_a_refused_payment_cannot_be_used_later() public {
        bytes memory sig = _signHold(annKey, 1e18);
        vm.startPrank(op);
        desk.refuse("p");
        vm.expectRevert(Desk.AlreadyUsed.selector);
        desk.payHold("p", ann, 1e18, 500e18, block.timestamp + 1 hours, sig, "");
        vm.stopPrank();
    }

    function test_the_desk_can_move_to_a_new_key() public {
        address next = makeAddr("next");
        vm.prank(op);
        vm.expectRevert(Desk.OnlyKeeper.selector);
        desk.setOperator(next);
        desk.setOperator(next);
        vm.prank(op);
        vm.expectRevert(Desk.OnlyOperator.selector);
        desk.refuse("p");
        vm.prank(next);
        desk.refuse("p");
    }

    function test_tap_once_a_day() public {
        vm.startPrank(riser);
        vm.expectRevert(TestDollar.OncePerDay.selector);
        dollar.tap();
        vm.warp(block.timestamp + 1 days);
        dollar.tap();
        assertEq(dollar.balanceOf(riser), 10_000e18);
    }

    function test_only_the_desk_mints() public {
        vm.expectRevert(TestDollar.OnlyDesk.selector);
        dollar.mint(ann, 1);
        vm.expectRevert(TestDollar.OnlyOwner.selector);
        dollar.setDesk(ann);
    }
}

contract PostedFeedTest is Test {
    PostedFeed f;
    uint256 key = 0xFEED;

    function setUp() public {
        vm.warp(1_798_000_000);
        f = new PostedFeed(vm.addr(key), 500e18);
    }

    function _post(uint256 k, uint256 price, uint256 at) internal view returns (bytes memory) {
        bytes32 dom = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("Staddle Posted Feed"),
                keccak256("1"),
                block.chainid,
                address(f)
            )
        );
        bytes32 h = keccak256(abi.encode(keccak256("Price(uint256 price,uint256 at)"), price, at));
        (uint8 v, bytes32 r, bytes32 ss) = vm.sign(k, keccak256(abi.encodePacked("\x19\x01", dom, h)));
        return abi.encode(price, at, abi.encodePacked(r, ss, v));
    }

    function test_the_price_can_move_to_a_new_key() public {
        vm.prank(address(0xBAD));
        vm.expectRevert(PostedFeed.OnlyKeeper.selector);
        f.setSigner(address(0xBAD));
        f.setSigner(vm.addr(0xCAFE));
        bytes memory old = _post(key, 501e18, block.timestamp + 1);
        vm.expectRevert(PostedFeed.WrongSigner.selector);
        f.update(old);
        f.update(_post(0xCAFE, 501e18, block.timestamp + 1));
        assertEq(_p(), 501e18);
    }

    function _p() internal view returns (uint256 p) {
        (p,) = f.latest();
    }

    function test_posts_and_ignores_older() public {
        vm.warp(block.timestamp + 60);
        bytes memory a = _post(key, 510e18, block.timestamp);
        f.update(a);
        assertEq(_p(), 510e18);
        bytes memory b = _post(key, 505e18, block.timestamp - 10);
        f.update(b);
        f.update("");
        assertEq(_p(), 510e18);
    }

    function test_refuses_forged_late_future_and_wild_prices() public {
        uint256 t = block.timestamp + 60;
        vm.warp(t);
        bytes memory x = _post(0xBAD, 510e18, t);
        vm.expectRevert(PostedFeed.WrongSigner.selector);
        f.update(x);
        x = _post(key, 510e18, t + 31);
        vm.expectRevert(PostedFeed.FromTheFuture.selector);
        f.update(x);
        x = _post(key, 556e18, t); // 11.2%, one minute allows 11%
        vm.expectRevert(PostedFeed.JumpTooBig.selector);
        f.update(x);
        x = _post(key, 510e18, t);
        vm.warp(t + 121);
        vm.expectRevert(PostedFeed.TooOld.selector);
        f.update(x);
    }

    function test_longer_silence_allows_a_longer_step() public {
        vm.warp(block.timestamp + 45 minutes);
        f.update(_post(key, 260e18, block.timestamp)); // down 48%
        assertEq(_p(), 260e18);
    }
}
