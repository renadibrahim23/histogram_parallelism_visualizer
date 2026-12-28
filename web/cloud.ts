import { limits, previewDeadline, safeOrigin, validShape, type RequestConfig } from '../shared/cloud.ts'
import type { Experiment } from '../shared/data.ts'
import type { Picture } from './images'

const endpoint = import.meta.env.VITE_NATIVE_API_ORIGIN?.trim() || ''
export const expiresAt = previewDeadline(endpoint, import.meta.env.VITE_NATIVE_API_EXPIRES_AT)
export const remote =
  expiresAt && safeOrigin(endpoint) && import.meta.env.MODE !== 'native' ? endpoint : ''
const options = {
  credentials: 'omit',
  referrerPolicy: 'no-referrer',
  redirect: 'error',
  cache: 'no-store',
} as const
export async function probe() {
  if (!remote || Date.now() >= expiresAt) throw Error('Unavailable')
  const res = await fetch(remote + '/v1/health', { ...options, signal: AbortSignal.timeout(4500) })
  if (!res.ok) throw Error('Unavailable')
  const info = await res.json()
  if (Date.now() >= expiresAt || !info.ready || info.version !== 1 || info.limits?.maxWorkers !== limits.maxWorkers)
    throw Error('Incompatible service')
}
export async function remoteRun(
  pic: Picture,
  configs: RequestConfig[],
  signal: AbortSignal,
): Promise<Experiment> {
  if (!remote || Date.now() >= expiresAt || !validShape(pic.width, pic.height))
    throw Error('Invalid image or endpoint')
  const { width, height, pixels } = pic
  const res = await fetch(remote + '/v1/run', {
    ...options,
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Experiment': JSON.stringify({ width, height, configs }),
    },
    body: pixels.slice(),
    signal: AbortSignal.any([signal, AbortSignal.timeout(40_000)]),
  })
  if (!res.ok)
    throw Error(
      res.status === 429
        ? 'Demo rate limit reached.'
        : res.status === 503
          ? 'Live runner is busy or asleep.'
          : 'Cloud request failed.',
    )
  const experiment = (await res.json()) as Experiment
  const hash = await crypto.subtle.digest('SHA-256', pixels.slice())
  const digest = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
  if (
    experiment.version !== 1 ||
    experiment.execution !== 'cloud' ||
    experiment.hash !== digest ||
    experiment.rows.length !== configs.length ||
    experiment.rows.some(
      (row, i) =>
        row.width !== width ||
        row.height !== height ||
        row.kind !== configs[i].kind ||
        row.actual !== configs[i].workers ||
        row.workers !== row.actual ||
        row.lanes.length !== row.actual ||
        row.mismatches !== 0 ||
        row.samples.length !== limits.trials ||
        row.samples.some((t) => !Number.isFinite(t) || t <= 0) ||
        row.output.length !== 256 ||
        row.outputBytes !== undefined ||
        pixels.some((v, j) => row.output[v] !== pic.out[j]),
    )
  )
    throw Error('Unverified cloud result.')
  return { ...experiment, name: pic.name }
}
