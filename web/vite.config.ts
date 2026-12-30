import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Runs the two functions in /api locally, the way the host does. */
const api = (): Plugin => ({
  name: 'api',
  configureServer(server) {
    server.middlewares.use('/api', async (req, res) => {
      const name = (req.url ?? '').split('?')[0].slice(1)
      if (!/^(price|relay)$/.test(name)) return res.writeHead(404).end()
      const parts: Uint8Array[] = []
      for await (const c of req) parts.push(c)
      const body = Buffer.concat(parts).toString()
      const { default: handler } = await import(new URL(`../api/${name}.js`, import.meta.url).href)
      const out = Object.assign(res, {
        status: (n: number) => ((res.statusCode = n), out),
        json: (v: unknown) => (res.setHeader('content-type', 'application/json'), res.end(JSON.stringify(v)))
      }) as any
      await handler(Object.assign(req, { body: body ? JSON.parse(body) : undefined }), out)
    })
  }
})

export default defineConfig({
  plugins: [react(), api()],
  server: { fs: { allow: ['..'] } },
  build: { target: 'es2022' }
})
