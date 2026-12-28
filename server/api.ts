import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { limits, safeOrigin, validShape, type RequestConfig } from '../shared/cloud.ts'
import { experiment, ready } from './engine.ts'

class Problem extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
function exactKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((k) => Object.hasOwn(value, k))
  )
}
function parse(req: IncomingMessage) {
  const h = req.headers
  if (h['content-type'] !== 'application/octet-stream' || h['content-encoding'])
    throw new Problem(415, 'Expected raw 8-bit grayscale pixels')
  if (h['transfer-encoding'] || !h['content-length']) throw new Problem(411, 'Content-Length required')
  const length = Number(h['content-length'])
  if (length > limits.maxPixels) throw new Problem(413, 'Image exceeds pixel budget')
  const header = h['x-experiment']
  if (typeof header !== 'string' || header.length > 512)
    throw new Problem(400, 'Invalid experiment header')
  let payload: unknown
  try {
    payload = JSON.parse(header)
  } catch {
    throw new Problem(400, 'Invalid experiment header')
  }
  if (!exactKeys(payload, ['width', 'height', 'configs'])) throw new Problem(400, 'Invalid fields')
  const { width, height, configs } = payload
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !validShape(width, height) ||
    width * height !== length
  )
    throw new Problem(400, 'Invalid grayscale dimensions or byte count')
  if (!Array.isArray(configs) || configs.length < 1 || configs.length > 3)
    throw new Problem(400, 'Choose one to three implementations')
  const selected = new Set<string>()
  const jobs: RequestConfig[] = configs.map((c: unknown) => {
    if (!exactKeys(c, ['kind', 'workers'])) throw new Problem(400, 'Invalid configuration fields')
    const { kind, workers } = c
    if (
      (kind !== 'seq' && kind !== 'omp' && kind !== 'mpi') ||
      selected.has(kind) ||
      typeof workers !== 'number' ||
      !Number.isInteger(workers) ||
      workers < 1 ||
      workers > (kind === 'seq' ? 1 : limits.maxWorkers)
    )
      throw new Problem(400, 'Invalid or duplicate implementation')
    selected.add(kind)
    return { kind, workers }
  })
  return { width, height, jobs, length }
}

// One replica. Never trust client-supplied Forwarded or X-Forwarded-For.
// Behind a proxy, its callers can share the conservative per-socket-address quota.
export function rateGate() {
  const recent = new Map<string, number[]>()
  let global: number[] = []
  return (peer: string, now = Date.now()) => {
    global = global.filter((t) => now - t < 3600000)
    for (const [key, times] of recent) if (now - times[times.length - 1] >= 60000) recent.delete(key)
    const times = (recent.get(peer) ?? []).filter((t) => now - t < 60000)
    const wait = Math.max(
      global.length >= limits.perHour ? global[0] + 3600000 - now : 0,
      global.length >= limits.perMinute ? global[global.length - limits.perMinute] + 60000 - now : 0,
      times.length >= limits.perPeer ? times[0] + 60000 - now : 0,
    )
    if (wait > 0) return Math.ceil(wait / 1000)
    global.push(now)
    recent.set(peer, [...times, now])
    return 0
  }
}

function receive(req: IncomingMessage, length: number, signal: AbortSignal) {
  return new Promise<Buffer>((resolve, reject) => {
    const pixels = Buffer.alloc(length)
    let pos = 0
    const cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
    req.on('error', reject)
    req.on('data', (chunk: Buffer) => {
      if (signal.aborted) return
      if (pos + chunk.length > length) {
        reject(new Problem(413, 'Body too large'))
        return
      }
      pos += chunk.copy(pixels, pos)
    })
    req.once('end', () => {
      signal.removeEventListener('abort', cancel)
      if (pos !== length) reject(new Problem(400, 'Incomplete image'))
      else resolve(pixels)
    })
  })
}
export function createApi(origins: string[], execute = experiment, isReady = () => ready(true)) {
  if (!origins.length || !origins.every(safeOrigin))
    throw Error('Set explicit ALLOWED_ORIGINS (HTTPS or loopback)')
  const admit = rateGate()
  let active: AbortController | undefined
  async function handle(req: IncomingMessage, res: ServerResponse) {
    const origin = req.headers.origin
    const allowed = !!origin && origins.includes(origin)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Vary', 'Origin')
    if (allowed) res.setHeader('Access-Control-Allow-Origin', origin)
    function send(status: number, body: unknown) {
      if (res.destroyed || res.writableEnded) return
      if (!req.complete) res.setHeader('Connection', 'close')
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (req.url === '/v1/health' && req.method === 'GET') {
      const ok = isReady()
      return send(ok ? 200 : 503, { ready: ok, version: 1, limits })
    }
    if (req.url !== '/v1/run') return send(404, { error: 'Unknown route' })
    if (!allowed) return send(403, { error: 'Origin not allowed' })
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type, X-Experiment',
        'Access-Control-Max-Age': '600',
      })
      res.end()
      return
    }
    if (req.method !== 'POST') return send(405, { error: 'POST required' })
    const retry = admit(req.socket.remoteAddress ?? 'unknown')
    if (retry) {
      res.setHeader('Retry-After', String(retry))
      return send(429, { error: 'Demo rate limit reached' })
    }
    if (active || !isReady()) {
      res.setHeader('Retry-After', '10')
      return send(503, { error: 'Demo busy or unavailable' })
    }
    const controller = new AbortController()
    const abort = () => controller.abort()
    const signal = controller.signal
    active = controller
    const deadline = (ms: number) =>
      setTimeout(() => controller.abort(new DOMException('Deadline', 'TimeoutError')), ms)
    let timer = deadline(limits.uploadMs)
    req.once('aborted', abort)
    res.once('close', () => {
      if (!res.writableEnded) abort()
    })
    try {
      const { width, height, jobs, length } = parse(req)
      const pixels = await receive(req, length, signal)
      clearTimeout(timer)
      signal.throwIfAborted()
      timer = deadline(limits.jobMs)
      const data = await execute(
        'grayscale.pgm',
        pixels,
        width,
        height,
        jobs,
        limits.trials,
        limits.warmup,
        signal,
        true,
      )
      signal.throwIfAborted()
      send(200, data)
    } catch (error) {
      if (error instanceof Problem) send(error.status, { error: error.message })
      else if (error instanceof Error && error.name === 'TimeoutError')
        send(504, { error: 'Execution or upload deadline exceeded' })
      else send(503, { error: 'Native execution unavailable' })
    } finally {
      clearTimeout(timer)
      active = undefined
    }
  }

  const server = createServer(
    {
      maxHeaderSize: 8192,
      headersTimeout: 6000,
      requestTimeout: 12000,
      connectionsCheckingInterval: 1000,
      keepAliveTimeout: 3000,
    },
    (req, res) => {
      void handle(req, res).catch(() => res.destroy())
    },
  )
  server.maxConnections = 24
  server.maxRequestsPerSocket = 24
  server.setTimeout(38_000)
  return { server, cancel: () => active?.abort() }
}
