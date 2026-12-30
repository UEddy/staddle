// Lets a gRPC program (zcash-devtool) reach a Zcash light-wallet server that is only
// reachable over ordinary HTTPS. Listens on localhost and speaks gRPC-web outward,
// the same way a browser wallet does.
import http2 from 'node:http2'

const upstream = (process.env.LIGHTWALLETD ?? 'https://zcash-wallet-grpc-testnet.deltarpc.com').replace(/\/$/, '')
const port = Number(process.env.BRIDGE_PORT ?? 9067)

const server = http2.createServer()
server.on('stream', async (stream, headers) => {
  const path = headers[':path']
  stream.on('error', () => {})
  const abort = new AbortController()
  stream.on('close', () => abort.abort())
  const fail = (code, message) => {
    if (stream.destroyed) return
    if (!stream.headersSent) stream.respond({ ':status': 200, 'content-type': 'application/grpc' }, { waitForTrailers: true })
    stream.once('wantTrailers', () => stream.sendTrailers({ 'grpc-status': String(code), 'grpc-message': encodeURIComponent(message) }))
    stream.end()
  }
  try {
    const parts = []
    for await (const c of stream) parts.push(c)
    const res = await fetch(upstream + path, {
      method: 'POST',
      headers: { 'content-type': 'application/grpc-web+proto', 'x-grpc-web': '1', accept: 'application/grpc-web+proto' },
      body: Buffer.concat(parts),
      signal: abort.signal
    })
    if (!res.ok) return fail(14, `upstream answered ${res.status}`)
    // An error with no body comes back as headers only.
    if (res.headers.get('grpc-status') && res.headers.get('grpc-status') !== '0')
      return fail(res.headers.get('grpc-status'), decodeURIComponent(res.headers.get('grpc-message') ?? ''))
    stream.respond({ ':status': 200, 'content-type': 'application/grpc' }, { waitForTrailers: true })
    let trailers = { 'grpc-status': '2', 'grpc-message': 'upstream closed early' }
    stream.once('wantTrailers', () => stream.sendTrailers(trailers))
    let buf = Buffer.alloc(0)
    for await (const chunk of res.body) {
      buf = buf.length ? Buffer.concat([buf, chunk]) : Buffer.from(chunk)
      const out = []
      while (buf.length >= 5) {
        const len = buf.readUInt32BE(1)
        if (buf.length < 5 + len) break
        const frame = buf.subarray(0, 5 + len)
        buf = buf.subarray(5 + len)
        if (frame[0] & 0x80) {
          trailers = Object.fromEntries(
            frame.subarray(5).toString().split(/\r?\n/).filter(Boolean).map((l) => {
              const i = l.indexOf(':')
              return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()]
            }).filter(([k]) => k === 'grpc-status' || k === 'grpc-message')
          )
        } else out.push(frame)
      }
      if (out.length && !stream.write(Buffer.concat(out))) await new Promise((r) => { stream.once('drain', r); stream.once('close', r) })
    }
    stream.end()
  } catch (e) {
    if (e.name !== 'AbortError') fail(14, String(e.cause?.message ?? e.message))
  }
})
server.listen(port, '127.0.0.1', () => console.log(`bridge on 127.0.0.1:${port} to ${upstream}`))
