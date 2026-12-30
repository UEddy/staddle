// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {Base} from "./Base.t.sol";
import {Staddle} from "../src/Staddle.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

contract StaddleTest is Base {
    // $1,000 in all: 1 ZEC at $500 stays shielded, $500 comes here.
    function _start() internal {
        _hold(annKey, 1e18, 500e18);
    }

    function _total(uint256 zec) internal view returns (uint256) {
        (uint256 p,) = feed.latest();
        return _now(ann) + zec * p / 1e18;
    }

    function test_steady_when_zec_halves() public {
        _start();
        feed.set(250e18);
        assertApproxEqAbs(_total(1e18), 1000e18, 0.51e18);
    }

    function test_steady_when_zec_rises_half() public {
        _start();
        feed.set(750e18);
        assertApproxEqAbs(_total(1e18), 1000e18, 0.51e18);
    }

    function testFuzz_steady_until_low(uint256 p) public {
        _start();
        p = bound(p, 1e16, 740e18);
        feed.set(p);
        assertApproxEqAbs(_total(1e18), 1000e18, 0.51e18);
        assertFalse(s.isLow(ann, p));
    }

    function test_full_payout_if_zec_goes_to_nothing() public {
        _start();
        feed.set(1);
        vm.prank(ann);
        uint256 got = s.release(ann, ann, 0, "", "");
        assertApproxEqAbs(got, 999.5e18, 1e6);
        assertEq(dollar.balanceOf(ann), got);
    }

    function test_open_fee_goes_to_treasury_once() public {
        _start();
        assertEq(dollar.balanceOf(treasury), 0.5e18);
        dollar.mint(address(this), 100e18);
        s.refill(ann, 100e18, "");
        assertEq(dollar.balanceOf(treasury), 0.5e18);
    }

    function test_rate_is_paid_to_the_pool() public {
        _start(); // 5% of the pool in use, so 0.5% a year on the bet
        assertApproxEqAbs(s.rate(), 0.005e18, 1e12);
        uint256 before = s.poolValue(500e18);
        vm.warp(block.timestamp + 365 days);
        assertApproxEqAbs(_now(ann), 499.5e18 - 2.5e18, 1e12);
        assertApproxEqAbs(s.poolValue(500e18) - before, 2.5e18, 1e12);
    }

    function test_trim_only_when_low_then_anyone_for_a_tip() public {
        _start();
        feed.set(700e18);
        vm.expectRevert(Staddle.NotLow.selector);
        s.trim(ann, "");

        feed.set(745e18); // $254.5 behind a $745 bet: 34%
        address bot = makeAddr("bot");
        vm.prank(bot);
        uint256 tip = s.trim(ann, "");
        assertGt(tip, 0);
        assertEq(dollar.balanceOf(bot), tip);
        uint256 bet = _bet(ann);
        assertLt(bet, 1e18);
        assertApproxEqRel(_now(ann), bet * 745 / 2, 0.01e18);
        vm.expectRevert(Staddle.NotLow.selector);
        s.trim(ann, "");
    }

    function test_refill_brings_full_cover_back() public {
        _start();
        feed.set(745e18);
        s.trim(ann, "");
        dollar.mint(address(this), 400e18);
        s.refill(ann, 400e18, "");
        assertEq(_bet(ann), 1e18);
    }

    function test_no_room_gives_part_cover_and_keeps_the_money() public {
        _hold(annKey, 30e18, 15_000e18); // wants a $15,000 bet, the pool has $10,000
        assertEq(_bet(ann), 20e18);
        assertApproxEqAbs(_now(ann), 15_000e18 - 10e18, 1e6);
        assertEq(s.room(), 0);
    }

    function test_too_few_dollars_gives_part_cover() public {
        _hold(annKey, 1e18, 100e18);
        assertApproxEqRel(_bet(ann), 0.4e18, 0.01e18);
    }

    function test_pool_cannot_leave_while_covering() public {
        _hold(annKey, 10e18, 5000e18);
        uint256 all = s.balanceOf(riser);
        vm.prank(riser);
        vm.expectRevert(Staddle.PoolInUse.selector);
        s.withdraw(all, "");
        vm.prank(riser);
        assertApproxEqRel(s.withdraw(all * 49 / 100, ""), 4900e18, 1e12);
    }

    function test_pool_gains_what_the_bet_loses() public {
        _hold(annKey, 10e18, 5000e18);
        feed.set(600e18);
        assertApproxEqAbs(s.poolValue(600e18), 11_000e18, 1e6);
        feed.set(400e18);
        assertApproxEqAbs(s.poolValue(400e18), 9000e18, 1e6);
    }

    function test_second_supplier_buys_at_the_going_rate() public {
        _hold(annKey, 10e18, 5000e18);
        feed.set(600e18);
        address late = makeAddr("late");
        _supply(late, 1000e18);
        uint256 shares = s.balanceOf(late);
        vm.prank(late);
        assertApproxEqAbs(s.withdraw(shares, ""), 1000e18, 1e13);
    }

    function test_signature_guards() public {
        bytes memory sig = _signHold(annKey, 1e18);
        uint256 d = block.timestamp + 1 hours;
        dollar.mint(address(this), 2000e18);
        vm.expectRevert(Staddle.BadSignature.selector);
        s.hold(ann, 2e18, 500e18, d, sig, "");
        s.hold(ann, 1e18, 500e18, d, sig, "");
        vm.expectRevert(Staddle.BadSignature.selector); // used once
        s.hold(ann, 1e18, 500e18, d, sig, "");
        vm.warp(d + 1);
        vm.expectRevert(Staddle.Expired.selector);
        s.hold(ann, 1e18, 500e18, d, sig, "");
    }

    function test_only_owner_or_signature_releases() public {
        _start();
        vm.expectRevert(Staddle.BadSignature.selector);
        s.release(ann, address(this), block.timestamp + 1, "", "");
        uint256 d = block.timestamp + 1 hours;
        address to = makeAddr("elsewhere");
        bytes memory sig = _sign(
            annKey,
            keccak256(
                abi.encode(
                    keccak256("Release(address owner,address to,uint256 nonce,uint256 deadline)"), ann, to, s.nonces(ann), d
                )
            )
        );
        vm.expectRevert(Staddle.BadSignature.selector); // the destination can't be swapped
        s.release(ann, address(this), d, sig, "");
        s.release(ann, to, d, sig, "");
        assertApproxEqAbs(dollar.balanceOf(to), 499.5e18, 1e6);
        assertEq(_bet(ann), 0);
        assertEq(s.totalEntry(), 0);
    }

    function test_stale_price_blocks_but_a_dead_feed_lets_holders_out() public {
        _start();
        feed.freeze(true);
        vm.warp(block.timestamp + 1 hours);
        vm.prank(ann);
        vm.expectRevert(Staddle.StalePrice.selector);
        s.release(ann, ann, 0, "", "");
        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(Staddle.StalePrice.selector);
        s.trim(ann, "");
        vm.prank(ann);
        assertGt(s.release(ann, ann, 0, "", ""), 499e18);
    }

    function test_gap_past_everything_closes_the_bet_and_spares_the_pool() public {
        _start();
        _hold(0xB0B, 2e18, 1000e18);
        feed.set(1500e18); // trebles in one step: both have less than nothing
        s.trim(ann, "");
        assertEq(_bet(ann), 0);
        assertEq(_now(ann), 0);
        s.trim(vm.addr(0xB0B), "");
        assertEq(s.totalEntry(), 0);
        assertEq(s.poolCash(), dollar.balanceOf(address(s)));
    }

    /// Many small settlements must not cost or gain anything against one big one.
    function testFuzz_path_does_not_matter(uint256[8] memory ps) public {
        _start();
        for (uint256 i; i < 8; i++) {
            feed.set(bound(ps[i], 200e18, 740e18));
            s.refill(ann, 0, "");
        }
        assertApproxEqAbs(_total(1e18), 1000e18, 0.52e18);
        assertEq(_bet(ann), 1e18);
    }
}
