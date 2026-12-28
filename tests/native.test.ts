import test from 'node:test'
import assert from 'node:assert/strict'
import { experiment, ready } from '../server/engine.ts'
import { kinds } from '../shared/data.ts'

test('Uneven 221 pixels and 256 bins on three threads and ranks', { skip: !ready() }, async () => {
  const data = Buffer.from(Array.from({ length: 221 }, (_, i) => (i * 53) % 256))
  const configs = kinds.map((kind) => ({ kind, workers: kind === 'seq' ? 1 : 3 }))
  const run = await experiment('uneven', data, 17, 13, configs, 3, 1)
  for (const r of run.rows) {
    assert.equal(r.mismatches, 0)
    assert.equal(r.samples.length, 3)
    assert.deepEqual(r.output, run.rows[0].output)
    assert.equal(r.actual, r.kind === 'seq' ? 1 : 3)
  }
  const plain = await experiment('constant', Buffer.alloc(221, 10), 17, 13, configs, 0, 0)
  for (const r of plain.rows) {
    assert.equal(r.output[10], 255)
    assert.equal(r.samples.length, 0)
    assert.equal(r.mismatches, 0)
  }
  await assert.rejects(experiment('bad', data, 17, 13, [{ kind: 'omp', workers: 0 }], 1, 0))
})
