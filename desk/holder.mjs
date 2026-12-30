// A holder without the app: the same three moves from a terminal, with a zcash-devtool
// wallet for the shielded side and a throwaway key for BNB testnet.
//   node desk/holder.mjs hold <ZEC to pay in> <ZEC kept shielded>
//   node desk/holder.mjs refill <ZEC to pay in>
//   node desk/holder.mjs release
//   node desk/holder.mjs look
import fs from 'node:fs'
import { randomBytes } from 'node:crypto'
import { createPublicClient, createWalletClient, http, parseAbi, formatUnits, parseUnits } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { bscTestnet } from 'viem/chains'
import { domain, encodeHold, encodeRefill, receipt, toWad, types } from '../shared/order.mjs'
import { marketPrice, signPrice } from '../shared/price.mjs'
import { ZcashWallet } from './wallet.mjs'

const env = (k, d) => process.env[k] ?? d ?? (() => { throw new Error(`${k} is not set`) })()
const where = JSON.parse(fs.readFileSync(new URL('../contracts/deployments/97.json', import.meta.url)))
const me = privateKeyToAccount(env('HOLDER_KEY'))
const transport = http(env('BSC_RPC', 'https://bsc-testnet-rpc.publicnode.com'))
const pub = createPublicClient({ chain: bscTestnet, transport })
const zec = new ZcashWallet({ bin: env('ZCASH_DEVTOOL', 'zcash-devtool'), dir: env('HOLDER_WALLET'), identity: env('HOLDER_IDENTITY'), server: env('ZCASH_SERVER', '127.0.0.1:9067') })
const abi = parseAbi([
  'function nonces(address) view returns (uint256)',
  'function worth(address owner, uint256 price) view returns (uint256 dollars, uint256 bet, uint256 zec)',
  'function release(address owner, address to, uint256 deadline, bytes sig, bytes priceUpdate) returns (uint256)'
])
const get = (functionName, args) => pub.readContract({ address: where.staddle, abi, functionName, args })
const [, , what, a, b] = process.argv
const deadline = BigInt(Math.floor(Date.now() / 1000) + 86_400)
const secret = `0x${randomBytes(16).toString('hex')}`

if (what === 'hold') {
  const pay = parseUnits(a, 8), keep = parseUnits(b, 8)
  const signature = await me.signTypedData({
    domain: domain(where.staddle, where.chainId), types, primaryType: 'Hold',
    message: { owner: me.address, zec: toWad(keep), nonce: await get('nonces', [me.address]), deadline }
  })
  const memo = encodeHold({ owner: me.address, zec: keep, deadline, secret, signature, returnTo: env('RETURN_TO') })
  const txid = await zec.send(env('DESK_ADDRESS'), pay, memo)
  console.log({ txid, secret, receipt: receipt(txid, secret), memoLength: memo.length })
} else if (what === 'refill') {
  const txid = await zec.send(env('DESK_ADDRESS'), parseUnits(a, 8), encodeRefill({ owner: me.address, secret }))
  console.log({ txid, secret, receipt: receipt(txid, secret) })
} else if (what === 'release') {
  const signature = await me.signTypedData({
    domain: domain(where.staddle, where.chainId), types, primaryType: 'Release',
    message: { owner: me.address, to: where.desk, nonce: await get('nonces', [me.address]), deadline }
  })
  // The app hands this signature to its relay, so a holder needs no BNB for gas.
  const relay = privateKeyToAccount(env('OPERATOR_KEY'))
  const now = await signPrice(privateKeyToAccount(env('SIGNER_KEY')), where.feed, where.chainId, await marketPrice())
  const hash = await createWalletClient({ chain: bscTestnet, transport, account: relay }).writeContract({
    address: where.staddle, abi, functionName: 'release', args: [me.address, where.desk, deadline, signature, now.update]
  })
  console.log(hash, (await pub.waitForTransactionReceipt({ hash })).status)
} else {
  const p = await marketPrice()
  const [dollars, bet, target] = await get('worth', [me.address, parseUnits(p, 18)])
  console.log({ zecPrice: p, dollarsHere: formatUnits(dollars, 18), covered: formatUnits(bet, 18), kept: formatUnits(target, 18) })
}
