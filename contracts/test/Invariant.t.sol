// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {Base} from "./Base.t.sol";
import {Staddle} from "../src/Staddle.sol";

contract InvariantTest is Base {
    uint256[3] keys = [uint256(0xA1), 0xB2, 0xC3];
    uint256 public opened;
    uint256 public trimmed;

    function setUp() public override {
        super.setUp();
        targetContract(address(this));
        bytes4[] memory f = new bytes4[](8);
        f[0] = this.doHold.selector;
        f[1] = this.doRefill.selector;
        f[2] = this.doTrim.selector;
        f[3] = this.doRelease.selector;
        f[4] = this.doSupply.selector;
        f[5] = this.doWithdraw.selector;
        f[6] = this.doPrice.selector;
        f[7] = this.doWait.selector;
        targetSelector(FuzzSelector(address(this), f));
    }

    function doHold(uint256 w, uint256 zec, uint256 d) external {
        _hold(keys[w % 3], bound(zec, 1e10, 40e18), bound(d, 0, 20_000e18));
        opened++;
    }

    function doRefill(uint256 w, uint256 d) external {
        address o = vm.addr(keys[w % 3]);
        d = bound(d, 0, 5000e18);
        dollar.mint(address(this), d);
        s.refill(o, d, "");
    }

    function doTrim(uint256 w) external {
        s.trim(vm.addr(keys[w % 3]), "");
        trimmed++;
    }

    function doRelease(uint256 w) external {
        address o = vm.addr(keys[w % 3]);
        vm.prank(o);
        s.release(o, o, 0, "", "");
    }

    function doSupply(uint256 d) external {
        _supply(riser, bound(d, 1e6, 20_000e18));
    }

    function doWithdraw(uint256 share) external {
        uint256 b = s.balanceOf(riser);
        vm.prank(riser);
        s.withdraw(bound(share, 1, b), "");
    }

    function doPrice(uint256 bps) external {
        (uint256 p,) = feed.latest();
        p = p * bound(bps, 6000, 16_000) / 10_000;
        feed.set(p < 1e16 ? 1e16 : p > 1e24 ? 1e24 : p);
    }

    function doWait(uint256 t) external {
        vm.warp(block.timestamp + bound(t, 1, 60 days));
    }

    /// Every dollar here belongs to exactly one holder or to the pool.
    function invariant_books_match_the_money() public view {
        uint256 sum = s.poolCash();
        for (uint256 i; i < 3; i++) {
            (,, uint256 d,,) = s.keeps(vm.addr(keys[i]));
            sum += d;
        }
        assertEq(sum, dollar.balanceOf(address(s)));
    }

    /// The pool can pay every bet in full even if ZEC is worth nothing tomorrow.
    function invariant_every_bet_is_covered() public view {
        assertGe(s.poolCash() + 10, s.totalEntry());
    }

    function invariant_totals_add_up() public view {
        uint256 bets;
        uint256 entries;
        for (uint256 i; i < 3; i++) {
            (uint256 zec, uint256 b,, uint256 e,) = s.keeps(vm.addr(keys[i]));
            bets += b;
            entries += e;
            assertLe(b, zec);
        }
        assertEq(bets, s.totalBet());
        assertEq(entries, s.totalEntry());
    }
}
