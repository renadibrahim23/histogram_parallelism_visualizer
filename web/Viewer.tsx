import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Image as ImageIcon,
  Scan,
  Upload,
  ZoomIn,
  ZoomOut,
  SplitSquareHorizontal,
} from 'lucide-react'
import { bitmap, save, type Picture } from './images'
import { clamp, colors, type Span } from '../shared/data'
import { type Snapshot, subranges } from './replay'
import { useSize } from './Graph'
import { Icon } from './controls'
export function drawParts(ctx: CanvasRenderingContext2D, spans: Span[], width: number) {
  for (let [l, r] of spans) {
    if (l >= r) continue
    const first = Math.min(r - l, width - (l % width))
    ctx.rect(l % width, Math.floor(l / width), first, 1)
    l += first
    const rows = Math.floor((r - l) / width)
    if (rows) ctx.rect(0, l / width, width, rows)
    l += rows * width
    if (l < r) ctx.rect(0, l / width, r - l, 1)
  }
}
export function Raster({
  pic,
  data,
  heat = false,
  frames,
}: {
  pic: Picture
  data: Uint8Array
  heat?: boolean
  frames?: Snapshot[]
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const bg = useMemo(() => bitmap(pic.pixels, pic.width, pic.height), [pic])
  const out = useMemo(() => bitmap(data, pic.width, pic.height, heat), [data, heat, pic])
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    ctx.save()
    if (frames) {
      ctx.drawImage(bg, 0, 0)
      ctx.beginPath()
      frames.forEach((f) => drawParts(ctx, subranges(f.lane.mapped, f.mapped), pic.width))
      ctx.clip()
    }
    ctx.drawImage(out, 0, 0)
    ctx.restore()
  }, [bg, out, frames, pic])
  return (
    <canvas
      ref={ref}
      width={pic.width}
      height={pic.height}
      aria-label={heat ? 'Absolute difference heatmap' : 'Output image'}
    />
  )
}
interface Props {
  pic: Picture
  output: Uint8Array
  pixel: number
  pinned: boolean
  onPick: (p: number, pin?: boolean) => void
  onUpload: () => void
  onSamples: () => void
  tools: ReactNode
  worker?: Snapshot
  frames: Snapshot[]
  progressive: boolean
  fit: 'contain' | 'cover'
}
export function Viewer({
  pic,
  output,
  pixel,
  pinned,
  onPick,
  onUpload,
  onSamples,
  tools,
  worker,
  frames,
  progressive,
  fit,
}: Props) {
  const { ref, w, h } = useSize(),
    { width: iw, height: ih } = pic
  const [split, setSplit] = useState(0.5),
    [view, setView] = useState({ x: 0, y: 0, z: 0 })
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null)
  const scale = view.z || (fit === 'cover' ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih))
  const anchor = pic.sample >= 0 && pic.name === 'camera.png' && fit === 'cover' ? 0.23 : 0.5
  const x = (w - iw * scale) / 2 + view.x,
    y = (h - ih * scale) * (view.z ? 0.5 : anchor) + view.y
  const original = useMemo(() => bitmap(pic.pixels, iw, ih), [pic])
  const after = useMemo(() => bitmap(output, iw, ih), [output, pic])
  const canvas = useRef<HTMLCanvasElement>(null)
  function zoom(z: number) {
    setView({ z: clamp(z, 0.02, 128), x: 0, y: 0 })
  }
  useEffect(() => {
    const node = ref.current!
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const rect = node.getBoundingClientRect()
      const z = clamp(scale * Math.exp(-e.deltaY * 0.0015), 0.02, 128)
      const a = e.clientX - rect.left - w / 2,
        b = e.clientY - rect.top - h / 2
      setView({
        z,
        x: a - ((a - view.x) * z) / scale,
        y: b - ((e.clientY - rect.top - y - (ih * scale) / 2) * z) / scale,
      })
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [w, h, view, scale])
  const reveal = progressive ? frames : undefined
  useEffect(() => {
    const c = canvas.current!,
      dpr = window.devicePixelRatio
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
    }
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)
    g.imageSmoothingEnabled = scale < 3
    g.drawImage(original, x, y, iw * scale, ih * scale)
    g.save()
    g.beginPath()
    g.rect(w * split, 0, w, h)
    g.clip()
    g.translate(x, y)
    g.scale(scale, scale)
    if (reveal) {
      g.beginPath()
      reveal.forEach((f) => drawParts(g, subranges(f.lane.mapped, f.mapped), iw))
      g.clip()
    }
    g.drawImage(after, 0, 0)
    g.restore()
    if (worker) {
      g.save()
      g.translate(x, y)
      g.scale(scale, scale)
      g.beginPath()
      drawParts(g, worker.lane.pixels, iw)
      g.fillStyle = colors[worker.i] + '45'
      g.fill()
      g.restore()
    }
    if (pinned) {
      const a = x + ((pixel % iw) + 0.5) * scale,
        b = y + (Math.floor(pixel / iw) + 0.5) * scale
      g.strokeStyle = '#191923'
      g.lineWidth = 3
      g.beginPath()
      g.arc(a, b, 6, 0, Math.PI * 2)
      g.stroke()
      g.strokeStyle = '#ffaccb'
      g.lineWidth = 1.6
      g.stroke()
    }
  }, [x, y, scale, original, after, split, w, h, worker, reveal, pinned, pixel])
  function inspect(e: PointerEvent<HTMLCanvasElement>, pin = false) {
    const r = e.currentTarget.getBoundingClientRect()
    const a = Math.floor((e.clientX - r.left - x) / scale),
      b = Math.floor((e.clientY - r.top - y) / scale)
    if (a >= 0 && b >= 0 && a < iw && b < ih) onPick(b * iw + a, pin)
  }
  function move(e: PointerEvent<HTMLElement>) {
    const r = ref.current!.getBoundingClientRect()
    setSplit(clamp((e.clientX - r.left) / r.width, 0, 1))
  }
  return (
    <>
      <div className="panelbar">
        <button className="filename" onClick={onSamples} title="Select a sample">
          <ImageIcon />
          {pic.name}
        </button>
        <small>
          {iw} × {ih}
        </small>
        <div className="grow" />
        <Icon name="Upload image" onClick={onUpload}>
          <Upload />
        </Icon>
        <Icon name="Zoom out" onClick={() => zoom(scale / 1.25)}>
          <ZoomOut />
        </Icon>
        <button className="mono zoom" onClick={() => zoom(1)} title="Original resolution">
          {Math.round(scale * 100)}%
        </button>
        <Icon name="Zoom in" onClick={() => zoom(scale * 1.25)}>
          <ZoomIn />
        </Icon>
        <Icon name="Fit image" onClick={() => zoom(Math.min(w / iw, h / ih))}>
          <Scan />
        </Icon>
        <Icon
          name="Reset comparison"
          onClick={() => {
            setSplit(0.5)
            setView({ x: 0, y: 0, z: 0 })
          }}
        >
          <SplitSquareHorizontal />
        </Icon>
        <Icon
          name="Download equalized PNG"
          onClick={() =>
            after.toBlob(
              (b) =>
                b && save(URL.createObjectURL(b), pic.name.replace(/\.[^.]+$/, '') + '_equalized.png'),
            )
          }
        >
          <Download />
        </Icon>
        <i className="divider" />
        {tools}
      </div>
      <div className="viewer" ref={ref}>
        <canvas
          ref={canvas}
          aria-label="Image comparison"
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, y: e.clientY, ox: view.x, oy: view.y, moved: false }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d) {
              if (!pinned) inspect(e)
              return
            }
            const dx = e.clientX - d.x,
              dy = e.clientY - d.y
            if (Math.hypot(dx, dy) > 3) d.moved = true
            if (d.moved)
              setView({
                ...view,
                x: clamp(d.ox + dx, (-iw * scale) / 2, (iw * scale) / 2),
                y: clamp(d.oy + dy, (-ih * scale) / 2, (ih * scale) / 2),
              })
          }}
          onPointerUp={(e) => {
            if (drag.current && !drag.current.moved) inspect(e, true)
            drag.current = null
          }}
          onPointerCancel={() => (drag.current = null)}
        />
        <span className="imgLabel">Original</span>
        <span className="imgLabel right">Equalized</span>
        <div
          className="split"
          style={{ left: split * 100 + '%' }}
          role="slider"
          tabIndex={0}
          aria-label="Before and after"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(split * 100)}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            move(e)
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
          }}
          onDoubleClick={() => setSplit(0.5)}
          onKeyDown={(e) => {
            const v = (
              {
                ArrowLeft: split - 0.02,
                ArrowRight: split + 0.02,
                Home: 0,
                End: 1,
                Enter: 0.5,
              } as Record<string, number>
            )[e.key]
            if (v !== undefined) {
              e.preventDefault()
              setSplit(clamp(v))
            }
          }}
        >
          <div>
            <ChevronLeft />
            <ChevronRight />
          </div>
        </div>
      </div>
    </>
  )
}
