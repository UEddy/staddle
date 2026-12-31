// The whole site from one small server: the built app, its two functions, and /status,
// which shows public addresses, the last setup and whether the desk is awake. Caddy stands in front.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import price from '../api/price.js'
import relay from '../api/relay.js'

const root = path.resolve(import.meta.dirname, '../web/dist')
const shown = process.env.PUBLIC_DIR ?? '/var/lib/staddle-public'
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' }

/** So many calls a minute from one address, and so many from everyone together. */
function limiter(each, all) {
  let counts = new Map(), total = 0
  setInterval(() => { counts = new Map(); total = 0 }, 60_000).unref()
  return (who) => {
    const n = (counts.get(who) ?? 0) + 1
    counts.set(who, n)
    return n <= each && ++total <= all
  }
}
const mayAsk = limiter(60, 1200), mayRelay = limiter(6, 30)

const text = (f) => { try { return fs.readFileSync(path.join(shown, f), 'utf8').trim() } catch { return null } }
const json = (f) => { try { return JSON.parse(text(f)) } catch { return null } }
/** One question to the market at a time, and its answer kept for five seconds. */
let kept = { until: 0, answer: null }
function askPrice() {
  if (Date.now() > kept.until) {
    kept = { until: Date.now() + 5000, answer: new Promise((done) => {
      const out = { code: 200, setHeader() {}, status(n) { this.code = n; return this }, json(v) { done([this.code, v]) } }
      price({}, out)
    }) }
  }
  return kept.answer
}

const server = http.createServer(async (req, res) => {
  const send = (code, v) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)) }
  // Only Caddy can reach this port, and it writes the last entry itself.
  const who = String(req.headers['x-forwarded-for'] ?? '').split(',').pop().trim() || req.socket.remoteAddress
  try {
    const url = new URL(req.url, 'http://x').pathname
    if (url === '/status') return send(200, { ...json('public.json'), zcash: text('zcash'), commit: text('commit'), desk: json('pulse.json') })
    if (url === '/status/setup') { res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); return res.end(text('setup.txt') ?? '') }
    if (url === '/api/price') return mayAsk(who) ? send(...await askPrice()) : send(429, { error: 'Too many requests. Wait a minute.' })
    if (url === '/api/relay') {
      if (req.method !== 'POST') return send(405, { error: 'POST only' })
      if (!mayRelay(who)) return send(429, { error: 'Too many requests. Wait a minute and try again.' })
      let body = ''
      for await (const c of req) if ((body += c).length > 4096) return send(413, { error: 'The request is too large.' })
      try { body = JSON.parse(body) } catch { return send(400, { error: 'The request is incomplete.' }) }
      return await relay({ method: 'POST', body }, { status(n) { this.code = n; return this }, json(v) { send(this.code, v) } })
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'GET only' })
    let file = path.join(root, path.normalize(decodeURIComponent(url)))
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      if (url !== '/') { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found') }
      file = path.join(root, 'index.html')
    }
    res.writeHead(200, {
      'content-type': types[path.extname(file)] ?? 'application/octet-stream',
      'cache-control': url.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
    })
    if (req.method === 'HEAD') return res.end()
    fs.createReadStream(file).pipe(res)
  } catch (e) {
    console.error(e)
    if (!res.headersSent) send(500, { error: 'Something went wrong. Try again.' })
  }
})
server.requestTimeout = 15_000
server.listen(Number(process.env.PORT ?? 8080), '127.0.0.1', () => console.log('serving'))
