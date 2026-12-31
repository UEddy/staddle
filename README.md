# Staddle

Keep money in shielded ZEC and have it still be worth the same dollars next month.

Half of it stays as shielded ZEC in your own wallet. The other half crosses to BNB Chain as dollars and backs a bet against exactly the ZEC you kept. What your coins lose, the bet gains; what your coins gain, the bet loses.

**Test networks only:** Zcash testnet and BNB Smart Chain testnet. No real money moves, and nothing here has been audited.

## What happens

1. You choose an amount. Noir Wallet asks you to sign once, which makes the key to your dollar half. It is never stored: sign again and it is back.
2. Noir sends one shielded payment. Your signed order travels inside its memo, along with the address your ZEC should come back to. Neither chain shows any of that.
3. The desk reads the memo and puts dollars into the `Staddle` contract at your new BNB address. The contract opens the bet.
4. If ZEC climbs far enough for the dollars to run low, the app asks you to pay in a little more. If you don't, anyone may shrink the bet for a small tip, so it never fails outright.
5. You switch off with one more tiny shielded payment that carries your signed order. The bet closes, and shielded ZEC comes back to your wallet.

The app talks to nobody but the two chains. There is no account, no server that sees you, and nothing to log.

You need no BNB at any point.

## What is real and what stands in

| Part | Here | With real money |
| --- | --- | --- |
| Shielded payments, both ways | Real, on Zcash testnet | The same |
| The bet, the pool, the shrinking rule | Real contracts on BNB testnet, with no owner and no admin key | The same, after an audit |
| **Swapping ZEC for dollars** | **Stand-in.** Our own test desk. You trust it to pay out and to send ZEC back | NEAR Intents, which has no test network |
| **The price of ZEC** | **Stand-in.** Kraken's public price signed by our key, with a limit on how far one update can move it | An independent price feed |

The desk can't reach dollars that are already in the contract. The two stand-ins can be handed to a new key when the test desk moves; the contract that holds the money has no such switch. The way from here to real money, with costs, is in [docs/real-money.md](docs/real-money.md).

## Who takes the other side

A pool of dollars. People who want ZEC's ups and downs put dollars in, and the part in use moves with the price. Holders pay them a yearly rate on the bet: nothing while the pool is idle, rising in a straight line to 10% when all of it is in use. Every bet is covered in full by pool dollars, as if ZEC went to zero, so nobody can be owed more than is there.

## How well it holds

`contracts/test/Replay.t.sol` runs the contract itself through every real day of ZEC prices from 2 October 2025 to 29 December 2026, with each day's high and low, swap costs of 0.5%, the opening fee and the yearly rate. The chart in the app is drawn from what it writes.

| $1,000 put in | Lowest | Highest | Payments asked for |
| --- | --- | --- | --- |
| 2 October 2025, owner answers | $975 | $1,000 | 6 in 15 months |
| 1 June 2026, owner answers | $983 | $1,000 | 2 in 7 months |
| 13 August 2026, owner never answers | $678 | $1,764 | none answered |

The last row is the weak spot. Someone who never looks while ZEC triples loses most of their cover, and then rides the price.

## Checking it

- **On chain:** the app's Proof page lists a full round trip and a rehearsal of ZEC's August climb, with every transaction. It also ties a Zcash payment to its entry on BNB Chain from the payment's secret.
- **Contracts:** addresses are in [contracts/deployments/97.json](contracts/deployments/97.json).

## Trying it

1. Add [Noir Wallet](https://chromewebstore.google.com/detail/noir-wallet/mfoghjbpfanobmnoemoepenjjcmfpmdn) to Chrome and turn on Testnet Mode under Settings, Developer Settings.
2. Ask the [faucet](https://faucet.testnet.valargroup.dev) for test ZEC. It gives 0.125 a day, and it can be spent after about ten confirmations.
3. Open the app, connect, and choose how much to hold steady.

## Running it

You need Node 22.13 or later. Foundry is needed for the contracts, and [zcash-devtool](https://github.com/zcash/zcash-devtool) for the desk.

```sh
npm ci && npm test                      # order format
cd contracts && forge test              # includes the price replay and the invariants
cd ../web && npm ci && npm run dev      # the app, on the live test deployment
```

The app is a static site and holds no keys. The deployed contracts accept only their own desk, so for a copy of your own, deploy first:

```sh
cd contracts
SIGNER=0x… OPERATOR=0x… ZCASH_FROM=<Zcash testnet height> FIRST_PRICE=<dollars × 10^18> \
  forge script script/Deploy.s.sol --rpc-url bsc_testnet --broadcast --slow --private-key 0x…
```

Then start a desk with `desk/run.sh`; the variables it reads are listed at the top. Put its shielded address in `shared/network.json`. To hold from a terminal instead of the app, use `desk/holder.mjs`.

A desk that should stay awake can live on a very small server, set up from nothing by [server/cloud-init.sh](server/cloud-init.sh). The server makes its own test keys, publishes only their addresses, takes no sign-ins, and follows the main branch.

## Building on it

A wallet or a shop can offer this with one shielded payment and one signature, and no code from our app. See [docs/integrate.md](docs/integrate.md).

## Where things are

| | |
| --- | --- |
| `contracts/src/Staddle.sol` | The bets, the pool and the rules. All that a real version keeps |
| `contracts/src/Desk.sol`, `PostedFeed.sol`, `TestDollar.sol` | The stand-ins |
| `shared/order.mjs` | What travels inside the memo |
| `desk/` | The test desk, its shielded wallet, and a bridge to a light-wallet server |
| `web/` | The app |
| `server/` | What turns an empty server into the desk's home |

## Limits

- You give up the gain if ZEC goes up.
- The dollar half is public. Anyone can see that somebody holds that much ZEC steady, though not who. Amounts and timing are clues, so an exact, unusual amount says more than a round one.
- The contract can't see your shielded ZEC. If you spend it, the bet no longer matches, and the app tells you to start again.
- Your dollar key comes from a signature. A site that tricks you into signing the same words could switch your balance off.

MIT licence.
