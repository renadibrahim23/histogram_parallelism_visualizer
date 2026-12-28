import { analyze, guide, type Experiment, type Kind } from '../shared/data.ts'
import { samples } from './samples'
export { samples }
export type Picture = ReturnType<typeof picture>
export function picture(name: string, width: number, height: number, pixels: Uint8Array, sample = -1) {
  const guided = sample === -2
  return { name, width, height, pixels, sample, guided, ...analyze(pixels, guided ? 20 : 255) }
}
export const example = () => picture('4 × 4 example', 4, 4, guide, -2)
export async function load(source: number | File) {
  const sample = typeof source === 'number' ? samples[source] : null
  const blob = sample ? await (await fetch(sample.url)).blob() : (source as File)
  if (blob.size > 32 * 1024 * 1024) throw Error('Select an image smaller than 32 MB')
  const image = await createImageBitmap(blob, { colorSpaceConversion: 'none' })
  try {
    if (image.width * image.height > 16777216 || image.width > 16384 || image.height > 16384)
      throw Error('Image exceeds 16 MP or 16,384 px per side')
    const box = sample?.lol?.panel
    if (box && (box.fullWidth !== image.width || box.fullHeight !== image.height))
      throw Error('Unexpected LOL figure dimensions')
    const { width, height } = box ?? image
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, box?.x ?? 0, box?.y ?? 0, width, height, 0, 0, width, height)
    const rgba = ctx.getImageData(0, 0, width, height).data
    const a = new Uint8Array(width * height)
    for (let i = 0; i < a.length; i++) a[i] = (rgba[i * 4] + rgba[i * 4 + 1] + rgba[i * 4 + 2]) / 3
    const pic = picture(
      sample?.name ?? (source as File).name,
      width,
      height,
      a,
      typeof source === 'number' ? source : -1,
    )
    let exp: Experiment | undefined
    if (sample) {
      exp = ((await sample.record()) as { default: Experiment }).default
      const hash = await crypto.subtle.digest('SHA-256', a)
      if (Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('') !== exp.hash)
        throw Error('Image bytes differ from recorded input')
    }
    return { pic, exp }
  } finally {
    image.close()
  }
}
export function bitmap(a: Uint8Array, w: number, h: number, heat = false) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(w, h)
  for (let i = 0; i < a.length; i++) {
    const v = a[i],
      j = i * 4
    img.data[j] = heat && v ? 255 : v
    img.data[j + 1] = v
    img.data[j + 2] = heat && v ? 85 : v
    img.data[j + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}
export function save(url: string, name: string) {
  const a = document.createElement('a')
  a.download = name
  a.href = url
  a.click()
  if (url.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(url), 2000)
}
export async function run(
  pic: Picture,
  configs: { kind: Kind; workers: number }[],
  repeats: number,
  warmup: number,
  signal: AbortSignal,
) {
  const { width, height, name, pixels } = pic
  const r = await fetch(import.meta.env.BASE_URL + 'api/run', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Experiment': encodeURIComponent(
        JSON.stringify({ width, height, name, configs, repeats, warmup }),
      ),
    },
    body: pixels.slice(),
    signal,
  })
  const value = await r.json()
  if (!r.ok) throw Error(value.error || 'Native experiment failed')
  return value as Experiment
}
