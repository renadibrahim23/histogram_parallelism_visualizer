// Exercise a disposable Pages preview or the verified production deployment.
const { chromium } = require('playwright')
const { once } = require('node:events')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')

// Keep the client and reference output outside the server's memory cgroup.
async function checkLargestUpload(endpoint, origin) {
  const { analyze, observedOutput } = await import('../shared/data.ts')
  const { limits } = await import('../shared/cloud.ts')
  const width = 2048, height = 1024
  assert.equal(width * height, limits.maxPixels)
  const pixels = Uint8Array.from({ length: width * height }, (_, i) => (i * 131 + (i >> 11)) % 256)
  const expected = analyze(pixels).out
  const configs = [
    { kind: 'seq', workers: 1 },
    { kind: 'omp', workers: 2 },
    { kind: 'mpi', workers: 2 },
  ]
  const response = await fetch(endpoint + '/v1/run', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(40000),
    headers: {
      Origin: origin,
      'Content-Type': 'application/octet-stream',
      'X-Experiment': JSON.stringify({ width, height, configs }),
    },
    body: pixels,
  })
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.equal(result.execution, 'cloud')
  assert.equal(result.rows.length, configs.length)
  for (const [i, row] of result.rows.entries()) {
    assert.equal(row.kind, configs[i].kind)
    assert.equal(row.actual, configs[i].workers)
    assert.equal(row.lanes.length, row.actual)
    assert.equal(row.samples.length, limits.trials)
    assert.ok(row.samples.every(ms => Number.isFinite(ms) && ms > 0))
    assert.equal(row.mismatches, 0)
    assert.deepEqual(observedOutput(pixels, row), expected)
    console.log('PASS:', row.kind, row.actual, 'worker(s),', pixels.length, 'pixels, zero mismatches')
  }
}

async function check() {
  const { createApi } = await import('../server/api.ts')
  const host = '127.0.0.1'
  const port = 4193
  const production = process.argv.includes('--production')
  const staticPreview = !production && process.argv.includes('--static-preview')
  const site = production ? new URL(process.env.PAGES_URL) : new URL('http://' + host + ':' + port)
  if (production)
    assert.equal(site.href, 'https://renadibrahim23.github.io/histogram_parallelism_visualizer/')
  const api =
    production || staticPreview || process.argv.includes('--external-local')
      ? null
      : createApi(['http://' + host + ':' + port])
  if (api) {
    api.server.listen(0, host)
    await once(api.server, 'listening')
  }
  const endpoint = production
    ? process.env.VITE_NATIVE_API_ORIGIN
    : staticPreview
      ? ''
      : 'http://' + host + ':' + (api ? api.server.address().port : 10000)
  if (production) {
    const { checkRelease } = await import('../shared/cloud.ts')
    checkRelease(endpoint, process.env.VITE_NATIVE_API_EXPIRES_AT)
  }
  const outDir = path.resolve('build/hybrid')
  const shots = path.resolve('build/hybrid-ui')
  fs.mkdirSync(shots, { recursive: true })
  let browser, preview
  try {
    if (!production && !api && endpoint) await checkLargestUpload(endpoint, site.origin)
    if (!production) {
      const vite = await import('vite')
      process.env.VITE_NATIVE_API_ORIGIN = endpoint
      const opts = { mode: 'pages', build: { outDir }, logLevel: 'error' }
      await vite.build(opts)
      preview = await vite.preview({ ...opts, preview: { host, port, strictPort: true } })
    }
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true })
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
    page.setDefaultTimeout(12000)
    const errors = [],
      requests = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (req) => {
      if (endpoint && req.url().startsWith(endpoint)) requests.push(req)
    })
    const btn = (name) => page.getByRole('button', { name, exact: true }).first()
    const click = (name) => btn(name).click()
    const tab = (name) => page.locator('nav').getByRole('button', { name, exact: true }).click()
    const upload = () => page.locator('input[type=file]').setInputFiles('Data/Input/clock_motion.png')
    const shot = async (name) => {
      await page.waitForTimeout(320)
      await page.screenshot({ path: path.join(shots, name + '.png') })
    }
    await page.goto(production ? site.href : preview.resolvedUrls.local[0], { timeout: 60000 })
    await page.locator('.filename').filter({ hasText: 'camera.png' }).waitFor()
    await upload()
    await page.locator('.filename').filter({ hasText: 'clock_motion.png' }).waitFor()
    assert.equal(requests.length, 0)
    if (!endpoint) {
      assert.equal(await btn('Enable live C++').count(), 0)
      await page.locator('footer').filter({ hasText: 'walkthrough' }).waitFor()
      await page.reload()
      await tab('Compare')
      await page.getByText('All outputs identical').waitFor()
      assert.deepEqual(errors, [])
      console.log('PASS: static Pages upload, walkthrough and recorded comparison')
      return
    }
    if (production) {
      // A free instance may need a cold start. Only the health endpoint is retried.
      const deadline = AbortSignal.timeout(110000)
      for (;;) {
        deadline.throwIfAborted()
        const info = await fetch(endpoint + '/v1/health', { redirect: 'error', signal: deadline })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
        if (info?.ready && info.version === 1) break
        await new Promise((resolve) => setTimeout(resolve, 5000))
      }
    }
    await click('Enable live C++')
    await btn('Run on server').waitFor()
    assert.equal(requests.filter((r) => r.method() === 'POST').length, 0)
    await tab('Compare')
    await page.getByLabel('Thread count').selectOption('2')
    await page.getByLabel('Process count').selectOption('2')
    const reply = page.waitForResponse(
      (r) => r.url() === endpoint + '/v1/run' && r.request().method() === 'POST',
      { timeout: 42000 },
    )
    await click('Run on server')
    const res = await reply
    assert.equal(res.status(), 200)
    const results = await res.json()
    const request = res.request()
    assert.equal(results.execution, 'cloud')
    assert.equal(results.rows.length, 3)
    assert.deepEqual(
      results.rows.map((r) => r.actual),
      [1, 2, 2],
    )
    assert.equal(request.postDataBuffer().length, results.rows[0].width * results.rows[0].height)
    assert.ok(!JSON.stringify(request.headers()).includes('clock_motion.png'))
    assert.deepEqual(
      results.rows.map((r) => r.kind),
      ['seq', 'omp', 'mpi'],
    )
    assert.ok(
      results.rows.every(
        (r) => r.mismatches === 0 && r.lanes.length === r.actual && r.samples.length === 3,
      ),
    )
    if (production || (process.platform === 'linux' && !api)) {
      assert.match(results.platform, /^Linux /)
      assert.match(results.rows[2].runtime, /Open MPI/)
    }
    await page.getByText('All outputs identical').waitFor()
    await shot('compare')
    assert.equal(await page.locator('.fastest').count(), 0)
    await tab('Benchmarks')
    assert.equal(await page.locator('.plot').count(), 0)
    assert.equal(await page.getByLabel('Thread count').locator('option').count(), 2)
    assert.equal(await page.getByLabel('Process count').locator('option').count(), 2)
    await page.getByText('Kernel time only', { exact: false }).waitFor()
    await shot('timings')
    await tab('Workspace')
    await page.getByLabel('Implementation', { exact: true }).selectOption('mpi')
    await page.getByText('Live native C++', { exact: true }).waitFor()
    await shot('workspace')
    assert.deepEqual(errors, [])
    await page.route(endpoint + '/v1/run', (route) =>
      route.fulfill({
        status: 503,
        headers: { 'Access-Control-Allow-Origin': site.origin },
        json: { error: 'Busy' },
      }),
    )
    await click('Run on server')
    await btn('Enable live C++').waitFor()
    await page.locator('footer').filter({ hasText: 'walkthrough' }).waitFor()
    assert.equal(await page.getByLabel('Implementation', { exact: true }).inputValue(), 'seq')
    assert.equal(await page.locator('.filename').textContent(), 'clock_motion.png')
    await page.reload()
    await page.locator('.filename').filter({ hasText: 'camera.png' }).waitFor()
    await page.route(endpoint + '/v1/health', (route) => route.abort())
    await click('Enable live C++')
    await page.getByRole('alert').filter({ hasText: 'waking up' }).waitFor()
    await tab('Compare')
    await page.getByText('All outputs identical').waitFor()
    assert.equal(requests.filter((r) => r.method() === 'POST').length, 2)
    assert.deepEqual(errors, [])
    console.log('PASS: Pages upload, real cross-origin execution, timings, sleep and busy fallback')
  } finally {
    await browser?.close()
    await preview?.close()
    api?.cancel()
    api?.server.closeAllConnections()
    api?.server.close()
  }
}
check().catch((e) => {
  console.error(e)
  process.exit(1)
})
