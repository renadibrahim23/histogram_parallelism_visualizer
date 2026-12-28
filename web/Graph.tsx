import { useLayoutEffect, useRef, useState } from 'react'
import { colors, type Kind, clamp } from '../shared/data'
import { labels, type Snapshot, spanSize } from './replay'
export function useSize() {
  const ref = useRef<HTMLDivElement>(null)
  const [size, set] = useState({ w: 800, h: 200 })
  useLayoutEffect(() => {
    set({ w: ref.current!.clientWidth, h: ref.current!.clientHeight })
    const observer = new ResizeObserver(([e]) =>
      set({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }),
    )
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  return { ref, ...size }
}
type Props = {
  kind: Kind
  frames: Snapshot[]
  p: number
  select?: (id: number) => void
  selected?: number
  small?: boolean
}
const pathX: Record<string, [number, number]> = {
  init: [0.015, 0.07],
  fork: [0.07, 0.16],
  count: [0.16, 0.34],
  wait: [0.34, 0.34],
  merge: [0.35, 0.43],
  unlock: [0.43, 0.455],
  barrier: [0.465, 0.465],
  prefix: [0.465, 0.59],
  totals: [0.6, 0.6],
  offset: [0.6, 0.65],
  normalize: [0.65, 0.72],
  lutWait: [0.72, 0.72],
  remap: [0.72, 0.86],
  join: [0.86, 0.86],
  done: [0.98, 0.98],
}
const rankX: Record<string, [number, number]> = {
  init: [0.02, 0.05],
  scatter: [0.05, 0.14],
  count: [0.14, 0.3],
  reduce: [0.3, 0.38],
  prefix: [0.38, 0.49],
  exscan: [0.49, 0.56],
  normalize: [0.56, 0.63],
  allgather: [0.63, 0.72],
  remap: [0.72, 0.86],
  gather: [0.86, 0.96],
  done: [0.97, 0.97],
}
const seqX: Record<string, [number, number]> = {
  init: [0.01, 0.11],
  count: [0.11, 0.39],
  ready: [0.39, 0.39],
  prefix: [0.39, 0.57],
  normalize: [0.57, 0.72],
  remap: [0.72, 0.98],
  done: [0.98, 0.98],
}
const points: Record<Kind, [number, string][]> = {
  omp: [
    [0.07, 'fork'],
    [0.245, 'private hist.'],
    [0.389, 'critical'],
    [0.465, 'barrier'],
    [0.533, 'prefix'],
    [0.6, 'barrier'],
    [0.66, 'LUT'],
    [0.72, 'barrier'],
    [0.79, 'remap'],
    [0.94, 'join'],
  ],
  mpi: [
    [0.095, 'Scatterv'],
    [0.215, 'count'],
    [0.34, 'Allreduce'],
    [0.436, 'prefix'],
    [0.524, 'Exscan'],
    [0.675, 'Allgatherv'],
    [0.79, 'remap'],
    [0.91, 'Gatherv'],
  ],
  seq: [
    [0.065, 'input'],
    [0.25, 'histogram'],
    [0.48, 'CDF'],
    [0.65, 'LUT'],
    [0.85, 'remap'],
  ],
}
export function Graph({ kind, frames, p, select, selected = -1, small = false }: Props) {
  const { w, h, ref } = useSize(),
    n = frames.length,
    mpi = kind === 'mpi',
    omp = kind === 'omp'
  const thin = small || w < 1080,
    left = thin ? 32 : 62,
    right = thin ? 14 : 45
  const width = Math.max(w - left - right, 90),
    x = (f: number) => left + f * width
  const top = thin ? 35 : 44,
    bottom = thin ? 18 : 24
  const height = Math.max(h - 3, top + bottom + (n - 1) * (thin ? 20 : 24))
  const y = (i: number) =>
    n === 1 ? (height + top - bottom) / 2 : top + (i * (height - top - bottom)) / (n - 1)
  const middle = y((n - 1) / 2),
    fork = x(0.07),
    join = x(0.94)
  const inLock = frames.find((f) => f.state === 'merge')
  const coord = omp ? pathX : mpi ? rankX : seqX
  const united = omp && (p === 1 || (frames[0].t.join !== undefined && p >= 0.98))
  const joining = omp ? p >= Math.max(...frames.map((f) => f.t.join ?? f.t.done)) : false
  return (
    <div ref={ref} className="graph">
      <svg
        width="100%"
        height={height}
        role="img"
        aria-label={
          mpi
            ? 'MPI ranks and logical collectives'
            : omp
              ? 'OpenMP fork and join'
              : 'Sequential execution path'
        }
      >
        {points[kind].map(([a, label], i) => {
          const hide =
            thin &&
            (omp ? (w > 680 ? [3, 5, 7] : [1, 3, 4, 5, 7, 8]) : mpi && w < 680 ? [1, 3, 6] : []).includes(
              i,
            )
          return (
            !hide && (
              <text
                key={a}
                className={'caption ' + (label === 'critical' && inLock ? 'focus' : '')}
                x={x(a)}
                y={thin ? 15 : 19}
                textAnchor="middle"
              >
                {label}
              </text>
            )
          )
        })}
        {omp && (
          <>
            <rect
              x={x(0.35)}
              width={width * 0.08}
              y={top - 13}
              height={height - top - bottom + 26}
              fill={inLock ? colors[inLock.i] : '#a69aae'}
              fillOpacity=".08"
              stroke={inLock ? colors[inLock.i] : '#746c83'}
              strokeOpacity=".9"
            />
            {[0.465, 0.6, 0.72].map((f) => (
              <line
                key={f}
                x1={x(f)}
                x2={x(f)}
                y1={top - 14}
                y2={height - bottom + 14}
                stroke="#b6b1c5"
                strokeDasharray="3 4"
              />
            ))}
            <path d={`M${x(0.01)} ${middle}H${fork}M${join} ${middle}H${x(0.98)}`} className="wire" />
          </>
        )}
        {mpi &&
          [0.095, 0.34, 0.524, 0.675, 0.91].map((a) => (
            <line
              key={a}
              x1={x(a)}
              x2={x(a)}
              y1={top - 10}
              y2={height - bottom + 10}
              stroke="#77758b"
              strokeDasharray="2 4"
            />
          ))}
        {frames.map(({ i, lane, state, fraction, count }, idx) => {
          const yy = y(i),
            color = colors[i],
            active = selected === i,
            dim = selected >= 0 && !active
          const [a, b] = coord[state] ?? [0, 0]
          let tx = x(a + (b - a) * fraction),
            ty = yy
          const leftPath = `M${fork} ${middle} C${x(0.107)} ${middle},${x(0.115)} ${yy},${x(0.16)} ${yy}`
          const rightPath = `C${x(0.895)} ${yy},${x(0.906)} ${middle},${join} ${middle}`
          if (omp && state === 'done') tx = x(0.86)
          if (omp && state === 'fork') {
            const u = fraction
            ty = middle + (yy - middle) * u * u * (3 - 2 * u)
            tx =
              fork + width * (3 * 0.037 * (1 - u) ** 2 * u + 3 * 0.045 * (1 - u) * u * u + 0.09 * u ** 3)
          }
          if (omp && joining && p < 0.98) {
            const start = Math.max(...frames.map((f) => f.t.join ?? 1))
            const u = clamp((p - start) / (0.98 - start))
            tx = x(0.86 + 3 * 0.035 * (1 - u) ** 2 * u + 3 * 0.046 * (1 - u) * u * u + 0.08 * u ** 3)
            ty = yy + (middle - yy) * u * u * (3 - 2 * u)
          }
          const key = mpi ? 'R' + i : omp ? 'T' + i : 'S'
          const waiting = ['barrier', 'wait', 'totals', 'lutWait', 'join'].includes(state)
          const packet = mpi && ['scatter', 'reduce', 'exscan', 'allgather', 'gather'].includes(state)
          const dest =
            state === 'gather'
              ? 0
              : state === 'scatter'
                ? i
                : state === 'exscan'
                  ? Math.min(n - 1, i + 1)
                  : (i + 1) % n
          const src = state === 'scatter' ? 0 : i
          return (
            <g
              key={idx}
              className={select ? 'selectable' : ''}
              opacity={dim ? 0.5 : 1}
              role={select ? 'button' : undefined}
              aria-label={key + ' ' + labels[state]}
              tabIndex={select ? 0 : undefined}
              onKeyDown={(e) => {
                if (e.key === 'Enter') select?.(i)
              }}
              onClick={() => select?.(i)}
            >
              <title>
                {key} · {labels[state]} · {Math.floor(spanSize(lane.pixels) * count).toLocaleString()}{' '}
                pixels counted
              </title>
              <rect
                x={0}
                y={yy - 10}
                width={w}
                height={20}
                fill={active ? color : 'transparent'}
                opacity=".09"
              />
              <text x={thin ? 5 : 19} y={yy + 4} fill={color} className="workerId">
                {key}
              </text>
              <path
                d={omp ? leftPath + ' H' + x(0.86) + ' ' + rightPath : `M${x(0.01)} ${yy} H${x(0.98)}`}
                className="wire"
              />
              {(mpi
                ? [0.095, 0.34, 0.524, 0.675, 0.91]
                : omp
                  ? [0.16, 0.35, 0.43, 0.465, 0.6, 0.72, 0.86]
                  : [0.01, 0.11, 0.39, 0.57, 0.72, 0.98]
              ).map((a) => (
                <circle
                  key={a}
                  cx={x(a)}
                  cy={yy}
                  r={mpi ? 3.1 : 2.25}
                  stroke="#9593a9"
                  fill="var(--surface)"
                />
              ))}
              {!(omp && (state === 'init' || united)) && (
                <>
                  <line
                    x1={x(omp ? 0.16 : 0.01)}
                    x2={Math.max(x(omp ? 0.16 : 0.01), Math.min(tx, x(omp ? 0.86 : 0.98)))}
                    y1={yy}
                    y2={yy}
                    stroke={color}
                    opacity=".75"
                  />
                  {packet && (
                    <>
                      <line
                        x1={x((a + b) / 2)}
                        x2={x((a + b) / 2)}
                        y1={y(src)}
                        y2={y(dest)}
                        stroke={color}
                        strokeDasharray="4 3"
                      />
                      <rect
                        x={x((a + b) / 2) - 3}
                        y={y(src) + (y(dest) - y(src)) * fraction - 3}
                        width="6"
                        height="6"
                        fill={color}
                      />
                    </>
                  )}
                  <circle
                    cx={tx}
                    cy={ty}
                    r={thin ? 4.5 : 6}
                    stroke={color}
                    strokeWidth={waiting ? 2 : 1}
                    fill={waiting ? 'var(--surface)' : color}
                  />
                  {state === 'merge' && <circle cx={tx} cy={ty} r="10" fill="none" stroke={color} />}
                </>
              )}
            </g>
          )
        })}
        {omp && (
          <>
            {[fork, join].map((v) => (
              <circle key={v} cx={v} cy={middle} r={3} stroke="#ccc7d9" fill="var(--surface)" />
            ))}
            {(united || frames[0].state === 'init') && (
              <circle
                cx={united ? x(0.94 + 2 * (p - 0.98)) : x(0.015 + 0.055 * frames[0].fraction)}
                cy={middle}
                fill="#e8e6ed"
                r="6"
              />
            )}
          </>
        )}
      </svg>
    </div>
  )
}
