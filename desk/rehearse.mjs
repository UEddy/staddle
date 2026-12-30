// Plays ZEC's real climb of August and September 2026 into a separate practice copy of the
// contracts on BNB testnet, and writes down every transaction. The owner in this rehearsal
// stays silent until the bet has been shrunk, then pays in more and switches off.
import fs from 'node:fs'
import { createPublicClient, createWalletClient, http, parseAbi, formatUnits, parseUnits } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { bscTestnet } from 'viem/chains'
import { domain, types } from '../shared/order.mjs'

const load = (n) => JSON.parse(fs.readFileSync(new URL(`../contracts/out/${n}.sol/${n}.json`, import.meta.url)))
const transport = http(process.env.BSC_RPC ?? 'https://bsc-testnet-rpc.publicnode.com')
const pub = createPublicClient({ chain: bscTestnet, transport, pollingInterval: 700 })
const by = (key) => createWalletClient({ chain: bscTestnet, transport, account: privateKeyToAccount(key) })
const stage = by(process.env.DEPLOYER_KEY), stranger = by(process.env.OPERATOR_KEY)
const owner = privateKeyToAccount(generatePrivateKey())
const usd = (n) => '$' + Number(formatUnits(n, 18)).toFixed(2)
const steps = []

async function deploy(name, args) {
  const { abi, bytecode } = load(name)
  const hash = await stage.deployContract({ abi, bytecode: bytecode.object, args })
  const { contractAddress } = await pub.waitForTransactionReceipt({ hash })
  return { address: contractAddress, abi }
}
async function call(who, c, functionName, args, what) {
  const { request } = await pub.simulateContract({ account: who.account, ...c, functionName, args })
  const hash = await who.writeContract(request)
  const r = await pub.waitForTransactionReceipt({ hash })
  if (r.status !== 'success') throw new Error(functionName)
  if (what) steps.push({ what: typeof what === 'function' ? await what() : what, chain: 'bnb', tx: hash })
  return hash
}

const dollar = await deploy('TestDollar', [])
const feed = await deploy('PracticeFeed', [])
const staddle = await deploy('Staddle', [dollar.address, feed.address, stage.account.address])
await call(stage, dollar, 'tap', [])
await call(stage, dollar, 'approve', [staddle.address, 2n ** 256n - 1n])

const days = JSON.parse(fs.readFileSync(new URL('../data/zec-daily.json', import.meta.url))).days.filter((d) => d[0] >= 1786579200)
const day = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const price = (d, i = 4) => parseUnits(String(d[i] / 100), 18)
const see = async (p) => {
  const [dollars, bet, zec] = await pub.readContract({ ...staddle, functionName: 'worth', args: [owner.address, p] })
  return { dollars, bet, zec, total: dollars + (zec * p) / 10n ** 18n, cover: Math.round((Number(bet) / Number(zec)) * 100) }
}
const order = async (zec) => {
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600)
  const nonce = await pub.readContract({ ...staddle, functionName: 'nonces', args: [owner.address] })
  const sig = await owner.signTypedData({ domain: domain(staddle.address, 97), types, primaryType: 'Hold', message: { owner: owner.address, zec, nonce, deadline } })
  return [deadline, sig]
}

let p = price(days[0], 1)
await call(stage, feed, 'play', [p])
await call(stage, staddle, 'supply', [parseUnits('5000', 18), '0x'])
let kept = (parseUnits('500', 18) * 10n ** 18n) / p
let [deadline, sig] = await order(kept)
await call(stage, staddle, 'hold', [owner.address, kept, parseUnits('500', 18), deadline, sig, '0x'], `${day(days[0][0])}, ZEC at ${usd(p)}: $500 of dollars put behind $500 of ZEC`)

for (const d of days) {
  p = price(d)
  const low = await pub.readContract({ ...staddle, functionName: 'isLow', args: [owner.address, p] })
  const last = d === days.at(-1)
  if (!low && !last) continue // days where nothing happens need no transaction
  await call(stage, feed, 'play', [p], `${day(d[0])}, ZEC at ${usd(p)}: price played back`)
  if (low) {
    await call(stranger, staddle, 'trim', [owner.address, '0x'], async () => `A stranger shrinks the bet for a tip: ${(await see(p)).cover}% still covered, total ${usd((await see(p)).total)}`)
    const s = await see(p)
    const half = s.total / 2n
    const pay = ((half - s.dollars) * 10n ** 18n) / p
    kept -= pay
    ;[deadline, sig] = await order(kept)
    await call(stage, staddle, 'hold', [owner.address, kept, half - s.dollars, deadline, sig, '0x'], async () => `The owner answers and pays in ${formatUnits(pay, 18).slice(0, 6)} ZEC: ${(await see(p)).cover}% covered again`)
  }
}
const end = await see(p)
deadline = BigInt(Math.floor(Date.now() / 1000) + 3600)
sig = await owner.signTypedData({ domain: domain(staddle.address, 97), types, primaryType: 'Release', message: { owner: owner.address, to: owner.address, nonce: await pub.readContract({ ...staddle, functionName: 'nonces', args: [owner.address] }), deadline } })
await call(stranger, staddle, 'release', [owner.address, owner.address, deadline, sig, '0x'], `Switched off. ${usd(end.dollars)} and ${formatUnits(end.zec, 18).slice(0, 6)} ZEC, together ${usd(end.total)}`)
fs.writeFileSync(new URL('../data/proof/rehearsal.json', import.meta.url), JSON.stringify({ staddle: staddle.address, feed: feed.address, dollar: dollar.address, owner: owner.address, steps }, null, 2) + '\n')
for (const s of steps) console.log(s.what, s.tx)
