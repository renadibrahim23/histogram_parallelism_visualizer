import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import tailwind from '@tailwindcss/vite'
import { experiment, ready } from './server/engine.ts'

export default defineConfig(({ mode }) => ({
  base: process.env.PAGES_BASE || (mode === 'pages' ? '/histogram_parallelism_visualizer/' : './'),
  resolve: {
    alias:
      mode === 'pages' ? [{ find: /^\.\/samples$/, replacement: resolve('web/publicSamples.ts') }] : [],
  },
  plugins: [
    tailwind(),
    {
      name: 'in-parallel-local',
      configureServer(server) {
        if (mode !== 'native') return
        let busy = false
        server.middlewares.use('/api/run', async (req, res) => {
          const send = (status: number, value: unknown) => {
            res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            res.end(JSON.stringify(value))
          }
          if (req.method === 'GET') return send(200, { ready: ready() })
          if (
            req.method !== 'POST' ||
            !req.headers.origin ||
            req.headers.origin !== 'http://' + req.headers.host ||
            !/^127\.0\.0\.1:\d+$/.test(req.headers.host ?? '') ||
            req.headers['content-type'] !== 'application/octet-stream'
          )
            return send(403, { error: 'Local requests only' })
          if (busy) return send(409, { error: 'Another experiment is running' })
          busy = true
          const abort = new AbortController()
          res.once('close', () => {
            if (!res.writableEnded) abort.abort()
          })
          try {
            const { width, height, name, configs, repeats, warmup } = JSON.parse(
              decodeURIComponent(String(req.headers['x-experiment'])),
            )
            const data: Buffer[] = []
            let size = 0
            for await (const chunk of req) {
              size += chunk.length
              if (size > 16777216) throw Error('Image too large')
              data.push(chunk)
            }
            send(
              200,
              await experiment(
                name,
                Buffer.concat(data),
                width,
                height,
                configs,
                repeats,
                warmup,
                abort.signal,
              ),
            )
          } catch (e) {
            send(400, { error: e instanceof Error ? e.message : 'Runner failed' })
          } finally {
            busy = false
          }
        })
      },
    },
  ],
  server: {
    watch: { ignored: ['**/build/**', '**/.cache/**', '**/dist/**'] },
    cors: false,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.cache/**', '**/build/**'] },
  },
  build: { outDir: 'dist', assetsInlineLimit: 0 },
}))
