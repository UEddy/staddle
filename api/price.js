// GET: the market price of ZEC, signed so the contracts accept it.
import { privateKeyToAccount } from 'viem/accounts'
import { marketPrice, signPrice } from '../shared/price.mjs'
import where from '../contracts/deployments/97.json' with { type: 'json' }

export default async function handler(req, res) {
  try {
    const dollars = await marketPrice()
    const p = await signPrice(privateKeyToAccount(process.env.SIGNER_KEY), where.feed, where.chainId, dollars)
    res.setHeader('cache-control', 'public, s-maxage=5')
    res.status(200).json({ dollars, at: p.at, update: p.update })
  } catch (e) {
    console.error(e)
    res.status(503).json({ error: 'No market price right now. Try again in a minute.' })
  }
}
