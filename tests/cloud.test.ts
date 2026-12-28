import test from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { once } from 'node:events'
import { request as httpRequest } from 'node:http'
import { existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createApi, rateGate } from '../server/api.ts'
import { cloudCommand, runChild } from '../server/launch.ts'
import { ready } from '../server/engine.ts'
import { checkRelease, limits, previewDeadline } from '../shared/cloud.ts'
import { analyze, observedOutput, type Experiment } from '../shared/data.ts'

const origin = 'https://example.github.io'
test('Temporary container URLs require an absolute cutoff and fail closed after expiry', () => {
  const url = 'https://preview-example.b4a.run'
  const time = Date.now()
  const until = new Date(time + 30 * 60_000).toISOString()
  checkRelease()
  checkRelease('https://example.onrender.com')
  checkRelease(url, until)
  assert.equal(previewDeadline(url, until, time), Date.parse(until))
  assert.equal(previewDeadline(url, until, Date.parse(until)), 0)
  assert.throws(() => checkRelease(url))
  assert.throws(() => checkRelease(url, new Date(time - 1000).toISOString()))
  assert.throws(() => checkRelease(url, new Date(time + 7_200_000).toISOString()))
  for (const bad of ['', url + '/', url + '.example.com', 'http://app.b4a.run', 'https://other.com'])
    assert.throws(() => checkRelease(bad, until))
})
const request = {
  width: 17,
  height: 13,
  configs: [
    { kind: 'seq', workers: 1 },
    { kind: 'omp', workers: 2 },
    { kind: 'mpi', workers: 2 },
  ],
}
const data = Uint8Array.from({ length: 221 }, (_, i) => (i * 131) % 256)
async function serve(api: ReturnType<typeof createApi>, check: (url: string) => Promise<void>) {
  api.server.listen(0, '127.0.0.1')
  await once(api.server, 'listening')
  const port = (api.server.address() as AddressInfo).port
  try {
    await check('http://127.0.0.1:' + port + '/v1/')
  } finally {
    api.cancel()
    api.server.closeAllConnections()
    api.server.close()
  }
}
function post(
  url: string,
  payload: unknown = request,
  headers: Record<string, string> = {},
  signal?: AbortSignal,
  body = data,
) {
  return fetch(url + 'run', {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/octet-stream',
      'X-Experiment': JSON.stringify(payload),
      ...headers,
    },
    body,
    signal,
  })
}

test('Exact origin, preflight, raw byte and configuration validation', async () => {
  assert.throws(() => createApi(['*']))
  assert.throws(() => createApi(['http://example.com']))
  await serve(
    createApi(
      [origin],
      async () => {
        throw Error('unexpected')
      },
      () => true,
    ),
    async (url) => {
      assert.equal((await fetch(url + 'health')).status, 200)
      const pre = await fetch(url + 'run', { method: 'OPTIONS', headers: { Origin: origin } })
      assert.equal(pre.status, 204)
      assert.equal(pre.headers.get('access-control-allow-origin'), origin)
      assert.equal((await post(url, request, { Origin: origin + '.example.com' })).status, 403)
      assert.equal((await post(url, request, { 'Content-Type': 'image/png' })).status, 415)
      assert.equal((await post(url, { ...request, width: 19 })).status, 400)
      assert.equal((await post(url, { ...request, configs: [{ kind: 'mpi', workers: 3 }] })).status, 400)
      assert.equal(
        (await post(url, { ...request, configs: [request.configs[0], request.configs[0]] })).status,
        400,
      )
      assert.equal((await post(url, { ...request, name: 'upload.png' })).status, 400)
      const blocked = await post(url, request, { 'X-Forwarded-For': '198.51.100.1' })
      assert.equal(blocked.status, 429)
      assert.ok(Number(blocked.headers.get('retry-after')) > 0)
    },
  )
})

test('Reject oversized images, invalid dimensions, nonnumeric workers and unknown settings', async () => {
  await serve(
    createApi([origin], undefined, () => true),
    async (url) => {
      // A rejected body can reset a client still writing it. Verify rejection on headers alone.
      const oversized = httpRequest(url + 'run', {
        method: 'POST',
        headers: {
          Origin: origin,
          'Content-Type': 'application/octet-stream',
          'Content-Length': limits.maxPixels + 1,
          'X-Experiment': JSON.stringify(request),
        },
      })
      oversized.flushHeaders()
      const [response] = await once(oversized, 'response')
      assert.equal(response.statusCode, 413)
      response.resume()
      assert.equal((await post(url, { ...request, width: 0 })).status, 400)
      assert.equal(
        (await post(url, { ...request, configs: [{ kind: 'omp', workers: '2' }] })).status,
        400,
      )
      assert.equal(
        (await post(url, { ...request, configs: [{ kind: 'other', workers: 1 }] })).status,
        400,
      )
      assert.equal((await post(url, { ...request, repeats: 500 })).status, 400)
    },
  )
})
test('Rate windows bound global traffic from different peers', () => {
  const accept = rateGate()
  for (let i = 0; i < limits.perMinute; i++) assert.equal(accept('peer' + i, 0), 0)
  assert.equal(accept('new', 1), 60)
  for (let i = limits.perMinute; i < limits.perHour; i++)
    assert.equal(accept('peer' + i, Math.floor(i / limits.perMinute) * 60000), 0)
  assert.equal(accept('new', 300000), 3300)
  assert.equal(accept('new', 3600000), 0)
})

test(
  'A stalled upload times out before execution and releases the slot',
  { timeout: limits.uploadMs + 6000 },
  async () => {
    let calls = 0
    const service = createApi(
      [origin],
      async () => {
        calls++
        throw Error('test')
      },
      () => true,
    )
    await serve(service, async (url) => {
      const req = httpRequest(url + 'run', {
        method: 'POST',
        headers: {
          Origin: origin,
          'Content-Type': 'application/octet-stream',
          'Content-Length': data.length,
          'X-Experiment': JSON.stringify(request),
        },
      })
      req.write(data.subarray(0, 1))
      const [response] = await once(req, 'response')
      response.resume()
      assert.equal(response.statusCode, 504)
      assert.equal(calls, 0)
      assert.equal((await post(url)).status, 503)
      assert.equal(calls, 1)
    })
  },
)

test('One active job, disconnect cancellation and safe error response', async () => {
  function deferred() {
    let resolve!: () => void
    const promise = new Promise<void>((done) => {
      resolve = done
    })
    return { promise, resolve }
  }
  const started = deferred(),
    aborted = deferred()
  let calls = 0
  const service = createApi(
    [origin],
    async (_n, _b, _w, _h, _c, _r, _warmup, signal) => {
      if (++calls === 1) {
        started.resolve()
        await once(signal!, 'abort')
        aborted.resolve()
      }
      throw Error('private job details')
    },
    () => true,
  )
  await serve(service, async (url) => {
    const controller = new AbortController()
    const pending = post(url, request, {}, controller.signal).catch(() => null)
    await started.promise
    assert.equal((await post(url)).status, 503)
    controller.abort()
    await Promise.all([pending, aborted.promise])
    const res = await post(url)
    assert.equal(res.status, 503)
    assert.doesNotMatch(await res.text(), /private job details/)
  })
})
test('Only local Open MPI ranks, no shell, bounded child lifetime', { timeout: 5000 }, async () => {
  const mpi = cloudCommand('/app/ip_trace', ['mpi'], 2, true)
  assert.equal(mpi.command, '/usr/bin/mpiexec')
  assert.ok(mpi.args.includes('localhost:2'))
  await assert.rejects(
    runChild(
      process.execPath,
      ['-e', 'setTimeout(()=>{},30000)'],
      0,
      process.cwd(),
      AbortSignal.timeout(250),
    ),
    { name: 'TimeoutError' },
  )
})

test(
  'Native API, real sequential + OpenMP + MPI, traces, pixel identity and cleanup',
  { skip: !ready(true) && process.env.NODE_ENV !== 'production', timeout: 40000 },
  async () => {
    assert.ok(ready(true))
    const dir = process.platform === 'win32' ? 'build/jobs' : tmpdir()
    const jobs = () =>
      existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith('ip-cloud-job-')) : []
    const existing = jobs()
    await serve(createApi([origin]), async (url) => {
      const res = await post(url)
      const result = (await res.json()) as Experiment
      assert.equal(res.status, 200, JSON.stringify(result).slice(0, 90))
      assert.equal(result.execution, 'cloud')
      assert.equal(result.rows.length, 3)
      const expected = analyze(data).out
      for (const [i, row] of result.rows.entries()) {
        assert.equal(row.actual, request.configs[i].workers)
        assert.equal(row.lanes.length, row.actual)
        assert.equal(row.samples.length, limits.trials)
        assert.deepEqual(observedOutput(data, row), expected)
        assert.equal(row.mismatches, 0)
      }
      assert.deepEqual(
        jobs().filter((f) => !existing.includes(f)),
        [],
      )
    })
  },
)

test(
  'Largest accepted image runs all three kernels under the public limits',
  { skip: !ready(true) && process.env.NODE_ENV !== 'production', timeout: 40000 },
  async () => {
    const pixels = Uint8Array.from({ length: limits.maxPixels }, (_, i) => (i + 10) % 256)
    const expected = analyze(pixels).out
    await serve(createApi([origin]), async (url) => {
      const res = await post(url, { ...request, width: 2048, height: 1024 }, {}, undefined, pixels)
      assert.equal(res.status, 200)
      const result = (await res.json()) as Experiment
      assert.equal(result.rows.length, 3)
      for (const row of result.rows) assert.deepEqual(observedOutput(pixels, row), expected)
    })
  },
)
