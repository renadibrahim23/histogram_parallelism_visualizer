import { useMemo, useState } from 'react'
import { Check, GitCompareArrows } from 'lucide-react'
import {
  observedOutput,
  names,
  kinds,
  mean,
  difference,
  type Row,
  type Kind,
  type Experiment,
  colors,
  stages,
} from '../shared/data'
import { labels, stage, schedule, snapshot, timeFor, spanSize, type Mode } from './replay'
import { Graph } from './Graph'
import { useClock, Transport } from './controls'
import { Bars, useProgress, Worker } from './Inspector'
import { Raster } from './Viewer'
import type { Picture } from './images'
import { CloudTimings } from './Benchmarks'

function Track({
  pic,
  row,
  output,
  p,
  mode,
}: {
  pic: Picture
  row: Row
  output: Uint8Array
  p: number
  mode: Mode
}) {
  const [sel, setSel] = useState(-1)
  const clock = useClock(0)
  const value = mode === 'Independent' ? clock.p : p
  const { kind, lanes, samples } = row
  const frames = useMemo(() => schedule(kind, lanes, mode === 'Recorded time'), [kind, lanes, mode]).map(
    (m) => snapshot(m, value),
  )
  const hist = useProgress(pic, lanes, frames)
  const active = frames.filter(
    (f) => !['done', 'barrier', 'totals', 'lutWait', 'ready', 'wait', 'join', 'init'].includes(f.state),
  )
  const percent = Math.floor(
    (100 * frames.reduce((n, f) => n + Math.floor(spanSize(f.lane.mapped) * f.mapped), 0)) /
      pic.pixels.length,
  )
  const description = [...new Set(frames.map((f) => labels[f.state]))].join(' · ')
  return (
    <section className="track">
      <div className="panelbar">
        <strong style={{ color: colors[kinds.indexOf(kind)] }}>{names[kind]}</strong>
        <small>
          {row.actual} {kind === 'mpi' ? 'ranks' : kind === 'omp' ? 'threads' : 'worker'}
        </small>
        <span className="grow" />
        <span className="mono">{samples.length ? mean(samples).toFixed(4) + ' ms' : 'Untimed'}</span>
      </div>
      <div className="trackstate">
        <span>{description}</span>
        <small>{active.length} active</small>
      </div>
      <Graph
        kind={kind}
        frames={frames}
        p={value}
        selected={sel}
        select={kind === 'seq' ? undefined : (i) => setSel(i === sel ? -1 : i)}
        small
      />
      {frames[sel] && <Worker frame={frames[sel]} mpi={kind === 'mpi'} />}
      <div className="outputs">
        <div>
          <small>Histogram · {hist.reduce((a, b) => a + b).toLocaleString()}</small>
          <Bars data={hist} max={Math.max(...pic.hist)} color={colors[kinds.indexOf(kind)]} compact />
        </div>
        <div>
          <small>Output · {percent}%</small>
          <Raster pic={pic} data={output} frames={value < 1 ? frames : undefined} />
        </div>
      </div>
      {mode === 'Independent' && <Transport clock={clock} compact />}
    </section>
  )
}
function Heatmap({ pic, rows, outputs }: { pic: Picture; rows: Row[]; outputs: Uint8Array[] }) {
  const [choice, pick] = useState(0)
  const pairs = rows.flatMap((_, i) => rows.flatMap((_, j) => (i < j ? [[i, j]] : [])))
  const [a, b] = pairs[choice] ?? pairs[0]
  const { diff, max, mismatches } = useMemo(() => difference(outputs[a], outputs[b]), [outputs, a, b])
  return (
    <section className="heat">
      <div className="panelbar">
        Output difference <div className="grow" />
        <select aria-label="Difference pair" value={choice} onChange={(e) => pick(+e.target.value)}>
          {pairs.map(([a, b], i) => (
            <option key={i} value={i}>
              {names[rows[a].kind]} vs {names[rows[b].kind]}
            </option>
          ))}
        </select>
      </div>
      <div className="heatbody">
        <div>
          <Raster pic={pic} data={diff} heat />
          <small>Black = Δ0</small>
        </div>
        <div>
          <strong className={mismatches ? 'warn' : 'verified'}>
            {!mismatches && <Check />}
            {mismatches ? 'Outputs differ' : 'Pixel-identical'}
          </strong>
          <p>{mismatches.toLocaleString()} mismatched pixels</p>
          <p>Max |Δ| = {max}</p>
          <small>{pic.pixels.length.toLocaleString()} pixels checked</small>
        </div>
      </div>
    </section>
  )
}
export function Metrics({ rows, base }: { rows: Row[]; base?: Row }) {
  const best = Math.min(
    ...rows.filter((r) => !r.mismatches && r.samples.length).map((r) => mean(r.samples)),
  )
  return (
    <section className="metrics">
      <div className="panelbar">
        Performance <small>Mean time · speedup vs sequential</small>
      </div>
      <table>
        <thead>
          <tr>
            <th>Implementation</th>
            <th>Time</th>
            <th>Speedup</th>
            <th>MP/s</th>
            <th>Profile · µs / worker</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const ms = mean(r.samples),
              fastest = best === ms && !r.mismatches,
              total = Object.values(r.profile).reduce((a, b) => a + b, 0) || 1
            return (
              <tr key={r.kind} className={fastest ? 'fastest' : ''}>
                <td>
                  {names[r.kind]} {fastest ? '· fastest' : ''}
                </td>
                <td>{ms ? ms.toFixed(4) + ' ms' : '—'}</td>
                <td>
                  {ms && base?.samples.length && !base.mismatches && !r.mismatches
                    ? (mean(base.samples) / ms).toFixed(2) + '×'
                    : '—'}
                </td>
                <td>{ms ? ((r.width * r.height) / ms / 1000).toFixed(1) : '—'}</td>
                <td>
                  <div className="profile">
                    {Object.entries(r.profile)
                      .sort(
                        ([a], [b]) =>
                          Number(['Wait', 'Collectives'].includes(a)) -
                          Number(['Wait', 'Collectives'].includes(b)),
                      )
                      .map(([name, n]) => (
                        <i
                          key={name}
                          title={name + ' ' + n.toFixed(3) + ' µs'}
                          style={{
                            width: (100 * n) / total + '%',
                            background:
                              name === 'Wait'
                                ? 'var(--yellow)'
                                : name === 'Collectives'
                                  ? 'var(--blue)'
                                  : 'var(--lav)',
                          }}
                        />
                      ))}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="legend">
        <span>Compute</span>
        <span>Observed wait</span>
        <span>Collectives</span>
        <small>Separate profile · hover for details</small>
      </div>
    </section>
  )
}
export function Compare({
  cloud,
  exp,
  pic,
  counts,
  selected,
  setSelected,
  origin,
}: {
  cloud: boolean
  exp?: Experiment
  pic: Picture
  counts: Record<Kind, number>
  selected: Kind[]
  setSelected: (k: Kind[]) => void
  origin: string
}) {
  const [mode, change] = useState<Mode>('Stage sync')
  const clock = useClock(0.25)
  const rows = useMemo(
    () =>
      kinds.flatMap((k) =>
        selected.includes(k)
          ? (exp?.rows.filter((r) => r.kind === k && r.workers === counts[k]) ?? [])
          : [],
      ),
    [exp, selected, counts.omp, counts.mpi],
  )
  const outputs = useMemo(() => rows.map((r) => observedOutput(pic.pixels, r)), [rows, pic])
  const valid = rows.length === selected.length
  const available = valid && rows.every((r) => r.samples.length > 0)
  const playback = mode === 'Recorded time' && !available ? 'Stage sync' : mode
  const allEqual = useMemo(
    () =>
      outputs.length >= 2 && outputs.slice(1).every((out) => out.every((v, i) => v === outputs[0][i])),
    [outputs],
  )
  return (
    <div className="compare scroll">
      <div className="subbar">
        <GitCompareArrows />
        <strong>Compare</strong>
        {kinds.map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={selected.includes(k)}
              disabled={selected.includes(k) && selected.length === 2}
              onChange={() =>
                setSelected(selected.includes(k) ? selected.filter((x) => x !== k) : [...selected, k])
              }
            />
            {names[k]}
          </label>
        ))}
        <span className="grow" />
        <small>
          {pic.name} · {origin}
        </small>
        <select
          aria-label="Comparison playback mode"
          value={playback}
          onChange={(e) => {
            clock.play(false)
            clock.seek(0)
            change(e.target.value as Mode)
          }}
        >
          <option>Stage sync</option>
          <option disabled={!available}>Recorded time</option>
          <option>Independent</option>
        </select>
      </div>
      {pic.guided ? (
        <div className="empty">
          Select a photographic sample to compare the three 8-bit implementations.
        </div>
      ) : !valid ? (
        <div className="empty">
          {cloud
            ? 'Choose Run on server to compare the selected implementations on this image.'
            : import.meta.env.MODE === 'native'
              ? 'Click Run to capture all selected implementations.'
              : 'Choose a recorded sample in the image explorer or use local mode with this image.'}
        </div>
      ) : (
        <>
          <div className="tracks">
            {rows.map((r, i) => (
              <Track
                key={r.kind + r.workers + playback + exp?.date}
                pic={pic}
                row={r}
                output={outputs[i]}
                mode={playback}
                p={playback === 'Recorded time' ? timeFor(r, rows, clock.p) : clock.p}
              />
            ))}
          </div>
          {playback !== 'Independent' && (
            <Transport clock={clock} recorded={playback === 'Recorded time'} />
          )}
          <div className="explain">
            <span>
              {playback === 'Recorded time'
                ? 'Relative duration from measured means · trace events scaled within each run'
                : playback === 'Independent'
                  ? 'Independent walkthroughs · controls per implementation'
                  : stages[stage(clock.p)] + ' · shared logical stages, expanded for teaching'}{' '}
              · MPI packets illustrate collectives
            </span>
            <strong className={allEqual ? 'verified' : 'warn'}>
              {allEqual ? 'All outputs identical' : 'Mismatch detected'}
            </strong>
          </div>
          <div className="checks">
            <Heatmap key={selected.join()} pic={pic} rows={rows} outputs={outputs} />
            {cloud ? (
              <CloudTimings rows={rows} />
            ) : (
              <Metrics rows={rows} base={exp?.rows.find((r) => r.kind === 'seq')} />
            )}
          </div>
        </>
      )}
    </div>
  )
}
