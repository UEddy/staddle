# Building on Staddle

Three ways in, from the least work to the most. Everything here is on Zcash testnet and BNB Smart Chain testnet (chain 97).

## 1. Show somebody's steady balance

One read. It needs the holder's BNB address and today's price with 18 decimals.

```js
const [dollars, bet, zec] = await client.readContract({
  address: '0xC18f759BA87c9a63132Ced014c8316A20CB69067',
  abi: parseAbi(['function worth(address owner, uint256 price) view returns (uint256 dollars, uint256 bet, uint256 zec)']),
  functionName: 'worth',
  args: [owner, price]
})
```

`dollars` is what stands behind the ZEC now, `bet` is how much ZEC is covered, and `zec` is how much the owner said they kept. `bet` below `zec` means part of it is riding the price.

## 2. Offer it inside a wallet or a shop

A holder needs only two things: a shielded payment with a memo, and one signature. `shared/order.mjs` makes both, with no dependency on our app.

```js
import { domain, encode, toWad, types } from './shared/order.mjs'

// 1. The BNB key that will own the dollars signs how much ZEC stays behind.
const signature = await account.signTypedData({
  domain: domain(staddle, 97), types, primaryType: 'Hold',
  message: { owner: account.address, zec: toWad(keptZatoshi), nonce, deadline }
})

// 2. That goes in the memo, with a fresh 16-byte secret and the address ZEC should return to.
const memo = encode({ owner: account.address, zec: keptZatoshi, deadline, secret, signature, returnTo })

// 3. Any wallet that can attach a memo sends it. With the Zcash Wallet Adapter:
await adapter.sendTransaction({ to: desk, amount: '0.05', memo, fundingSource: 'shielded' })
```

`nonce` is `nonces(owner)` on the contract, `deadline` is in Unix seconds, and `desk` is `deskZcash` in [shared/network.json](../shared/network.json). The desk acts after three confirmations. An order it can't read is skipped, and one it can't use is sent back.

To see that it landed, compute `receipt(txid, secret)` and ask the desk contract whether `used` is true for it. Only somebody who knows the secret can make that link.

To switch off, sign `Release` with the same domain, naming the desk contract as `to`, and send `encodeRelease({ owner, deadline, secret, signature })` in the memo of a payment of 0.0001 ZEC. The desk delivers it, so the holder needs no BNB. Anyone with gas can also call `release` directly.

The price the contracts use is `latest()` on the feed. The test desk posts one every 75 seconds. An older one means that the desk is asleep, and orders wait until it wakes.

Add more ZEC with the same three steps. The new `zec` replaces the old one, so sign the full amount that stays in the wallet afterwards.

## 3. Use the contract without us

`Staddle.sol` knows nothing about Zcash or about our desk. It takes 18-decimal dollars, a signed order, and a price from any contract that implements [`IFeed`](../contracts/src/IFeed.sol). Deploy it with your own dollar and your own feed, and call `hold` from whatever delivers the money. There is no owner to ask.

## The parts of the Zcash Wallet Adapter we use

| Call | For |
| --- | --- |
| `detect`, `connect` | Finding Noir Wallet and its shielded test address |
| `getBalance` | Showing how much can be held steady, and noticing when the kept ZEC has been spent |
| `signMessage` with `signingMode: 'derived'` | Making the BNB key, so there is no second wallet to look after |
| `sendTransaction` with `fundingSource: 'shielded'` | Both payments, with the order in the memo |

All of it is in one file, [web/src/noir.ts](../web/src/noir.ts).
