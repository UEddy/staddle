import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/grenze-gotisch'
import '@fontsource-variable/grenze'
import '@fontsource-variable/schibsted-grotesk'
import './style.css'
import { Home } from './home'
import { Hold } from './hold'
import { Pool } from './pool'
import { Proof } from './proof'
import { network } from './chain'

const pages = { hold: Hold, pool: Pool, proof: Proof } as const
const where = () => location.hash.slice(1) as keyof typeof pages

function App() {
  const [page, setPage] = useState(where)
  useEffect(() => {
    const go = () => { setPage(where()); scrollTo(0, 0) }
    addEventListener('hashchange', go)
    return () => removeEventListener('hashchange', go)
  }, [])
  const Page = pages[page] ?? Home
  const link = (to: string, words: string) => <a href={`#${to}`} aria-current={page === to ? 'page' : undefined}>{words}</a>
  return (
    <>
      <header className={Page === Home ? 'top on-sky' : 'top'}>
        <a className="mark" href="#">Staddle</a>
        <nav>{link('hold', 'Hold')}{link('pool', 'Pool')}{link('proof', 'Proof')}<a href={network.code}>Code</a></nav>
      </header>
      <p className="testnets">Test networks only. No real money moves here.</p>
      <Page />
      <footer>
        <p>A staddle is the mushroom of stone that English farmers set under a barn, so that damp ground and rats never reached the grain.</p>
      </footer>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
