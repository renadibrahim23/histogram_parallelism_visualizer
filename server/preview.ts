// Local two-origin preview. The Vite server and API only listen on loopback.
import { once } from 'node:events'
import { createServer } from 'vite'
import { createApi } from './api.ts'
import { ready } from './engine.ts'

if (!ready(true))
  throw Error('Run npm run native to build the C++ runners before starting the hybrid preview.')

const host = '127.0.0.1'
const port = 5174
const api = createApi(['http://' + host + ':' + port])
api.server.listen(0, host)
await once(api.server, 'listening')
try {
  const address = api.server.address()
  if (!address || typeof address === 'string') throw Error('Missing local HTTP port')
  process.env.VITE_NATIVE_API_ORIGIN = 'http://' + host + ':' + address.port
  const frontend = await createServer({
    cacheDir: '.cache/hybrid-vite',
    server: { host, port, strictPort: true },
  })
  await frontend.listen()
  frontend.printUrls()
  console.log('Select Enable live C++ to connect to', process.env.VITE_NATIVE_API_ORIGIN)
  await once(frontend.httpServer!, 'close')
} finally {
  api.cancel()
  api.server.close()
  api.server.closeAllConnections()
}
