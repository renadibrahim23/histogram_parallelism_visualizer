import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { observedOutput, analyze, guide, difference, mean, type Experiment } from '../shared/data.ts'
import { schedule, snapshot, checkpoints, timeFor, nextFrame, subranges } from '../web/replay.ts'
import { checkTrace } from '../server/engine.ts'
import { lolSamples, lowPanel } from '../shared/lol.ts'

test('Guided example matches both university P5 fixtures at level 20', () => {
  const fixture = (path: string) => new Uint8Array(readFileSync('sequential/tests/' + path).subarray(-16))
  assert.deepEqual(guide, fixture('data/4x4_in.pgm'))
  assert.deepEqual(analyze(guide, 20).out, fixture('expected/4x4.expected.pgm'))
  let p = 0.1
  for (let i = 0; i < 16; i++) p = nextFrame(p, 1, true)
  assert.equal(p, 0.32)
  assert.ok(nextFrame(p, -1, true) < p)
})
test('Absolute error preserves sign-independent magnitude and detects a one-pixel change', () => {
  const a = new Uint8Array([0, 1, 238, 255])
  const b = a.slice()
  assert.deepEqual(difference(a, b), { diff: new Uint8Array(4), max: 0, mismatches: 0 })
  b[2] = 14
  assert.deepEqual(difference(a, b), { diff: new Uint8Array([0, 0, 224, 0]), max: 224, mismatches: 1 })
  assert.throws(() => difference(a, b.slice(1)))
})
test('A faulty output with inconsistent values for one intensity remains inspectable', () => {
  const data = Uint8Array.of(1, 1, 1)
  const good = observedOutput(data, { output: [-1, 255] })
  const faulty = observedOutput(data, {
    output: [],
    outputBytes: Buffer.from([255, 251, 255]).toString('base64'),
  })
  assert.equal(difference(good, faulty).mismatches, 1)
  assert.equal(difference(good, faulty).max, 4)
})
test('Checkpoint seeks match a direct histogram, including multiple spans and rewinds', () => {
  const a = Uint8Array.from({ length: 1307 }, (_, i) => i % 256)
  const get = checkpoints(a, [
    [3, 493],
    [520, 1307],
  ])
  const values = Uint8Array.from([...a.slice(3, 493), ...a.slice(520)])
  for (const p of [1, 0.323, 0.7, 0, 0.0001, 0.98, 0.5]) {
    assert.deepEqual(Array.from(get(p)), analyze(values.slice(0, Math.floor(values.length * p))).hist)
  }
  assert.deepEqual(
    subranges(
      [
        [2, 12],
        [15, 25],
      ],
      0.75,
    ),
    [
      [2, 12],
      [15, 20],
    ],
  )
})
for (const name of ['moon', 'camera', 'clock_motion', ...lolSamples.map((s) => s.name)]) {
  const e: Experiment = JSON.parse(readFileSync('web/records/' + name + '.json', 'utf8'))
  test(name + ' has complete, validated timings and lossless equivalent outputs', () => {
    assert.equal(e.rows.length, 17)
    assert.equal(e.name, name + '.png')
    for (const r of e.rows) {
      if (name.startsWith('lol-')) {
        assert.equal(r.width, lowPanel.width)
        assert.equal(r.height, lowPanel.height)
      }
      assert.equal(r.build, 'Release')
      assert.equal(r.actual, r.workers)
      assert.equal(r.lanes.length, r.actual)
      assert.equal(r.samples.length, e.repeats)
      assert.ok(r.samples.every((ms) => Number.isFinite(ms) && ms > 0))
      assert.ok(Object.values(r.profile).every((us) => Number.isFinite(us) && us >= 0))
      assert.equal(r.mismatches, 0)
      assert.deepEqual(r.output, e.rows[0].output)
      checkTrace(r.lanes, r.width * r.height, r.kind)
      const finish = mean(r.samples) / Math.max(...e.rows.map((t) => mean(t.samples)))
      assert.ok(Math.abs(timeFor(r, e.rows, finish) - 1) < 1e-8)
      assert.ok(Math.abs(timeFor(r, e.rows, finish / 2) - 0.5) < 1e-8)
    }
  })
  test(name + ' preserves locks, barrier ordering, collective order and full remapping', () => {
    for (const row of e.rows)
      for (const raw of [false, true]) {
        const lanes = schedule(row.kind, row.lanes, raw)
        for (const m of lanes) {
          const times = Object.values(m.t)
          assert.deepEqual(
            times,
            [...times].sort((a, b) => a - b),
          )
          assert.equal(snapshot(m, 1).mapped, 1)
          assert.equal(snapshot(m, 1).count, 1)
          assert.equal(snapshot(m, 1).state, 'done')
          if (row.kind === 'mpi')
            assert.deepEqual(Object.keys(m.t), [
              'scatter',
              'count',
              'reduce',
              'prefix',
              'exscan',
              'normalize',
              'allgather',
              'remap',
              'gather',
              'done',
            ])
        }
        if (row.kind !== 'omp') continue
        for (const p of lanes.flatMap((m) => Object.values(m.t))) {
          const frames = lanes.map((m) => snapshot(m, p))
          assert.ok(frames.filter((f) => f.state === 'merge').length <= 1)
          for (const [before, after] of [
            ['barrier', 'prefix'],
            ['totals', 'offset'],
            ['normalize', 'remap'],
          ]) {
            if (frames.some((f) => p >= f.t[after])) assert.ok(frames.every((f) => p >= f.t[before]))
          }
        }
      }
  })
}
