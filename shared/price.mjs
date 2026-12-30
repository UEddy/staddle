// The stand-in price: Kraken's public ZEC/USD, signed by the feed's key. Anyone can
// deliver the signature; the contract limits how far one update may move the price.
import { encodeAbiParameters, parseUnits } from 'viem'

export async function marketPrice() {
  const r = await fetch('https://api.kraken.com/0/public/Ticker?pair=ZECUSD', { signal: AbortSignal.timeout(10_000) })
  const j = await r.json()
  const t = Object.values(j.result ?? {})[0]
  const bid = Number(t?.b?.[0]), ask = Number(t?.a?.[0])
  if (!(bid > 0 && ask > 0)) throw new Error('No market price right now')
  return ((bid + ask) / 2).toFixed(4)
}

export async function signPrice(account, feed, chainId, dollars, at = Math.floor(Date.now() / 1000)) {
  const price = parseUnits(dollars, 18)
  const signature = await account.signTypedData({
    domain: { name: 'Staddle Posted Feed', version: '1', chainId, verifyingContract: feed },
    types: { Price: [{ name: 'price', type: 'uint256' }, { name: 'at', type: 'uint256' }] },
    primaryType: 'Price',
    message: { price, at: BigInt(at) }
  })
  return {
    price,
    at,
    update: encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }, { type: 'bytes' }], [price, BigInt(at), signature])
  }
}
