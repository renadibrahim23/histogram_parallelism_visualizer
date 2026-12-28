import type { Kind } from './data.ts'

export const limits = {
  maxPixels: 2_097_152,
  maxSide: 4096,
  maxWorkers: 2,
  trials: 3,
  warmup: 1,
  uploadMs: 10_000,
  jobMs: 25_000,
  childMs: 11_000,
  perPeer: 5,
  perMinute: 12,
  perHour: 60,
} as const
export type RequestConfig = { kind: Kind; workers: number }
export const cloudNotice =
  'Shared container · single host · demo timings only. CPU quotas and scheduling affect these results.'
export function validShape(w: number, h: number) {
  return (
    Number.isInteger(w) &&
    Number.isInteger(h) &&
    w > 0 &&
    h > 0 &&
    w <= limits.maxSide &&
    h <= limits.maxSide &&
    w * h <= limits.maxPixels
  )
}
export function safeOrigin(value: string) {
  try {
    const u = new URL(value)
    return (
      u.origin === value &&
      (u.protocol === 'https:' ||
        (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)))
    )
  } catch {
    return false
  }
}

// A free Back4app URL is temporary. Never extend the window on reload or retry.
export function previewDeadline(origin: string, until = '', now = Date.now()) {
  if (!origin.endsWith('.b4a.run')) return until ? 0 : Infinity
  if (!/^https:\/\/[a-z0-9-]+\.b4a\.run$/.test(origin) || !until.endsWith('Z')) return 0
  const expiry = Date.parse(until)
  return expiry > now && expiry <= now + 3_600_000 ? expiry : 0
}

export function checkRelease(origin = '', until = '') {
  if (!origin && !until) return
  if (
    !safeOrigin(origin) ||
    !/^https:\/\/[a-z0-9-]+\.(onrender\.com|b4a\.run)$/.test(origin) ||
    !previewDeadline(origin, until)
  ) throw Error('Expected an approved HTTPS origin and a valid UTC cutoff for a Back4app preview')
}
