// The test desk. It stands in for the ZEC and dollar swap that NEAR Intents does on the
// real chains. One pass:
//   1. sync the shielded wallet
//   2. for each new payment with an order in its memo, pay test dollars into the keep
//   3. for each order to switch off, close the bet; the owner needs no BNB for it
//   4. for each release paid to the desk, send shielded ZEC back
//   5. shrink any bet that is running low
// Beside that it posts the price every 75 seconds, which keeps the contracts usable by
// anyone and shows the app that the desk is awake.
// It keeps no records of its own. What is done is read from the two chains each time, so
// a pass that dies half way is picked up by the next one.
import fs from 'node:fs'
import { createPublicClient, createWalletClient, http, parseAbi, parseAbiItem, BaseError } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { bscTestnet } from 'viem/chains'
import { decode, receipt, releaseId, toWad } from '../shared/order.mjs'
import { marketPrice, signPrice } from '../shared/price.mjs'
import { ZcashWallet } from './wallet.mjs'

const env = (k, d) => process.env[k] ?? d ?? (() => { throw new Error(`${k} is not set`) })()
const where = JSON.parse(fs.readFileSync(env('DEPLOYMENT', new URL('../contracts/deployments/97.json', import.meta.url).pathname)))
const operator = privateKeyToAccount(env('OPERATOR_KEY'))
const signer = privateKeyToAccount(env('SIGNER_KEY'))
const transport = http(env('BSC_RPC', 'https://bsc-testnet-rpc.publicnode.com'), { retryCount: 4 })
const chain = { ...bscTestnet, id: where.chainId }
const pub = createPublicClient({ chain, transport, pollingInterval: 1000 })
const wal = createWalletClient({ chain, transport, account: operator })
/** Posts prices, from its own address so it never waits behind a payment. */
const poster = createWalletClient({ chain, transport, account: signer })
const zec = new ZcashWallet({ bin: env('ZCASH_DEVTOOL', 'zcash-devtool'), dir: env('ZCASH_WALLET'), identity: env('ZCASH_IDENTITY'), server: env('ZCASH_SERVER', '127.0.0.1:9067') })

const CONFIRMATIONS = Number(env('CONFIRMATIONS', '3'))
/** Half a percent each way, what a real swap roughly costs, so the app doesn't flatter itself. */
const SPREAD_BPS = 50n
const MIN_ZAT = 100_000n
const NETWORK_FEE = 10_000n
/** The public node answers for at most 10,000 blocks at a time. */
const LOG_SPAN = 9_000n

const errors = ['error AlreadyUsed()', 'error OnlyOperator()', 'error Expired()', 'error BadSignature()', 'error StalePrice()', 'error NothingHeld()', 'error NotLow()', 'error Zero()', 'error JumpTooBig()', 'error TooOld()', 'error FromTheFuture()', 'error WrongSigner()']
const deskAbi = parseAbi([
  'function payHold(bytes32 receipt, address owner, uint256 zec, uint256 dollars, uint256 deadline, bytes sig, bytes priceUpdate)',
  'function settle(bytes32 releaseId, address owner, bytes32 receipt, uint256 dollars)',
  'function refuse(bytes32 receipt)',
  'function used(bytes32) view returns (bool)',
  'function returned(bytes32) view returns (bytes32)',
  ...errors
])
const staddleAbi = parseAbi([
  'function isLow(address owner, uint256 price) view returns (bool)',
  'function trim(address owner, bytes priceUpdate) returns (uint256)',
  'function keeps(address) view returns (uint256 zec, uint256 bet, uint256 dollars, uint256 entry, uint256 rateMark)',
  'function release(address owner, address to, uint256 deadline, bytes sig, bytes priceUpdate) returns (uint256)',
  ...errors
])
const Released = parseAbiItem('event Released(address indexed owner, address indexed to, uint256 dollars, uint256 price)')

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const read = (address, abi, functionName, args = []) => pub.readContract({ address, abi, functionName, args })
const price = async () => signPrice(signer, where.feed, where.chainId, await marketPrice())
/** Orders that can never succeed. Everything else is tried again on the next pass. */
const HOPELESS = new Set(['Expired', 'BadSignature', 'NothingHeld', 'Zero'])

async function write(address, abi, functionName, args, by = wal) {
  const { request } = await pub.simulateContract({ account: by.account, address, abi, functionName, args })
  const hash = await by.writeContract(request)
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 90_000 })
  if (r.status !== 'success') throw new Error(`${functionName} failed in ${hash}`)
  return hash
}
const why = (e) => {
  const found = e instanceof BaseError && e.walk((x) => x.data?.errorName)
  return found ? found.data.errorName : null
}

/** Where each owner's ZEC goes back to: named in the memo of their last accepted order. */
const returnTo = new Map()

async function payments() {
  const tip = zec.tip()
  for (const p of zec.received()) {
    const order = decode(p.memo)
    if (!order || order.release || p.zat < MIN_ZAT || p.height < where.zcashFrom) continue
    const rec = receipt(p.txid, order.secret)
    if (await read(where.desk, deskAbi, 'used', [rec])) {
      // A refused order was sent back, so its address was never vouched for by an owner.
      if (!refused.has(p.txid)) returnTo.set(order.owner, { address: order.returnTo, secret: order.secret })
      continue
    }
    if (tip - p.height + 1 < CONFIRMATIONS) {
      log(`payment ${p.txid.slice(0, 8)} has ${tip - p.height + 1} of ${CONFIRMATIONS} confirmations`)
      continue
    }
    const now = await price()
    const dollars = ((toWad(p.zat) * now.price) / 10n ** 18n * (10_000n - SPREAD_BPS)) / 10_000n
    try {
      const hash = await write(where.desk, deskAbi, 'payHold', [rec, order.owner, toWad(order.zec), dollars, order.deadline, order.signature, now.update])
      returnTo.set(order.owner, { address: order.returnTo, secret: order.secret })
      log(`hold for ${order.owner} from ${p.txid}: ${hash}`)
    } catch (e) {
      if (!HOPELESS.has(why(e))) throw e
      await sendBack(p, order, rec, why(e))
    }
  }
}

/** Orders to switch off that were carried out, or never can be. */
const closed = new Set()

async function closings() {
  const tip = zec.tip()
  for (const p of zec.received()) {
    if (closed.has(p.txid) || p.height < where.zcashFrom || tip - p.height + 1 < CONFIRMATIONS) continue
    const order = decode(p.memo)
    if (order?.release) {
      try {
        const hash = await write(where.staddle, staddleAbi, 'release', [order.owner, where.desk, order.deadline, order.signature, (await price()).update])
        log(`switched off ${order.owner} from ${p.txid}: ${hash}`)
      } catch (e) {
        if (!HOPELESS.has(why(e))) throw e
      }
    }
    closed.add(p.txid)
  }
}

const refusal = (txid) => `Staddle returned your payment ${txid}`
let refused = new Set()

async function sendBack(p, order, rec, reason) {
  if (!refused.has(p.txid)) {
    const id = await zec.send(order.returnTo, p.zat - NETWORK_FEE, refusal(p.txid))
    refused.add(p.txid)
    log(`sent ${p.txid} back (${reason}) in ${id}`)
  }
  await write(where.desk, deskAbi, 'refuse', [rec])
}

const waiting = new Map()
let scanned = BigInt(where.fromBlock) - 1n

/** The first pass reads every release since deployment; later ones only what is new. */
async function newReleases() {
  const last = await pub.getBlockNumber()
  const spans = []
  for (let from = scanned + 1n; from <= last; from += LOG_SPAN) spans.push([from, from + LOG_SPAN - 1n < last ? from + LOG_SPAN - 1n : last])
  for (let i = 0; i < spans.length; i += 8) {
    const found = await Promise.all(spans.slice(i, i + 8).map(([fromBlock, toBlock]) =>
      pub.getLogs({ address: where.staddle, event: Released, args: { to: where.desk }, fromBlock, toBlock })))
    for (const e of found.flat()) waiting.set(releaseId(e.transactionHash, e.logIndex), e)
  }
  scanned = last
}

async function releases() {
  await newReleases()
  for (const [id, e] of waiting) {
    if (BigInt(await read(where.desk, deskAbi, 'returned', [id]))) {
      waiting.delete(id)
      continue
    }
    const { owner, dollars } = e.args
    const back = returnTo.get(owner.toLowerCase())
    if (!back) {
      log(`release ${e.transactionHash} has no return address`)
      continue
    }
    const memo = `Staddle release ${id}`
    const tip = zec.tip()
    let txid = zec.sent().find((s) => s.memo === memo && (s.height || !s.expiry || s.expiry > tip))?.txid
    if (!txid) {
      const now = await price()
      const zat = ((dollars * 10n ** 8n) / now.price * (10_000n - SPREAD_BPS)) / 10_000n - NETWORK_FEE
      if (zat > 0n) {
        try {
          txid = await zec.send(back.address, zat, memo)
        } catch (e) {
          if (!/Insufficient balance/.test(e.message)) throw e
          // New coins need about ten confirmations before they can be sent on.
          log(`release ${id} waits for coins to settle`)
          continue
        }
      }
      log(`sent ${zat} zatoshi back for ${owner}: ${txid}`)
    }
    const hash = await write(where.desk, deskAbi, 'settle', [id, owner, txid ? receipt(txid, back.secret) : id, dollars])
    waiting.delete(id)
    log(`settled release ${e.transactionHash}: ${hash}`)
  }
}

async function trims() {
  let now
  for (const owner of returnTo.keys()) {
    const [, bet] = await read(where.staddle, staddleAbi, 'keeps', [owner])
    if (!bet) continue
    now ??= await price()
    if (!(await read(where.staddle, staddleAbi, 'isLow', [owner, now.price]))) continue
    log(`shrunk the bet of ${owner}: ${await write(where.staddle, staddleAbi, 'trim', [owner, now.update])}`)
  }
}

const feedAbi = parseAbi(['function update(bytes data)', 'function latest() view returns (uint256 price, uint256 at)', ...errors])
/** The contracts refuse a price older than two minutes. */
const HEARTBEAT = 75

async function post() {
  const [, at] = await read(where.feed, feedAbi, 'latest')
  if (Date.now() / 1000 - Number(at) < HEARTBEAT) return
  await write(where.feed, feedAbi, 'update', [(await price()).update], poster)
}

async function pass() {
  await zec.sync()
  await zec.enhance()
  refused = new Set(zec.sent().map((s) => s.memo.match(/^Staddle returned your payment ([0-9a-f]{64})$/)?.[1]).filter(Boolean))
  await payments()
  await closings()
  await releases()
  await trims()
}

/** The last pass, for anyone asking whether the desk is awake. */
function pulse(words) {
  if (process.env.PULSE_FILE) fs.writeFileSync(process.env.PULSE_FILE, JSON.stringify({ at: new Date().toISOString(), words }))
}

// A desk with other keys than the contracts name could take payments and never answer them.
let known = 0
const mine = async () => {
  if (Date.now() - known < 60_000) return true
  const [o, s] = await Promise.all([
    read(where.desk, parseAbi(['function operator() view returns (address)']), 'operator'),
    read(where.feed, parseAbi(['function signer() view returns (address)']), 'signer')
  ])
  const yes = o === operator.address && s === signer.address
  known = yes ? Date.now() : 0
  return yes
}

let stopping = false
process.on('SIGTERM', () => { stopping = true })

const every = Number(process.argv.find((a) => a.startsWith('--every='))?.slice(8) ?? 0)
async function posting() {
  while (!stopping) {
    try { if (await mine()) await post() } catch (e) { log('price not posted:', e.shortMessage ?? e.message) }
    await new Promise((r) => setTimeout(r, 5000).unref())
  }
}
if (every) posting()
else await mine() && await post()

do {
  try {
    if (await mine()) {
      await pass()
      log(`pass done at block ${zec.tip()}`)
      pulse('awake')
    } else {
      log('these contracts name another desk')
      pulse('waiting for contracts that name this desk')
    }
  } catch (e) {
    log('pass failed:', e.shortMessage ?? e.message)
    // Anyone can read this one, so it says what broke and never for whom.
    pulse('last pass failed: ' + String(e.shortMessage ?? e.message).replace(/utest1[a-z0-9]+|(0x)?[0-9a-fA-F]{16,}|st1\.\S+/g, '…').slice(0, 400))
    if (!every) process.exitCode = 1
  }
  for (let s = 0; s < every && !stopping; s++) await new Promise((r) => setTimeout(r, 1000))
} while (every && !stopping)
