import { useCallback, useEffect, useState } from 'react'
import { createWalletClient, custom, parseUnits, type Address, type EIP1193Provider, type Hash } from 'viem'
import { bscTestnet } from 'viem/chains'
import { at, client, dollarAbi, getPrice, staddleAbi, usd, wad } from './chain'
import { explain } from './noir'

declare global { interface Window { ethereum?: EIP1193Provider } }

interface State { value: number; cash: number; used: number; rate: number; room: number; mine: number; shares: bigint; dollars: bigint; tapped: boolean }

export function Pool() {
  const [me, setMe] = useState<Address | null>(null)
  const [s, setS] = useState<State | null>(null)
  const [amount, setAmount] = useState('1000')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const price = parseUnits((await getPrice()).dollars, 18)
    const read = <T,>(functionName: string, args: unknown[] = []) => client.readContract({ address: at.staddle, abi: staddleAbi, functionName, args } as any) as Promise<T>
    const [value, cash, entry, rate, room, supply] = await Promise.all([read<bigint>('poolValue', [price]), read<bigint>('poolCash'), read<bigint>('totalEntry'), read<bigint>('rate'), read<bigint>('room'), read<bigint>('totalSupply')])
    let shares = 0n, dollars = 0n, last = 0n
    if (me) [shares, dollars, last] = await Promise.all([
      read<bigint>('balanceOf', [me]),
      client.readContract({ address: at.dollar, abi: dollarAbi, functionName: 'balanceOf', args: [me] }),
      client.readContract({ address: at.dollar, abi: dollarAbi, functionName: 'lastTap', args: [me] })
    ])
    setS({ value: wad(value), cash: wad(cash), used: cash ? wad(entry) / wad(cash) : 0, rate: wad(rate), room: wad(room), mine: wad((shares * (value + 1n)) / (supply + 10n ** 6n)), shares, dollars, tapped: Date.now() / 1000 < Number(last) + 86_400 })
  }, [me])
  useEffect(() => {
    const go = () => refresh().catch((e) => setError(explain(e)))
    go(); const t = setInterval(go, 20_000); return () => clearInterval(t)
  }, [refresh])

  const act = (words: string, f: (w: ReturnType<typeof writer>, me: Address) => Promise<void>) => async () => {
    setError(null); setBusy(words)
    try {
      if (!window.ethereum) throw new Error('This needs a browser wallet that can use BNB testnet, such as Noir or MetaMask.')
      const w = writer(window.ethereum)
      const [who] = await w.requestAddresses()
      if ((await w.getChainId()) !== at.chainId) await w.switchChain({ id: at.chainId }).catch(() => w.addChain({ chain: bscTestnet }))
      setMe(who); await f(w, who); await refresh()
    } catch (e) { setError(friendly(e)) } finally { setBusy(null) }
  }
  const sure = async (hash: Hash) => { if ((await client.waitForTransactionReceipt({ hash })).status !== 'success') throw new Error('BNB testnet refused that. Nothing changed.') }

  const tap = act('Fetching test dollars…', async (w, account) => sure(await w.writeContract({ account, chain: bscTestnet, address: at.dollar, abi: dollarAbi, functionName: 'tap' })))
  const supply = act('Adding to the pool…', async (w, account) => {
    const n = parseUnits(amount, 18)
    if (n <= 0n) throw new Error('Type how many dollars to add.')
    if ((await client.readContract({ address: at.dollar, abi: dollarAbi, functionName: 'balanceOf', args: [account] })) < n) throw new Error('You have fewer test dollars than that. Get some first.')
    if ((await client.readContract({ address: at.dollar, abi: dollarAbi, functionName: 'allowance', args: [account, at.staddle] })) < n)
      await sure(await w.writeContract({ account, chain: bscTestnet, address: at.dollar, abi: dollarAbi, functionName: 'approve', args: [at.staddle, n] }))
    const { update } = await getPrice()
    await sure(await w.writeContract({ account, chain: bscTestnet, address: at.staddle, abi: staddleAbi, functionName: 'supply', args: [n, update] }))
  })
  const withdraw = act('Taking it out…', async (w, account) => {
    if (!s) return
    const { update } = await getPrice()
    await client.simulateContract({ account, address: at.staddle, abi: staddleAbi, functionName: 'withdraw', args: [s.shares, update] })
    await sure(await w.writeContract({ account, chain: bscTestnet, address: at.staddle, abi: staddleAbi, functionName: 'withdraw', args: [s.shares, update] }))
  })

  return (
    <main className="work">
      <section>
        <h1>Take the other side</h1>
        <p className="lead">Somebody has to want what holders give up. Put dollars here and they move with the price of ZEC on whatever share of the pool is in use, up and down. Holders pay you for carrying it.</p>
        {s ? (
          <>
            <dl className="facts">
              <div><dt>In the pool</dt><dd>{usd(s.value)}</dd></div>
              <div><dt>In use</dt><dd>{(s.used * 100).toFixed(1)}%</dd></div>
              <div><dt>Holders pay</dt><dd>{(s.rate * 100).toFixed(2)}% a year</dd></div>
            </dl>
            {me && <p className="lead">Your share is worth <b>{usd(s.mine)}</b>. You have {usd(wad(s.dollars))} in test dollars.</p>}
          </>
        ) : <p role="status">Reading the pool…</p>}
        <div className="row">
          <label>Dollars to add <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} /></label>
          <button onClick={supply} disabled={!!busy}>{busy ?? 'Add to the pool'}</button>
        </div>
        <div className="row">
          <button className="quiet" onClick={tap} disabled={!!busy || s?.tapped}>{s?.tapped ? 'Test dollars taken today' : 'Get 10,000 test dollars'}</button>
          {s && s.shares > 0n && <button className="quiet" onClick={withdraw} disabled={!!busy}>Take all of mine out</button>}
        </div>
        {error && <p className="said bad" role="alert">{error}</p>}
        <p className="note">The rate rises in a straight line from nothing, when the pool is idle, to 10% a year when all of it is in use. Dollars that cover an open bet can’t leave until it closes. The pool can lose up to what ZEC loses, and never more than is in it. This side needs a wallet with a little test BNB for gas.</p>
      </section>
    </main>
  )
}
const writer = (p: EIP1193Provider) => createWalletClient({ chain: bscTestnet, transport: custom(p) })
const friendly = (e: unknown) => {
  const m = String((e as Error)?.message ?? e)
  if (/PoolInUse/.test(m)) return 'Those dollars are covering open bets, so they can’t leave yet. Take out less, or wait for a holder to switch off.'
  if (/StalePrice/.test(m)) return 'The price went out of date while you were approving. Try again.'
  if (/reject|denied/i.test(m)) return 'You cancelled in your wallet. Nothing was sent.'
  if (/insufficient funds|gas/i.test(m)) return 'This wallet has no test BNB for gas. Get a little from a BNB testnet faucet first.'
  return m.split('\n')[0]
}
