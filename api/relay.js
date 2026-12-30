// POST { owner, deadline, signature }: deliver a holder's signed release, so nobody needs
// BNB for gas. The signature fixes where the money goes; this key can't change it.
import { createPublicClient, createWalletClient, http, isAddress, isHex, parseAbi, BaseError } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { bscTestnet } from 'viem/chains'
import { marketPrice, signPrice } from '../shared/price.mjs'
import where from '../contracts/deployments/97.json' with { type: 'json' }
import network from '../shared/network.json' with { type: 'json' }

const abi = parseAbi([
  'function release(address owner, address to, uint256 deadline, bytes sig, bytes priceUpdate) returns (uint256)',
  'error Expired()', 'error BadSignature()', 'error StalePrice()', 'error NothingHeld()'
])
const say = {
  Expired: 'That signature has expired. Switch off again to sign a new one.',
  BadSignature: 'That signature doesn’t match. Reconnect your wallet and try again.',
  NothingHeld: 'There is nothing to switch off.'
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
  const { owner, deadline, signature } = req.body ?? {}
  if (!isAddress(owner ?? '') || !isHex(signature ?? '') || signature.length !== 132 || !/^\d{10}$/.test(String(deadline)))
    return res.status(400).json({ error: 'The request is incomplete.' })
  try {
    const transport = http(network.bscRpc)
    const pub = createPublicClient({ chain: bscTestnet, transport })
    const account = privateKeyToAccount(process.env.RELAY_KEY)
    const now = await signPrice(privateKeyToAccount(process.env.SIGNER_KEY), where.feed, where.chainId, await marketPrice())
    const { request } = await pub.simulateContract({
      account, address: where.staddle, abi, functionName: 'release',
      args: [owner, where.desk, BigInt(deadline), signature, now.update]
    })
    const hash = await createWalletClient({ account, chain: bscTestnet, transport }).writeContract(request)
    res.status(200).json({ hash })
  } catch (e) {
    const name = e instanceof BaseError ? e.walk((x) => x.data?.errorName)?.data?.errorName : null
    if (!say[name]) console.error(e)
    res.status(say[name] ? 409 : 503).json({ error: say[name] ?? 'BNB testnet didn’t take the request. Try again.' })
  }
}
