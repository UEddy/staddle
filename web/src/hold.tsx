import { useCallback, useEffect, useMemo, useState } from 'react'
import { toHex, type Address, type Hex, type PrivateKeyAccount } from 'viem'
import { domain, encode, encodeRelease, receipt, releaseId, toWad, types } from '../../shared/order.mjs'
import { at, bnbTx, client, deskAbi, getPrice, network, released, short, staddleAbi, usd, wad, zec, zecTx } from './chain'
import * as noir from './noir'
import { Barn } from './barn'
import replay from '../../data/replay.json'

const SWAP = 0.005
const MIN_PAY = 0.001

interface Market { price: number; room: number; rate: number; deskSeen: number }
interface Keep { zec: number; bet: number; dollars: number; nonce: bigint }
/** Kept in this browser so a closed tab can pick up where it was. No keys. */
type Trip =
  | { kind: 'in'; owner: Address; txid: string; secret: Hex; at: number; zec: string }
  | { kind: 'out'; owner: Address; txid: string; dollars: number; from: string; hash?: Hex; id?: Hex }

const tripKey = (owner: string) => `staddle:${at.staddle}:${owner.toLowerCase()}`
const save = (t: Trip | null, owner: string) => t ? localStorage.setItem(tripKey(owner), JSON.stringify(t)) : localStorage.removeItem(tripKey(owner))
const load = (owner: string): Trip | null => JSON.parse(localStorage.getItem(tripKey(owner)) ?? 'null')

export function Hold() {
  const [wallet, setWallet] = useState<noir.Connected | null>(null)
  const [key, setKey] = useState<PrivateKeyAccount | null>(null)
  const [market, setMarket] = useState<Market | null>(null)
  const [keep, setKeep] = useState<Keep | null>(null)
  const [trip, setTripState] = useState<Trip | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<{ words: string; install?: boolean } | null>(null)

  const setTrip = useCallback((t: Trip | null, owner: string) => { save(t, owner); setTripState(t) }, [])

  const refresh = useCallback(async () => {
    const [p, room, rate] = await Promise.all([
      getPrice(),
      client.readContract({ address: at.staddle, abi: staddleAbi, functionName: 'room' }),
      client.readContract({ address: at.staddle, abi: staddleAbi, functionName: 'rate' })
    ])
    setMarket({ price: wad(p.price), room: wad(room), rate: wad(rate), deskSeen: p.at })
    if (!key) return
    const [worth, nonce] = await Promise.all([
      client.readContract({ address: at.staddle, abi: staddleAbi, functionName: 'worth', args: [key.address, p.price] }),
      client.readContract({ address: at.staddle, abi: staddleAbi, functionName: 'nonces', args: [key.address] })
    ])
    setKeep({ dollars: wad(worth[0]), bet: wad(worth[1]), zec: wad(worth[2]), nonce })
  }, [key])

  useEffect(() => {
    const go = () => refresh().catch((e) => setError((x) => x ?? { words: noir.explain(e) }))
    go()
    const t = setInterval(go, 20_000)
    return () => clearInterval(t)
  }, [refresh])

  // Watch the money cross. The chain is asked, never a clock.
  useEffect(() => {
    if (!trip) return
    let live = true
    const look = async () => {
      if (trip.kind === 'in') {
        const rec = receipt(trip.txid, trip.secret)
        if (!(await client.readContract({ address: at.desk, abi: deskAbi, functionName: 'used', args: [rec] }))) return
        const [covered] = await client.readContract({ address: at.staddle, abi: staddleAbi, functionName: 'keeps', args: [trip.owner] })
        if (!live) return
        setTrip(null, trip.owner)
        setDone(String(covered) !== trip.zec ? 'The desk couldn’t use that order, so your ZEC is on its way back to your wallet.' : null)
      } else if (!trip.id) {
        const r = await released(trip.owner, BigInt(trip.from))
        if (!live || !r) return
        return setTrip({ ...trip, hash: r.transactionHash, id: releaseId(r.transactionHash, r.logIndex) }, trip.owner)
      } else {
        const back = await client.readContract({ address: at.desk, abi: deskAbi, functionName: 'returned', args: [trip.id] })
        if (!live || BigInt(back) === 0n) return
        setTrip(null, trip.owner)
        setDone('Your ZEC is on its way back to your shielded wallet. It shows there within a minute or two.')
      }
      await refresh()
      setWallet((w) => w && { ...w })
      noir.balance().then((b) => live && setWallet((w) => w && { ...w, balance: b })).catch(() => {})
    }
    let misses = 0
    const go = () => look().then(() => { misses = 0 }, (e) => { if (live && ++misses === 3) setError({ words: `Still trying to reach BNB testnet. ${noir.explain(e)}` }) })
    const t = setInterval(go, 6000)
    go()
    return () => { live = false; clearInterval(t) }
  }, [trip, refresh, setTrip])

  const act = (words: string, f: () => Promise<void>) => async () => {
    setError(null); setDone(null); setBusy(words)
    try { await f() } catch (e) { setError({ words: noir.explain(e), install: e instanceof noir.NoWallet }) } finally { setBusy(null) }
  }

  const connect = act('Waiting for Noir…', async () => {
    const w = await noir.connect()
    setBusy('Sign in Noir to open your dollar half…')
    const k = await noir.dollarKey()
    setWallet(w); setKey(k); setTripState(load(k.address))
  })

  const payIn = (pay: number, left: number) => act('Approve the payment in Noir…', async () => {
    if (!key || !wallet || !keep) return
    const zat = BigInt(Math.floor(left * 1e8))
    const amount = (Math.floor(pay * 1e8) / 1e8).toFixed(8)
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 86_400)
    const secret = toHex(crypto.getRandomValues(new Uint8Array(16)))
    const signature = await key.signTypedData({
      domain: domain(at.staddle, at.chainId), types, primaryType: 'Hold',
      message: { owner: key.address, zec: toWad(zat), nonce: keep.nonce, deadline }
    })
    const memo = encode({ owner: key.address, zec: zat, deadline, secret, signature, returnTo: wallet.shielded })
    const txid = await noir.send(network.deskZcash, amount, memo)
    setTrip({ kind: 'in', owner: key.address, txid, secret, at: Date.now(), zec: String(toWad(zat)) }, key.address)
  })()

  const release = act('Approve the switch-off in Noir…', async () => {
    if (!key || !keep) return
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 86_400)
    const secret = toHex(crypto.getRandomValues(new Uint8Array(16)))
    const signature = await key.signTypedData({
      domain: domain(at.staddle, at.chainId), types, primaryType: 'Release',
      message: { owner: key.address, to: at.desk, nonce: keep.nonce, deadline }
    })
    const from = String(await client.getBlockNumber())
    const txid = await noir.send(network.deskZcash, network.releaseZec, encodeRelease({ owner: key.address, deadline, secret, signature }))
    setTrip({ kind: 'out', owner: key.address, txid, dollars: keep.dollars, from }, key.address)
  })

  const holding = keep && keep.zec > 0
  const total = keep && market ? keep.zec * market.price + keep.dollars : 0
  const ground = market ? [...past, market.price] : past
  return (
    <>
    {holding && !trip && (
      <div className="band"><Barn prices={ground} day={ground.length - 1} label={usd(total)} sub={`${Math.floor((keep.bet / keep.zec) * 100)}% held steady`} centred tilt={(1 - Math.min(1, keep.bet / keep.zec)) * -5} /></div>
    )}
    <main className="work">
      {trip ? <Crossing trip={trip} market={market} />
        : !wallet || !key ? <Start connect={connect} busy={busy} market={market} />
        : !market || !keep ? <p role="status">Reading both chains…</p>
        : holding ? <Holding keep={keep} market={market} wallet={wallet} payIn={payIn} release={release} busy={busy} owner={key.address} />
        : <Choose market={market} wallet={wallet} payIn={payIn} busy={busy} />}
      {done && <p className="said" role="status">{done}</p>}
      {error && (
        <p className="said bad" role="alert">
          {error.words} {error.install && <a href={noir.NOIR_STORE}>Add Noir to this browser</a>}
        </p>
      )}
    </main>
    </>
  )
}
/** The last weeks of real prices, for the ground under the barn. */
const past = (replay.answers.days as number[][]).slice(-150).map((d) => d[1] / 100)

function Start({ connect, busy, market }: { connect: () => void; busy: string | null; market: Market | null }) {
  return (
    <section>
      <h1>Hold some ZEC steady</h1>
      <p className="lead">You need Noir Wallet in Testnet Mode and a little free test ZEC. There is nothing else to install and no BNB to buy.</p>
      <ol className="prep">
        <li><a href={noir.NOIR_STORE}>Add Noir Wallet</a> to your browser, then turn on Testnet Mode under Settings, Developer Settings.</li>
        <li>Copy your shielded address and <a href={network.faucetZec}>ask the faucet for test ZEC</a>. It gives 0.125 a day.</li>
        <li>Connect. Noir asks you to sign once, which makes the key to your dollar half. The key is never stored.</li>
      </ol>
      <button onClick={connect} disabled={!!busy}>{busy ?? 'Connect Noir Wallet'}</button>
      <p className="note">No wallet to hand? <a href="#proof">See a real run</a>, payment by payment.{market && ` One ZEC is ${usd(market.price)} now.`}</p>
    </section>
  )
}

function Choose({ market, wallet, payIn, busy }: { market: Market; wallet: noir.Connected; payIn: (pay: number, left: number) => void; busy: string | null }) {
  const most = Math.max(wallet.balance - 0.0005, 0)
  const [share, setShare] = useState(100)
  const total = (most * share) / 100
  const pay = total / 2, left = total - pay
  const dollars = pay * market.price * (1 - SWAP)
  const need = left * market.price
  const cover = need ? Math.min(1, market.room / need) : 1
  const small = pay < MIN_PAY
  return (
    <section>
      <h1>How much should hold steady?</h1>
      <label className="amount">
        <span className="sum">{usd(total * market.price)}</span>
        <span>{zec(total)} of your {zec(wallet.balance)} shielded ZEC</span>
        <input type="range" min={5} max={100} value={share} onChange={(e) => setShare(Number(e.target.value))} aria-valuetext={usd(total * market.price)} />
      </label>
      <Halves zecPart={left * market.price} dollarPart={dollars} zecWords={`${zec(left)} ZEC stays shielded in Noir`} dollarWords={`${zec(pay)} ZEC becomes dollars on BNB Chain`} />
      <dl className="facts">
        <div><dt>To start</dt><dd>{usd(pay * market.price * SWAP + need * 0.001)}</dd></div>
        <div><dt>To keep it steady for a year</dt><dd>about {usd(need * nextRate(market, need))}</dd></div>
        <div><dt>Covered</dt><dd>{Math.floor(cover * 100)}%</dd></div>
      </dl>
      {cover < 1 && <p className="said bad">The pool has room for {usd(market.room)} more, so only part of this would hold steady. Choose less for full cover.</p>}
      {most < MIN_PAY * 2
        ? <p className="said">There’s no spendable shielded ZEC in this wallet yet. <a href={network.faucetZec}>Ask the faucet for some</a>; it can be spent after about ten confirmations.</p>
        : <button onClick={() => payIn(pay, left)} disabled={!!busy || small}>{busy ?? (small ? 'Choose a little more' : 'Hold it steady')}</button>}
      <p className="note">Noir will ask you to approve one shielded payment of {zec(pay)} ZEC. Your order travels inside it, where only the desk can read it. <DeskSeen market={market} /></p>
    </section>
  )
}
/** The rate once this bet has joined the pool. */
const nextRate = (m: Market, bet: number) => {
  const used = m.rate / 0.1
  const cash = used < 1 ? m.room / (1 - used) : m.room
  return cash ? Math.min((used * cash + bet) / cash, 1) * 0.1 : 0.1
}

function Holding({ keep, market, wallet, payIn, release, busy, owner }: { keep: Keep; market: Market; wallet: noir.Connected; payIn: (pay: number, left: number) => void; release: () => void; busy: string | null; owner: Address }) {
  const zecPart = keep.zec * market.price
  const cover = keep.bet / keep.zec
  const behind = keep.dollars / (keep.bet * market.price || 1)
  // Back to half and half, counting what the swap takes.
  const pay = Math.max(0, (zecPart - keep.dollars) / (market.price * (2 - SWAP)))
  const topUp = pay > MIN_PAY && (cover < 0.995 || behind < 0.8)
  const gone = wallet.balance + 0.0005 < keep.zec
  const back = Math.max(0, (keep.dollars / market.price) * (1 - SWAP) - 0.0001)
  return (
    <section>
      <h1>{cover > 0.995 ? 'Holding steady' : 'Partly steady'}</h1>
      <Halves zecPart={zecPart} dollarPart={keep.dollars} zecWords={`${zec(keep.zec)} ZEC in your own wallet`} dollarWords="on BNB Chain, behind it" />
      {gone && <p className="said bad">Your wallet shows {zec(wallet.balance)} spendable ZEC, less than the {zec(keep.zec)} held steady. If you spent some, switch off and start again so the bet matches what you have.</p>}
      {topUp && (
        <p className="said">
          {behind < 0.35 ? 'ZEC has climbed and the dollars are running low. Anyone may now shrink the bet.' : cover < 0.995 ? 'Part of this is riding the price.' : 'ZEC has climbed, so the dollars behind it are thinner.'}{' '}
          Paying in {zec(pay)} ZEC brings it back to half and half. <button className="quiet" disabled={!!busy} onClick={() => payIn(pay, keep.zec - pay)}>Pay in {zec(pay)} ZEC</button>
        </p>
      )}
      <dl className="facts">
        <div><dt>One ZEC</dt><dd>{usd(market.price)}</dd></div>
        <div><dt>Paid to the pool</dt><dd>{(market.rate * 100).toFixed(2)}% a year</dd></div>
        <div><dt>Bet can shrink above</dt><dd>{keep.bet ? usd(lowAt(keep, market.price)) : 'no bet left'}</dd></div>
      </dl>
      <button onClick={release} disabled={!!busy}>{busy ?? 'Switch it off'}</button>
      <p className="note">Switching off takes one more shielded payment, of {network.releaseZec} ZEC, with the order inside it. The bet closes and about {zec(back)} ZEC comes back to your shielded wallet. Your dollar half is at <a href={`${network.bscExplorer}/address/${owner}`}>{short(owner)}</a>, which nothing links to your Zcash wallet. <DeskSeen market={market} /></p>
    </section>
  )
}
/** The ZEC price at which the dollars fall to 35% of the bet. */
const lowAt = (k: Keep, price: number) => (k.dollars + k.bet * price) / (k.bet * 1.35)

function Halves({ zecPart, dollarPart, zecWords, dollarWords }: { zecPart: number; dollarPart: number; zecWords: string; dollarWords: string }) {
  const whole = zecPart + dollarPart || 1
  return (
    <div className="halves" style={{ gridTemplateColumns: `minmax(7.5rem, ${zecPart / whole}fr) minmax(7.5rem, ${dollarPart / whole}fr)` }}>
      <div className="hidden"><b>{usd(zecPart)}</b><span>{zecWords}</span></div>
      <div className="seen"><b>{usd(dollarPart)}</b><span>{dollarWords}</span></div>
    </div>
  )
}

function DeskSeen({ market }: { market: Market }) {
  const minutes = Math.round((Date.now() / 1000 - market.deskSeen) / 60)
  return minutes > 4
    ? <strong>The test desk is asleep, and the price here is from {minutes < 120 ? `${minutes} minutes` : minutes < 2880 ? `${Math.round(minutes / 60)} hours` : `${Math.round(minutes / 1440)} days`} ago. A payment is safe and waits until the desk wakes.</strong>
    : <>The test desk is awake.</>
}

function Crossing({ trip, market }: { trip: Trip; market: Market | null }) {
  const [mined, setMined] = useState(0)
  const { txid } = trip
  useEffect(() => {
    const look = () => fetch(`https://api.testnet.zecblock.com/v1/transactions/${txid}`).then((r) => r.ok ? r.json() : null).then((j) => setMined(Number(j?.data?.confirmations ?? 0))).catch(() => {})
    look()
    const t = setInterval(look, 8000)
    return () => clearInterval(t)
  }, [txid])
  const steps = useMemo(() => trip.kind === 'in'
    ? [
        { words: 'Shielded payment sent', link: zecTx(trip.txid), done: true },
        { words: mined ? `On Zcash, ${Math.min(mined, 3)} of 3 confirmations` : 'Waiting for the next Zcash block', done: mined >= 3 },
        { words: 'The desk puts dollars behind your ZEC', done: false }
      ]
    : [
        { words: 'Order to switch off sent', link: zecTx(trip.txid), done: true },
        { words: mined || trip.hash ? `On Zcash, ${trip.hash ? 3 : Math.min(mined, 3)} of 3 confirmations` : 'Waiting for the next Zcash block', done: !!trip.hash || mined >= 3 },
        { words: `The bet closes and ${usd(trip.dollars)} goes to the desk`, link: trip.hash && bnbTx(trip.hash), done: !!trip.hash },
        { words: 'The desk sends shielded ZEC back to you', done: false }
      ], [trip, mined])
  const now = steps.findIndex((s) => !s.done)
  return (
    <section>
      <h1>{trip.kind === 'in' ? 'Setting the stones' : 'Bringing it home'}</h1>
      <p className="lead">You can close this page. Nothing here depends on it staying open.</p>
      <ol className="steps">
        {steps.map((s, i) => (
          <li key={s.words} data-state={s.done ? 'done' : i === now ? 'now' : 'later'} aria-current={i === now ? 'step' : undefined}>
            {s.words}{s.link && <> <a href={s.link}>See it</a></>}
          </li>
        ))}
      </ol>
      {market && <p className="note"><DeskSeen market={market} /></p>}
    </section>
  )
}
