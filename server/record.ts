import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { experiment } from './engine.ts'
import { choices, kinds } from '../shared/data.ts'
import { lolSamples, lowPanel } from '../shared/lol.ts'

await mkdir('web/records', { recursive: true })
const dir = existsSync('build/release/Release') ? 'build/release/Release' : 'build/release'
const classic = ['moon', 'camera', 'clock_motion'].map((name) => ({
  name,
  path: 'Data/Input/' + name + '.png',
}))
const catalog = process.argv.includes('--lol') ? lolSamples : [...classic, ...lolSamples]
for (const sample of catalog) {
  const { name, path } = sample
  const input = 'build/' + name + '.pgm'
  execFileSync(dir + '/seq' + (process.platform === 'win32' ? '.exe' : ''), [
    path,
    'build/ref.pgm',
    '--dump-gray',
    input,
  ])
  const pgm = await readFile(input)
  const match = /^P5\n(\d+) (\d+)\n255\n/.exec(pgm.subarray(0, 50).toString('ascii'))!
  let width = +match[1],
    height = +match[2]
  let pixels = pgm.subarray(match[0].length)
  if ('id' in sample) {
    const box = lowPanel
    if (width !== box.fullWidth || height !== box.fullHeight) throw Error('Unexpected montage: ' + path)
    pixels = Buffer.concat(
      Array.from({ length: box.height }, (_, row) => {
        const start = (row + box.y) * width + box.x
        return pixels.subarray(start, start + box.width)
      }),
    )
    width = box.width
    height = box.height
  }
  const result = await experiment(
    name + '.png',
    pixels,
    width,
    height,
    kinds.flatMap((kind) => (kind === 'seq' ? [1] : choices).map((workers) => ({ kind, workers }))),
    25,
    5,
  )
  if (result.rows.some((r) => r.mismatches)) throw Error('Output mismatch on ' + name)
  await writeFile('web/records/' + name + '.json', JSON.stringify(result) + '\n')
  console.log('Verified', name, result.rows.length, 'configurations')
}
