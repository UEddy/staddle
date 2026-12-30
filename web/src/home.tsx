import { useEffect, useRef, useState } from 'react'
import replay from '../../data/replay.json'
import { Barn } from './barn'
import { usd } from './chain'

type Row = [day: number, zec: number, worth: number, dollars: number, cover: number, alone: number]
const long = replay.answers
const days = replay.june.days as Row[]
const whole = long.days as Row[]
const prices = whole.map((d) => d[1] / 100)
/** The run shown starts part way along the ground that is drawn. */
const OFFSET = whole.findIndex((d) => d[0] === days[0][0])
const date = (t: number) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const find = (iso: string) => days.findIndex((d) => d[0] * 1000 >= Date.parse(iso))
const CRASH = find('2026-06-06')
const REST = find('2026-07-09')
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function Home() {
  const [day, setDay] = useState(() => (still() ? CRASH : 0))
  const touched = useRef(false)

  // One slow walk through the June crash and out the other side, then it is yours to drag.
  useEffect(() => {
    if (still()) return
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      if (touched.current) return
      const k = Math.min(Math.max((t - t0 - 900) / 6000, 0), 1)
      setDay(REST * (k * k * (3 - 2 * k)))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  const row = days[Math.round(day)]
  return (
    <main>
      <section className="hero">
        <div className="hero-words">
          <h1>Private money that keeps its worth</h1>
          <p>Hold shielded ZEC and have it still be worth the same dollars next month. Half stays hidden in your own wallet. The other half steadies it on BNB Chain.</p>
          <a className="button" href="#hold">Hold some steady</a>
        </div>
        <Barn prices={prices} day={OFFSET + day} label={usd(row[2] / 100, false)} sub={date(row[0])} />
      </section>

      <section className="reading" aria-label="Drag through real prices">
        <input
          type="range" min={0} max={days.length - 1} step={1} value={Math.round(day)}
          aria-label="Day" aria-valuetext={`${date(row[0])}: ${usd(row[2] / 100, false)}`}
          onChange={(e) => { touched.current = true; setDay(Number(e.target.value)) }}
        />
        <dl>
          <div><dt>The ground: one ZEC</dt><dd>{usd(row[1] / 100, false)}</dd></div>
          <div><dt>$1,000 held as ZEC alone</dt><dd>{usd(row[5] / 100, false)}</dd></div>
          <div><dt>$1,000 held here</dt><dd>{usd(row[2] / 100, false)}</dd></div>
        </dl>
        <p className="note">
          Real daily prices from Kraken, {date(days[0][0])} to {date(days[days.length - 1][0])}, run through the contract itself, with every cost counted. The owner was asked to pay in more ZEC {replay.june.moves} times, and did. Started on {date(whole[0][0])} instead, before ZEC climbed from $120 to $1,695, it asked {long.moves} times and stayed between {usd(long.lowest / 100, false)} and {usd(long.highest / 100, false)}.
        </p>
      </section>

      <section className="plain">
        <h2>How it stays level</h2>
        <div className="three">
          <div>
            <h3>Half never moves</h3>
            <p>It stays as shielded ZEC in your own wallet. No name on it, no amount, and Staddle can’t touch it.</p>
          </div>
          <div>
            <h3>Half becomes dollars</h3>
            <p>One shielded payment turns it into dollars on BNB Chain, at a new address that nothing links to you.</p>
          </div>
          <div>
            <h3>The dollars lean against the price</h3>
            <p>They back a bet on exactly the ZEC you kept. What your coins lose, the bet gains. What your coins gain, the bet loses.</p>
          </div>
        </div>
      </section>

      <section className="plain two">
        <div>
          <h2>What it costs you</h2>
          <ul>
            <li><b>The upside.</b> If ZEC triples, you still have what you started with. That is the trade.</li>
            <li><b>Up to 10% a year on the bet,</b> which is up to 5% on the whole. It goes to the people who take the other side. The busier their pool, the higher the rate.</li>
            <li><b>0.1% to start,</b> plus the swap each way.</li>
          </ul>
        </div>
        <div>
          <h2>What can go wrong</h2>
          <ul>
            <li><b>ZEC climbs and you don’t answer.</b> The bet runs low and is shrunk, so part of your money rides the price again. Someone who started on 13 August 2026 and never looked would have seen {usd(replay.silent.lowest / 100, false)} at worst and {usd(replay.silent.highest / 100, false)} at best.</li>
            <li><b>The pool fills up.</b> Then new balances are only partly covered. The page says how much before you pay.</li>
            <li><b>The dollar half is public.</b> Anyone can see that somebody holds that much ZEC steady, though not who.</li>
          </ul>
        </div>
      </section>

      <section className="plain">
        <h2>What is real here, and what stands in</h2>
        <p className="lead">Everything runs on test networks with coins worth nothing. Two parts have no test network of their own, so we stand in for them.</p>
        <table>
          <thead><tr><th scope="col">Part</th><th scope="col">Here</th><th scope="col">With real money</th></tr></thead>
          <tbody>
            <tr><th scope="row">Shielded payments, both ways</th><td>Real, on Zcash testnet</td><td>The same</td></tr>
            <tr><th scope="row">The bet, the pool and the shrinking rule</th><td>Real contracts on BNB testnet, with no owner and no admin key</td><td>The same, after an audit</td></tr>
            <tr className="stands"><th scope="row">Swapping ZEC for dollars</th><td>Our own test desk. You trust it to pay out and to send your ZEC back</td><td>NEAR Intents, which has no test network</td></tr>
            <tr className="stands"><th scope="row">The price of ZEC</th><td>Kraken’s public price, signed by our key. One update can move it only so far</td><td>An independent price feed. None covers ZEC on BNB testnet</td></tr>
          </tbody>
        </table>
      </section>
    </main>
  )
}
