# From test networks to real money

What changes, what it costs, and what has to be true first. Prices were read on 30 December 2026.

## What stays

`Staddle.sol`, the memo format, the shielded payments through Noir Wallet, and the app.

## What is replaced

**The desk becomes NEAR Intents.** It swaps shielded ZEC for USDT on BNB Chain and back. The payment goes to the deposit address it gives for each quote, so the signed order can't ride in the memo any more. The app keeps the order and hands it to the contract once the USDT lands at the holder's new address. That address has no BNB for gas, so a small service has to deliver the holder's signed orders. It can't change them.
Cost: 0.20% of each swap with a free API key, 0.25% more without one ([fees](https://docs.near-intents.org/resources/fees)), plus the price gap of the trade. The tests assume 0.5% each way in all.

**The posted price becomes an independent feed.** We found no ZEC/USD feed from Chainlink on BNB testnet, and have not confirmed one on the main network. This has to be settled first: the contract is only as honest as its price. It needs a source that updates within two minutes and a second one to compare it with.

**Test dollars become USDT.** Same 18 decimals on BNB Chain.

## What it costs

| | |
| --- | --- |
| Outside audit of about 330 lines | $25,000 to $100,000 is the usual range for a DeFi protocol, and one this small should sit low in it ([market reference](https://sherlock.xyz/post/smart-contract-audit-pricing-a-market-reference-for-2026)) |
| Second look after fixes | $5,000 to $20,000 for each pass, same source |
| Price feed | To be quoted by the provider |
| First pool | $20,000 covers up to $20,000 of bets, which is about $40,000 held steady. It is lent, not spent, but it moves with ZEC |
| Putting the contracts on BNB Chain | A few dollars of gas at most |

## The order of work

1. Settle the price feed. Without a good one, stop here.
2. Connect NEAR Intents and run round trips of a few dollars with our own money.
3. Audit, fix, and have the fixes checked.
4. Open with a cap on the pool and on each balance. Both have to be added to the contract, because this version has none.
5. Raise the caps as the pool and the record grow.

## How it earns

- 0.1% of each new bet, already in the contract.
- A share of the swap: NEAR Intents lets an app add its own fee and splits it.

On $1,000 held steady for one trip out and back, that is about $0.50 for the bet and up to $2.50 for the swaps at a 0.25% share each way. It pays only at size, so the first year is about being trusted, not about income.

## What could stop it

- **Too few people on the rising side.** The app shows how much room is left and never promises more.
- **Law.** A bet on a price is a derivative in many countries. That needs a lawyer before a public launch.
- **The silent case.** Holders who never answer are the weak spot. A real version needs messages that reach a phone.
