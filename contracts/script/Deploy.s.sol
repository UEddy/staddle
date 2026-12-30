// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {Script} from "forge-std/Script.sol";
import {TestDollar} from "../src/TestDollar.sol";
import {PostedFeed} from "../src/PostedFeed.sol";
import {Staddle} from "../src/Staddle.sol";
import {Desk} from "../src/Desk.sol";

/// FIRST_PRICE (18 decimals), SIGNER, OPERATOR and ZCASH_FROM come from the environment.
/// ZCASH_FROM is the Zcash height now: the desk ignores anything paid to it earlier, which
/// belonged to a previous deployment.
contract Deploy is Script {
    function run() external {
        vm.startBroadcast();
        TestDollar dollar = new TestDollar();
        PostedFeed feed = new PostedFeed(vm.envAddress("SIGNER"), vm.envUint("FIRST_PRICE"));
        Staddle staddle = new Staddle(dollar, feed, msg.sender);
        Desk desk = new Desk(dollar, staddle, vm.envAddress("OPERATOR"));
        dollar.setDesk(address(desk));
        dollar.tap();
        dollar.approve(address(staddle), type(uint256).max);
        staddle.supply(dollar.TAP(), "");
        vm.stopBroadcast();

        string memory o = "d";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeUint(o, "fromBlock", block.number);
        vm.serializeUint(o, "zcashFrom", vm.envUint("ZCASH_FROM"));
        vm.serializeAddress(o, "dollar", address(dollar));
        vm.serializeAddress(o, "feed", address(feed));
        vm.serializeAddress(o, "staddle", address(staddle));
        vm.writeJson(vm.serializeAddress(o, "desk", address(desk)), string.concat("deployments/", vm.toString(block.chainid), ".json"));
    }
}
