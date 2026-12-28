import { useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, ChartNoAxesColumn, Pin, PinOff } from 'lucide-react'
import { colors, clamp, type Lane } from '../shared/data'
import { checkpoints, progress, spanSize, labels, type Snapshot } from './replay'
import { Icon } from './controls'
import type { Picture } from './images'
export function Bars({
  data,
  color,
  highlight = -1,
  line = false,
  onHover,
  compact = false,
  max,
}: {
  data: ArrayLike<number>
  color: string
  highlight?: number
  line?: boolean
  onHover?: (v: number) => void
  compact?: boolean
  max?: number
}) {
  const limit = max ?? Math.max(1, ...Array.from(data))
  const path = Array.from(data, (v, i) =>
    line
      ? (i ? 'L' : 'M') + (i + 0.5) + ' ' + (60 - (59 * v) / limit)
      : 'M' + (i + 0.5) + ' 60V' + (60 - (59 * v) / limit),
  ).join('')
  return (
    <div
      className={'bars ' + (compact ? 'mini' : '')}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        onHover?.(clamp(Math.floor((256 * (e.clientX - r.left)) / r.width), 0, 255))
      }}
      onPointerLeave={() => onHover?.(-1)}
    >
      <svg height="100%" width="100%" viewBox="0 0 256 60" preserveAspectRatio="none">
        <path
          d={path}
          stroke={color}
          strokeWidth={line ? 1.3 : 0.7}
          fill="none"
          vectorEffect={line ? 'non-scaling-stroke' : undefined}
        />
        {highlight >= 0 && (
          <line
            x1={highlight + 0.5}
            x2={highlight + 0.5}
            y1="0"
            y2="60"
            stroke="#fff"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
        )}
      </svg>
    </div>
  )
}
export function useProgress(pic: Picture, lanes: Lane[], frames: Snapshot[]) {
  const sample = useMemo(() => lanes.map((l) => checkpoints(pic.pixels, l.pixels)), [pic, lanes])
  const hist = Array(256).fill(0) as number[]
  frames.forEach((f, i) => {
    sample[i](f.count).forEach((n, b) => (hist[b] += n))
  })
  return hist
}
export function Worker({ frame: f, mpi }: { frame: Snapshot; mpi: boolean }) {
  const { lane: l, i } = f
  const spans = (v: number[][]) =>
    v
      .filter(([a, b]) => b > a)
      .map(([a, b]) => a + '–' + (b - 1))
      .join(', ') || 'empty'
  return (
    <div className="facts" style={{ borderLeft: '2px solid ' + colors[i] }}>
      <span>
        {mpi ? 'Rank ' : 'Thread '}
        {i} · {labels[f.state]}
      </span>
      <span>{spanSize(l.pixels).toLocaleString()} pixels</span>
      <span>Indices {spans(l.pixels)}</span>
      <span>Bins {spans(l.bins)}</span>
      <span>Prefix offset {l.offset.toLocaleString()}</span>
      <span>Trace end {l.us.done.toFixed(1)} µs</span>
      {mpi && (
        <span className="col-span-2">
          {f.state === 'scatter'
            ? 'Receive pixels from R0'
            : f.state === 'gather'
              ? 'Send output to R0'
              : f.state === 'allgather'
                ? 'Share LUT blocks with all ranks'
                : f.state === 'reduce'
                  ? 'All ranks sum 256 bins'
                  : f.state === 'exscan'
                    ? i
                      ? 'Sum of totals from ranks 0–' + (i - 1)
                      : 'R0 sets its offset to zero'
                    : 'Root R0 · private rank memory'}
        </span>
      )}
    </div>
  )
}
export function Inspector({
  pic,
  pixel,
  pinned,
  unpin,
  worker,
  parallel,
  lanes,
  frames,
  live,
  p,
  mpi,
  tools,
  choose,
}: {
  pic: Picture
  pixel: number
  pinned: boolean
  unpin: () => void
  worker?: Snapshot
  parallel: boolean
  lanes: Lane[]
  frames: Snapshot[]
  live: boolean
  p: number
  mpi: boolean
  tools: ReactNode
  choose: (id: number) => void
}) {
  const [view, setView] = useState(worker ? 'Local' : 'Histogram')
  const [over, hover] = useState([-1, -1])
  const [group, bin] = over
  const [last, setLast] = useState(worker?.i ?? -1)
  const selected = worker?.i ?? -1
  if (selected !== last) {
    setLast(selected)
    setView(worker ? 'Local' : 'Histogram')
  }
  const partial = useProgress(pic, lanes, frames)
  const f = worker ?? frames[0]
  const local = useMemo(() => checkpoints(pic.pixels, f.lane.pixels), [pic, f.lane])
  const input = group === 0 ? bin : pic.pixels[pixel],
    output = group === 1 ? bin : group === 0 ? pic.lut[input] : pic.out[pixel]
  const idx = group === 1 ? pic.lut.indexOf(output) : input
  function chart(
    label: string,
    values: ArrayLike<number>,
    color: string,
    id: number,
    mark: number,
    line = false,
    max?: number,
  ) {
    return (
      <div className="chart">
        <div className="charttitle">
          <span style={{ color }}>{label}</span>
          <small>{group === id ? 'Bin ' + bin + ' · ' + values[bin].toLocaleString() : ''}</small>
        </div>
        <Bars
          data={values}
          color={color}
          highlight={mark}
          line={line}
          max={max}
          onHover={(v) => hover([v < 0 ? -1 : id, v])}
        />
        <div className="axis">
          {[0, 64, 128, 192, 255].map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
      </div>
    )
  }
  // Show each bin block advancing independently for parallel implementations.
  const revealed = (v: number[], isLut: boolean) => {
    if (!live) return v
    const visible = new Array<number>(256).fill(0)
    for (const frame of frames) {
      const t = frame.t
      const frac = isLut
        ? progress(p, t.normalize, t.lutWait ?? t.allgather ?? t.remap)
        : progress(p, t.prefix, t.normalize)
      const spans = pic.guided ? [[1, 9]] : frame.lane.bins
      for (const [first, end] of spans) {
        const stop = first + Math.floor((end - first) * frac + 1e-7)
        for (let j = first; j < stop; j++) visible[j] = v[j]
      }
    }
    return visible
  }
  const before = live ? partial : pic.hist
  const mapped = useMemo(() => lanes.map((l) => checkpoints(pic.out, l.mapped)), [pic, lanes])
  const after = Array(256).fill(0) as number[]
  if (live) frames.forEach((f, i) => mapped[i](f.mapped).forEach((v, k) => (after[k] += v)))
  return (
    <>
      <div className="panelbar">
        <ChartNoAxesColumn />
        Intensity
        <div className="grow" />
        <select
          aria-label="Inspector view"
          value={view}
          onChange={(e) => {
            setView(e.target.value)
            if (e.target.value === 'Local' && !worker) choose(0)
          }}
        >
          {['Histogram', 'CDF', 'LUT', ...(parallel ? ['Local'] : [])].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        {tools}
      </div>
      <div className="inspector">
        {view === 'Histogram' ? (
          <>
            {chart('Original', before, 'var(--pink)', 0, idx, false, Math.max(...pic.hist))}
            {chart(
              'Equalized',
              live ? after : pic.after,
              'var(--lav)',
              1,
              output,
              false,
              Math.max(...pic.after),
            )}
          </>
        ) : view === 'Local' ? (
          <>
            <div className="flex gap-1 flex-wrap">
              {frames.map((t) => (
                <button
                  key={t.i}
                  style={{ color: colors[t.i] }}
                  className={f.i === t.i ? 'chosen' : ''}
                  onClick={() => choose(t.i)}
                >
                  {mpi ? 'R' : 'T'}
                  {t.i}
                </button>
              ))}
            </div>
            {chart('Private histogram', local(f.count), colors[f.i], 0, input)}
            <Worker frame={f} mpi={mpi} />
          </>
        ) : (
          <>
            {view === 'CDF'
              ? chart(
                  'Cumulative count',
                  revealed(pic.cumulative, false),
                  'var(--blue)',
                  0,
                  input,
                  true,
                  pic.pixels.length,
                )
              : chart(
                  'Lookup table',
                  revealed(pic.lut, true),
                  'var(--lav)',
                  0,
                  input,
                  true,
                  pic.guided ? 20 : 255,
                )}
            <div className="facts">
              <span>Count ≤ {input}</span>
              <span>{pic.cumulative[input].toLocaleString()}</span>
              <span>CDF</span>
              <span>{(pic.cumulative[input] / pic.pixels.length).toFixed(5)}</span>
              <span>LUT[{input}]</span>
              <span>{pic.lut[input]}</span>
            </div>
          </>
        )}
      </div>
      <div className="pixel">
        <div>
          <div className="flex items-center gap-2">
            {pinned ? 'Pinned pixel' : 'Selected pixel'}
            <Icon name={pinned ? 'Unpin pixel' : 'Pin pixel'} onClick={unpin} active={pinned}>
              {pinned ? <PinOff /> : <Pin />}
            </Icon>
          </div>
          <small>
            x {pixel % pic.width} · y {Math.floor(pixel / pic.width)} · Σ{' '}
            {pic.cumulative[pic.pixels[pixel]].toLocaleString()}
          </small>
        </div>
        <div className="mapping">
          <b>{pic.pixels[pixel]}</b>
          <ArrowRight />
          <b>{pic.out[pixel]}</b>
        </div>
      </div>
    </>
  )
}
