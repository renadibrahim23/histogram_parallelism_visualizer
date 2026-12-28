import { useState } from 'react'
import { ChartLine, Download } from 'lucide-react'
import { mean, stdev, names, kinds, colors, type Experiment, type Row } from '../shared/data'
import { save } from './images'
function metric(r: Row, rows: Row[], field: string) {
  const one = rows.find((x) => x.kind === r.kind && x.actual === 1)
  const speed = one ? mean(one.samples) / mean(r.samples) : NaN
  switch (field) {
    case 'Speedup':
      return speed
    case 'Efficiency':
      return (speed / r.actual) * 100
    case 'Time':
      return mean(r.samples)
    default:
      return (r.width * r.height) / 1000 / mean(r.samples)
  }
}
function Plot({ rows, field, ideal }: { rows: Row[]; field: string; ideal: boolean }) {
  const workers = [...new Set(rows.map((r) => r.actual))].sort((a, b) => a - b)
  const ref = field === 'Speedup' || field === 'Efficiency'
  const maxWorkers = Math.max(2, ...workers),
    top =
      Math.max(
        0.01,
        ...rows.map((r) => metric(r, rows, field)).filter(Number.isFinite),
        ref && ideal ? (field === 'Speedup' ? maxWorkers : 100) : 0,
      ) * 1.1
  const x = (v: number) => 62 + ((v - 1) / (maxWorkers - 1)) * 470,
    y = (v: number) => 204 - (184 * v) / top
  return (
    <div className="plot">
      <div className="panelbar">
        {field}
        <small>
          {
            (
              { Time: 'ms', Speedup: 'T₁ / Tₚ', Efficiency: '%', Throughput: 'MP/s' } as Record<
                string,
                string
              >
            )[field]
          }
        </small>
      </div>
      <svg viewBox="0 0 560 250">
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <g key={v}>
            <line className="gridline" x1={62} x2={532} y1={y(v * top)} y2={y(v * top)} />
            <text x="52" y={y(v * top) + 4} textAnchor="end">
              {+(v * top).toFixed(top < 1 ? 3 : 1)}
            </text>
          </g>
        ))}
        {workers.map((v) => (
          <text key={v} x={x(v)} y={223} textAnchor="middle">
            {v}
          </text>
        ))}
        <text x="300" y="245" textAnchor="middle">
          workers
        </text>
        {ideal && ref && (
          <line
            x1="62"
            x2="532"
            y1={y(field === 'Speedup' ? 1 : 100)}
            y2={y(field === 'Speedup' ? maxWorkers : 100)}
            stroke="#bdbaca"
            strokeDasharray="5 5"
          />
        )}
        {kinds.map((k, i) => {
          const points = rows
            .filter((r) => r.kind === k)
            .map((r) => ({ x: x(r.actual), v: metric(r, rows, field), r }))
            .filter((a) => isFinite(a.v))
            .sort((a, b) => a.x - b.x)
          return (
            <g key={k} stroke={colors[i]}>
              {k === 'seq' && !ref && points.length > 0 && (
                <line x1={62} x2={532} y1={y(points[0].v)} y2={y(points[0].v)} strokeDasharray="2 4" />
              )}
              <polyline
                points={points.map((a) => a.x + ',' + y(a.v)).join(' ')}
                fill="none"
                strokeWidth="2"
              />
              {points.map((a) => (
                <circle key={a.x} cx={a.x} cy={y(a.v)} r={4} fill={colors[i]}>
                  <title>
                    {names[k]} · {a.r.actual} · {a.v.toFixed(4)}
                  </title>
                </circle>
              ))}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
function exportData(e: Experiment, format: 'csv' | 'json') {
  const fields = [
    'context',
    'measurement_note',
    'implementation',
    'requested',
    'actual',
    'trial',
    'ms',
    'width',
    'height',
    'warmups',
    'date',
    'cpu',
    'compiler',
    'flags',
    'input_sha256',
    'mismatches',
  ]
  const csv = [
    fields,
    ...e.rows.flatMap((r) =>
      r.samples.map((t, i) => [
        e.execution === 'cloud' ? 'shared-cloud-demo' : (e.execution ?? 'recorded-native'),
        e.notice ?? 'Native kernel timing',
        names[r.kind],
        r.workers,
        r.actual,
        i + 1,
        t,
        r.width,
        r.height,
        e.warmup,
        e.date,
        e.cpu,
        r.compiler,
        r.flags,
        e.hash,
        r.mismatches,
      ]),
    ),
  ]
  const content =
    format === 'csv'
      ? csv.map((r) => r.map((x) => JSON.stringify(x)).join(',')).join('\n')
      : JSON.stringify(e, null, 2)
  save(URL.createObjectURL(new Blob([content], { type: 'text/plain' })), 'in-parallel.' + format)
}
export interface Protocol {
  counts: string
  repeats: number
  warmup: number
}
export function CloudTimings({ rows }: { rows: Row[] }) {
  return (
    <section className="metrics">
      <div className="panelbar">
        Shared CPU demo <small>Kernel time only · no scalability conclusions</small>
      </div>
      <table>
        <thead>
          <tr>
            <th>Implementation</th>
            <th>Workers</th>
            <th>Mean ms</th>
            <th>Trials (ms)</th>
            <th>Output</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.kind}>
              <td>{names[r.kind]}</td>
              <td>{r.actual}</td>
              <td>{mean(r.samples).toFixed(4)}</td>
              <td>{r.samples.map((t) => t.toFixed(4)).join(' · ')}</td>
              <td className={r.mismatches ? 'warn' : 'verified'}>{r.mismatches || 'Verified'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
export function Benchmarks({
  cloud,
  exp,
  origin,
  local,
  settings,
  configure,
}: {
  cloud: boolean
  exp?: Experiment
  origin: string
  local: boolean
  settings: Protocol
  configure: (s: Protocol) => void
}) {
  const [field, set] = useState('Speedup'),
    [ideal, toggle] = useState(true)
  const rows = exp?.rows.filter((r) => r.samples.length) ?? []
  const first = rows[0],
    baseline = rows.find((r) => r.kind === 'seq')
  const [open, view] = useState('')
  return (
    <div className="bench scroll">
      <div className="subbar">
        <ChartLine />
        <strong>{origin}</strong>
        <span>{exp?.name}</span>
        <div className="grow" />
        {(['csv', 'json'] as const).map((f) => (
          <button
            className="flat"
            key={f}
            disabled={!rows.length}
            onClick={() => exp && exportData(exp, f)}
          >
            <Download />
            {f.toUpperCase()}
          </button>
        ))}
      </div>
      {local && (
        <div className="subbar settings">
          <label>
            Worker sweep
            <input
              type="text"
              value={settings.counts}
              onChange={(e) => configure({ ...settings, counts: e.target.value })}
            />
          </label>
          {(['repeats', 'warmup'] as const).map((k) => (
            <label key={k}>
              {k === 'repeats' ? 'Repetitions' : 'Warm-up'}
              <input
                type="number"
                value={settings[k]}
                min={k === 'repeats' ? 1 : 0}
                max={k === 'repeats' ? 100 : 20}
                onChange={(e) => configure({ ...settings, [k]: +e.target.value })}
              />
            </label>
          ))}
        </div>
      )}
      {cloud ? (
        <>
          <div className="metadata">
            Run on server tests Sequential, OpenMP and MPI with one warm-up and three timed trials each.
            CPU quotas and other workloads affect timings. Use the browser demo for recorded scalability
            graphs or run a local sweep.
            {exp && first && (
              <>
                <br />
                {first.width} × {first.height} · {first.compiler} · {exp.platform} ·{' '}
                {new Date(exp.date).toLocaleString()}
              </>
            )}
          </div>
          {first && <CloudTimings rows={rows} />}
        </>
      ) : !first || !exp ? (
        <div className="empty">
          {local
            ? 'Run a sweep to collect fresh measurements.'
            : 'Choose a recorded image to explore benchmarks. Custom benchmarks require local mode.'}
        </div>
      ) : (
        <>
          <div className="metadata">
            {exp.cpu} · {exp.logical} logical CPUs · {exp.platform} · {first.compiler} · {first.build} ·{' '}
            {first.flags}
            <br />
            {first.width} × {first.height} px · {exp.warmup} warm-ups · {exp.repeats} runs ·{' '}
            {new Date(exp.date).toLocaleString()} ·{' '}
            {Array.from(new Set(rows.map((r) => r.runtime))).join(' / ')}
          </div>
          <div className="subbar">
            {kinds.map((k, i) => (
              <span key={k} style={{ color: colors[i] }}>
                {names[k]}
              </span>
            ))}
            <span className="grow" />
            <label>
              <input type="checkbox" checked={ideal} onChange={(e) => toggle(e.target.checked)} />
              Ideal reference
            </label>
            <select aria-label="Scalability metric" value={field} onChange={(e) => set(e.target.value)}>
              {['Speedup', 'Efficiency', 'Throughput'].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </div>
          <div className="plots">
            <Plot field="Time" rows={rows} ideal={false} />
            <Plot field={field} rows={rows} ideal={ideal} />
          </div>
          <div className="panelbar">
            Measurements <small>Select a row for raw trials and stage profile</small>
          </div>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  {[
                    'Implementation',
                    'Req / actual',
                    'Mean ms',
                    'σ ms',
                    'Min ms',
                    'vs seq',
                    'vs 1',
                    'Efficiency',
                    'MP/s',
                    'Output',
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const ms = mean(r.samples),
                    speed = metric(r, rows, 'Speedup'),
                    id = r.kind + r.actual
                  return (
                    <RunRow
                      key={id}
                      r={r}
                      onClick={() => view(open === id ? '' : id)}
                      open={open === id}
                      ms={ms}
                      speed={speed}
                      baseline={baseline}
                    />
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="metadata">
            Timed kernel only, excluding image I/O and launch. MPI includes collectives and uses the
            slowest rank per trial. Efficiency uses the same implementation’s one-worker baseline. Missing
            baselines are shown as —. Stage profiles are separate instrumented runs.
          </div>
        </>
      )}
    </div>
  )
}
function RunRow({
  r,
  onClick,
  open,
  ms,
  speed,
  baseline,
}: {
  r: Row
  onClick: () => void
  open: boolean
  ms: number
  speed: number
  baseline?: Row
}) {
  return (
    <>
      <tr onClick={onClick} className="clickrow">
        <td>
          <button style={{ color: colors[kinds.indexOf(r.kind)] }}>
            {names[r.kind]} {open ? '−' : '+'}
          </button>
        </td>
        <td>
          {r.workers} / {r.actual}
        </td>
        <td>{ms.toFixed(4)}</td>
        <td>{stdev(r.samples).toFixed(4)}</td>
        <td>{Math.min(...r.samples).toFixed(4)}</td>
        <td>{baseline ? (mean(baseline.samples) / ms).toFixed(2) + '×' : '—'}</td>
        <td>{speed ? speed.toFixed(2) + '×' : '—'}</td>
        <td>{speed ? ((speed / r.actual) * 100).toFixed(1) + '%' : '—'}</td>
        <td>{((r.width * r.height) / 1000 / ms).toFixed(1)}</td>
        <td className={r.mismatches ? 'warn' : 'verified'}>{r.mismatches || 'Identical'}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={10} className="trials">
            Trials (ms) · {r.samples.map((v) => v.toFixed(5)).join('  ')}
            <br />
            Profile (µs per worker) ·{' '}
            {Object.entries(r.profile)
              .map(([k, v]) => k + ' ' + v.toFixed(2))
              .join('  ·  ')}
          </td>
        </tr>
      )}
    </>
  )
}
