import record from '../../data/proof/runs.json'
import { bnbTx, network, short, zecTx, at } from './chain'

interface Step { what: string; chain: string; tx: string; secret?: string }
const runs = record as { title: string; about: string; steps: Step[] }[]

export function Proof() {
  return (
    <main className="work wide">
      <section>
        <h1>Check it yourself</h1>
        <p className="lead">Real payments on Zcash testnet and BNB testnet. On the Zcash side an explorer shows that something happened and nothing more, which is the point. The secret beside each one is what ties it to its entry on BNB Chain; we publish ours so you can check, and yours never leaves your browser.</p>
        {runs.map((r) => (
          <article key={r.title}>
            <h2>{r.title}</h2>
            <p>{r.about}</p>
            <ol className="ledger">
              {r.steps.map((s) => (
                <li key={s.tx} className={s.chain}>
                  <span className="what">{s.what}</span>
                  <a href={s.chain === 'zcash' ? zecTx(s.tx) : bnbTx(s.tx)}>{s.chain === 'zcash' ? 'Zcash' : 'BNB Chain'} {short(s.tx)}</a>
                  {s.secret && <code>secret {s.secret}</code>}
                </li>
              ))}
            </ol>
          </article>
        ))}
        <h2>The contracts</h2>
        <ul className="contracts">
          {([['Staddle, the bets and the pool', at.staddle], ['Test desk, a stand-in', at.desk], ['Posted price, a stand-in', at.feed], ['Test dollar', at.dollar]] as const).map(([n, a]) => (
            <li key={a}>{n} <a href={`${network.bscExplorer}/address/${a}`}>{a}</a></li>
          ))}
        </ul>
      </section>
    </main>
  )
}
