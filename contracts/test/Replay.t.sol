// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {Base, FreeFeed} from "./Base.t.sol";
import {Staddle} from "../src/Staddle.sol";

/// Runs the contract through every real day of ZEC prices since 2 October 2025 and
/// writes down what $1,000 was worth. The chart in the app is drawn from this file, so
/// nothing in it comes from a separate model.
///   forge test --match-contract Replay
contract ReplayTest is Base {
    struct Run {
        uint256 zec; // still shielded
        uint256 moves; // times the owner paid more in
        uint256 trims;
        uint256 lowest;
        uint256 highest;
    }

    uint256[] days_;
    uint256 constant SWAP_BPS = 50; // half a percent on every ZEC to dollar swap

    function setUp() public override {}

    function _fresh(uint256 price) private {
        super.setUp();
        // One pool twice the size of the bet, so holders pay about half the top rate.
        vm.startPrank(riser);
        s.withdraw(s.balanceOf(riser) * 9 / 10, "");
        vm.stopPrank();
        feed.set(price);
    }

    function _worth(Run memory r, uint256 price) private view returns (uint256) {
        (uint256 d,,) = s.worth(ann, price);
        return d + r.zec * price / 1e18;
    }

    function _step(Run memory r, uint256 price, bool answers) private {
        feed.set(price);
        if (s.isLow(ann, price)) {
            if (answers) {
                // Back to half and half: the app asks for exactly this payment.
                (uint256 d,,) = s.worth(ann, price);
                uint256 half = (d + r.zec * price / 1e18) / 2;
                uint256 pay = (half - d) * 1e18 / price;
                r.zec -= pay;
                uint256 cost = (half - d) * SWAP_BPS / 10_000;
                _hold(annKey, r.zec, half - d - cost);
                r.moves++;
            } else {
                vm.prank(makeAddr("anyone"));
                s.trim(ann, "");
                r.trims++;
            }
        } else if (!answers && _bet(ann) < r.zec) {
            // As the price comes back down, the same dollars cover more. Anyone may say so.
            s.refill(ann, 0, "");
        }
        uint256 w = _worth(r, price);
        if (w < r.lowest) r.lowest = w;
        if (w > r.highest) r.highest = w;
    }

    function _walk(Run memory r, uint256 from, uint256 to, bool answers) private {
        // The candle's extremes are reached in steps of at most 2%, as a market would.
        while (from != to) {
            if (to > from) from = to * 100 <= from * 102 ? to : from * 102 / 100;
            else from = to * 100 >= from * 98 ? to : from * 98 / 100;
            _step(r, from, answers);
        }
    }

    function _run(string memory file, uint256 firstDay, bool answers) private returns (Run memory r, string memory line) {
        uint256 n = vm.parseJsonUint(file, ".count");
        uint256 start;
        uint256 last;
        for (uint256 i; i < n; i++) {
            uint256[] memory c = vm.parseJsonUintArray(file, string.concat(".days[", vm.toString(i), "]"));
            if (c[0] < firstDay) continue;
            if (start == 0) {
                start = c[1] * 1e16;
                _fresh(start);
                r.zec = 500e18 * 1e18 / start;
                r.lowest = r.highest = 1000e18;
                _hold(annKey, r.zec, 500e18 - 500e18 * SWAP_BPS / 10_000);
                last = start;
            }
            vm.warp(block.timestamp + 1 days);
            // Up first when the day closed lower, down first when it closed higher.
            bool rose = c[4] >= c[1];
            _walk(r, last, c[1] * 1e16, answers);
            _walk(r, c[1] * 1e16, (rose ? c[3] : c[2]) * 1e16, answers);
            _walk(r, (rose ? c[3] : c[2]) * 1e16, (rose ? c[2] : c[3]) * 1e16, answers);
            _walk(r, (rose ? c[2] : c[3]) * 1e16, c[4] * 1e16, answers);
            last = c[4] * 1e16;
            (uint256 d, uint256 bet,) = s.worth(ann, last);
            line = string.concat(
                line,
                bytes(line).length == 0 ? "[" : ",[",
                vm.toString(c[0]), ",", vm.toString(c[4]), ",",
                vm.toString(_worth(r, last) / 1e16), ",", vm.toString(d / 1e16), ",",
                vm.toString(bet * 100 / r.zec), ",", vm.toString(1000e18 * last / start / 1e16), "]"
            );
        }
    }

    function _head(Run memory r) private pure returns (string memory) {
        return string.concat(
            '"moves":', vm.toString(r.moves), ',"trims":', vm.toString(r.trims),
            ',"lowest":', vm.toString(r.lowest / 1e16), ',"highest":', vm.toString(r.highest / 1e16)
        );
    }

    function test_replay() public {
        string memory file = vm.readFile("../data/zec-daily.json");
        (Run memory a, string memory la) = _run(file, 0, true);
        (Run memory b, string memory lb) = _run(file, 1_786_579_200, false); // 13 August 2026, just before the big rise
        (Run memory c, string memory lc) = _run(file, 1_780_272_000, true); // 1 June 2026
        vm.writeFile(
            "../data/replay.json",
            string.concat(
                '{"columns":["day","zecCents","worthCents","dollarsCents","coverPct","zecOnlyCents"],',
                '"answers":{', _head(a), ',"days":[', la, ']},"silent":{', _head(b), ',"days":[', lb, ']},"june":{',
                _head(c), ',"days":[', lc, "]}}"
            )
        );
        assertGt(a.lowest, 900e18);
        assertLt(a.highest, 1010e18);
    }
}
