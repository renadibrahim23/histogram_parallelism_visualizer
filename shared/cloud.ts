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
