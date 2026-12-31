import { useState } from 'react'
import { isHex, type Address } from 'viem'
import { receipt } from '../../shared/order.mjs'
import record from '../../data/proof/runs.json'
import { at, bnbTx, client, deskAbi, network, short, zecTx } from './chain'

interface Step { what: string; chain: string; tx: string; secret?: string }
/** desk: the contract that recorded this run, which a later deployment doesn't change. */
const runs = record as { title: string; about: string; desk?: Address; steps: Step[] }[]

export function Proof() {
  return (
    <main className="work wide">
      <section>
        <h1>Check it yourself</h1>
        <p className="lead">Real payments on Zcash testnet and BNB testnet. On the Zcash side an explorer shows that something happened and nothing more, which is the point. A secret inside the payment ties it to its entry on BNB Chain. We publish ours below so you can check. Yours is known to you and the desk alone.</p>
        {runs.map((r, i) => (
          <article key={r.title}>
            <h2>{r.title}</h2>
            <p>{r.about}</p>
            <ol className="ledger">
              {r.steps.map((s) => (
                <li key={s.tx} className={s.chain}>
                  <span className="what">{s.what}</span>
                  <a href={s.chain === 'zcash' ? zecTx(s.tx) : bnbTx(s.tx)}>{s.chain === 'zcash' ? 'Zcash' : 'BNB Chain'} {short(s.tx)}</a>
                </li>
              ))}
            </ol>
            {i === 0 && <Check first={r.steps[0]} desk={r.desk ?? at.desk} />}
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

/** Ties a Zcash payment to its entry on BNB Chain, or shows that it has none. */
function Check({ first, desk }: { first: Step; desk: Address }) {
  const [tx, setTx] = useState(first.tx)
  const [secret, setSecret] = useState(first.secret ?? '')
  const [answer, setAnswer] = useState<{ good: boolean; words: string } | null>(null)
  const go = async () => {
    const id = tx.trim().toLowerCase(), s = secret.trim().toLowerCase()
    if (!/^[0-9a-f]{64}$/.test(id) || !isHex(s) || s.length !== 34)
      return setAnswer({ good: false, words: 'A Zcash transaction id has 64 characters. The secret has 34 and starts with 0x.' })
    try {
      const rec = receipt(id, s)
      const known = await client.readContract({ address: desk, abi: deskAbi, functionName: 'used', args: [rec] })
      setAnswer(known
        ? { good: true, words: `They match. Together they make the receipt ${short(rec)}, which the desk contract has on record.` }
        : { good: false, words: 'No match. The desk contract has no record made from these two.' })
    } catch {
      setAnswer({ good: false, words: 'BNB testnet didn’t answer. Try again.' })
    }
  }
  return (
    <form className="check" onSubmit={(e) => { e.preventDefault(); go() }}>
      <h3>Does this Zcash payment belong to that entry?</h3>
      <label>Zcash transaction id <input spellCheck={false} value={tx} onChange={(e) => { setTx(e.target.value); setAnswer(null) }} /></label>
      <label>Its secret <input spellCheck={false} value={secret} onChange={(e) => { setSecret(e.target.value); setAnswer(null) }} /></label>
      <button>Check on BNB testnet</button>
      {answer && <p className={answer.good ? 'said' : 'said bad'} role="status">{answer.words}</p>}
    </form>
  )
}
