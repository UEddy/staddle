// What anyone may see of the server: how its last setup went, and whether the desk is
// awake. Nothing here comes from a visitor, and there is nothing to press.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const dir = process.env.PUBLIC_DIR ?? '/var/lib/staddle-public'
const files = { '/': 'pulse.json', '/setup': 'setup.txt', '/desk': 'desk.json', '/zcash': 'zcash.txt', '/version': 'commit' }

const server = http.createServer((req, res) => {
  const f = files[req.url]
  const words = f && fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : null
  res.writeHead(words === null ? 404 : 200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
  res.end(words ?? 'Nothing here yet')
})
server.requestTimeout = 10_000
server.maxConnections = 50
server.listen(Number(process.env.PORT ?? 80))
