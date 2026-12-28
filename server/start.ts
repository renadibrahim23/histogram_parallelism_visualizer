import { createApi } from './api.ts'
import { ready } from './engine.ts'
const port = Number(process.env.PORT || 10000)
if (!ready(true)) throw Error('Build ip_run and ip_trace in Release mode first')
const origins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean)
const { server, cancel } = createApi(origins)
// Only the container entry point binds the service publicly.
server.listen(port, process.env.HOST || '127.0.0.1', () =>
  console.log('Native demo listening on port', port),
)
function stop() {
  server.close()
  cancel()
  server.closeAllConnections()
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
