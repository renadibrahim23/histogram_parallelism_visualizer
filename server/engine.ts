import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { createHash } from 'node:crypto'
import os from 'node:os'
import { runChild } from './launch.ts'
import { cloudNotice } from '../shared/cloud.ts'
import { analyze, cover, mean, type Row, type Lane, type Kind, type Experiment } from '../shared/data.ts'

const exec = promisify(execFile)
const win = process.platform === 'win32'
const root = resolve('build/release')
const binary = (mode: string) =>
  join(root, existsSync(join(root, 'Release')) ? 'Release' : '', 'ip_' + mode + (win ? '.exe' : ''))
const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const modes = (cloud: boolean) => (cloud ? ['run', 'trace'] : ['run', 'trace', 'profile'])
export const ready = (cloud = false) => modes(cloud).every((mode) => existsSync(binary(mode)))
type Config = { kind: Kind; workers: number }
export function profile(lanes: Lane[]) {
  const measurements: Record<string, number[]> = {}
  for (const w of lanes) {
    const events = Object.entries(w.us)
    for (let i = 0; i < events.length - 1; i++) {
      const [key, t] = events[i]
      const dt = events[i + 1][1] - t
      if (dt < 0) throw Error('Trace clock regressed')
      const group = ['scatter', 'reduce', 'allgather', 'exscan', 'gather'].includes(key)
        ? 'Collectives'
        : ['wait', 'barrier', 'totals'].includes(key)
          ? 'Wait'
          : key === 'count'
            ? 'Histogram'
            : key === 'remap'
              ? 'Remap'
              : key === 'merge'
                ? 'Merge'
                : 'CDF / LUT'
      if (key === 'unlock') continue
      ;(measurements[group] ??= []).push(dt)
    }
  }
  return Object.fromEntries(
    Object.entries(measurements).map(([k, a]) => [k, (mean(a) * a.length) / lanes.length]),
  )
}
export function checkTrace(lanes: Lane[], n: number, kind: Kind) {
  for (const k of ['pixels', 'mapped', 'bins'] as const)
    if (
      !cover(
        lanes.flatMap((l) => l[k]),
        k === 'bins' ? 256 : n,
      )
    )
      throw Error('Invalid worker assignment: ' + k)
  if (kind === 'omp') {
    const order = lanes.slice().sort((a, b) => a.us.merge - b.us.merge)
    if (order.some((w, i) => w.us.unlock < w.us.merge || (i && order[i - 1].us.unlock > w.us.merge)))
      throw Error('Overlapping critical sections')
    for (const [arrive, release] of [
      ['barrier', 'prefix'],
      ['totals', 'offset'],
    ]) {
      if (Math.max(...lanes.map((l) => l.us[arrive])) > Math.min(...lanes.map((l) => l.us[release])))
        throw Error('Inconsistent barrier order')
    }
  }
}
export async function experiment(
  name: string,
  pixels: Buffer,
  width: number,
  height: number,
  configs: Config[],
  repeats: number,
  warmup: number,
  signal?: AbortSignal,
  cloud = false,
): Promise<Experiment> {
  signal?.throwIfAborted()
  if (!ready(cloud)) throw Error('Build the native targets first')
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height !== pixels.length ||
    pixels.length > 16777216
  )
    throw Error('Invalid image dimensions')
  if (
    !Number.isInteger(repeats) ||
    repeats < 0 ||
    repeats > 100 ||
    !Number.isInteger(warmup) ||
    warmup < 0 ||
    warmup > 20 ||
    !configs.length ||
    configs.length > 33 ||
    configs.some(
      (c) =>
        !['seq', 'mpi', 'omp'].includes(c.kind) ||
        !Number.isInteger(c.workers) ||
        c.workers < 1 ||
        c.workers > (c.kind === 'seq' ? 1 : 16),
    )
  )
    throw Error('Invalid experiment parameters')
  const jobs = cloud && !win ? os.tmpdir() : resolve('build/jobs')
  await mkdir(jobs, { recursive: true })
  const tmp = await mkdtemp(join(jobs, cloud ? 'ip-cloud-job-' : 'ip-job-'))
  try {
    const input = join(tmp, 'in.pgm')
    await writeFile(
      input,
      Buffer.concat([Buffer.from('P5\n' + width + ' ' + height + '\n255\n'), pixels]),
    )
    const expected = analyze(new Uint8Array(pixels)).out
    const rows: Row[] = []
    const binaries: Record<string, string> = {}
    for (const mode of modes(cloud)) binaries[mode] = digest(await readFile(binary(mode)))
    for (const { kind, workers } of configs) {
      const invoke = async (mode: string) => {
        signal?.throwIfAborted()
        const path = join(tmp, kind + workers + mode)
        const args = [
          binary(mode),
          kind,
          input,
          path + '.pgm',
          String(workers),
          String(repeats),
          String(warmup),
          path + '.json',
        ]
        if (cloud) {
          await runChild(args[0], args.slice(1), kind === 'mpi' ? workers : 0, tmp, signal)
        } else {
          if (kind === 'mpi') args.unshift('mpiexec', '-n', String(workers))
          await exec(args[0], args.slice(1), { timeout: 60000, windowsHide: true, signal, cwd: tmp })
        }
        signal?.throwIfAborted()
        const data = JSON.parse(await readFile(path + '.json', 'utf8')) as Row
        if (
          data.kind !== kind ||
          data.workers !== workers ||
          data.actual !== workers ||
          data.width !== width ||
          data.height !== height ||
          data.build !== 'Release'
        )
          throw Error('Runner metadata mismatch')
        const raw = await readFile(path + '.pgm')
        const header = Buffer.from('P5\n' + width + ' ' + height + '\n255\n')
        if (
          !raw.subarray(0, header.length).equals(header) ||
          raw.length !== header.length + pixels.length
        )
          throw Error('Invalid runner output')
        const bytes = raw.subarray(header.length)
        return { data, bytes }
      }
      const { data, bytes } = await invoke('run')
      const traced = await invoke('trace')
      const profiled = cloud ? undefined : await invoke('profile')
      if (!traced.bytes.equals(bytes) || (profiled && !profiled.bytes.equals(bytes)))
        throw Error('Instrumented output differs from normal execution')
      if (data.samples.length !== repeats || data.samples.some((ms) => !Number.isFinite(ms) || ms <= 0))
        throw Error('Invalid timing sample')
      data.lanes = traced.data.lanes
      if (data.lanes.length !== workers) throw Error('Incorrect trace worker count')
      checkTrace(data.lanes, pixels.length, kind)
      data.profile = profiled ? profile(profiled.data.lanes) : {}
      data.runtime =
        kind === 'mpi'
          ? win
            ? 'MS-MPI'
            : cloud
              ? 'Open MPI · single host'
              : 'MPI'
          : kind === 'omp'
            ? win
              ? 'MSVC OpenMP'
              : 'OpenMP'
            : 'Native C++17'
      // Compact lossless coding: validate every pixel before storing its observed transfer map.
      data.output = Array(256).fill(-1)
      data.mismatches = 0
      for (let i = 0; i < pixels.length; i++) {
        if (bytes[i] !== expected[i]) data.mismatches++
        if (cloud && data.mismatches) throw Error('Native verification failed')
        const v = pixels[i]
        if (data.output[v] !== -1 && data.output[v] !== bytes[i] && !data.outputBytes)
          data.outputBytes = bytes.toString('base64')
        data.output[v] = bytes[i]
      }
      rows.push(data)
    }
    return {
      ...(cloud ? { execution: 'cloud' as const, notice: cloudNotice } : {}),
      name,
      version: 1,
      hash: digest(pixels),
      date: new Date().toISOString(),
      cpu: cloud ? 'Shared CPU (quota unknown)' : os.cpus()[0].model.trim(),
      logical: cloud ? null : os.cpus().length,
      platform: cloud ? os.type() + ' ' + os.arch() : os.type() + ' ' + os.release() + ' ' + os.arch(),
      repeats,
      warmup,
      binaries,
      rows,
    }
  } finally {
    await rm(tmp, { force: true, recursive: true, maxRetries: 3 })
  }
}
