import { createRoot } from 'react-dom/client'
import { Fragment, useState, useRef, useEffect, useMemo, type PointerEvent, type ReactNode } from 'react'
import {
  PanelsTopLeft,
  Image as ImageIcon,
  Workflow,
  Settings2,
  ChartColumn,
  GitCompareArrows,
  CodeXml,
  Play,
  Upload,
  X,
  FolderOpen,
  Square,
  Check,
  ChevronDown,
  Columns2,
} from 'lucide-react'
import {
  observedOutput,
  histogram,
  colors,
  choices,
  kinds,
  names,
  clamp,
  guide,
  type Experiment,
  type Kind,
} from '../shared/data'
import { load, example, samples, run, type Picture } from './images'
import { remote as configuredRemote, expiresAt, probe, remoteRun } from './cloud'
import { limits, validShape } from '../shared/cloud'
import { useClock, Transport, Icon, PanelTools, usePreference } from './controls'
import { describeStage, schedule, snapshot, labels, serialLane, progress, type Snapshot } from './replay'
import { Graph } from './Graph'
import { Viewer } from './Viewer'
import { Inspector, Worker } from './Inspector'
import { Compare } from './Compare'
import { Benchmarks, type Protocol } from './Benchmarks'
import { Source } from './Source'
import './style.css'

const tabs = ['Workspace', 'Compare', 'Benchmarks', 'Source.cpp'] as const
const tabIcons = [PanelsTopLeft, GitCompareArrows, ChartColumn, CodeXml]
type Tab = (typeof tabs)[number]
type Panel = 'image' | 'intensity' | 'trace'
const local = import.meta.env.MODE === 'native'
const defaultCounts = { seq: 1, omp: 4, mpi: 4 }
const defaults = { width: 63, height: 59, hidden: [] as Panel[] }
const defaultProtocol = { counts: '1,2,3,4,8', repeats: 20, warmup: 3 }
function Guided({ pic, frame, p }: { pic: Picture; frame: Snapshot; p: number }) {
  const read = Math.floor(frame.count * 16 + 1e-7),
    mapped = Math.floor(frame.mapped * 16 + 1e-7)
  const prefix = Math.floor(progress(p, 0.5, 0.64) * 8 + 1e-7),
    lut = Math.floor(progress(p, 0.64, 0.74) * 8 + 1e-7)
  const bins = [1, 2, 3, 4, 5, 6, 7, 8]
  return (
    <div className="guided">
      <div className="matrix">
        {Array.from(guide).map((v, i) => (
          <b key={i} className={i === read - 1 ? 'reading' : i < read ? 'used' : ''}>
            {v}
          </b>
        ))}
      </div>
      <div>
        <span>L = 20 · N = 16</span>
        <table>
          <tbody>
            <tr>
              <td>v</td>
              {bins.map((v) => (
                <td key={v}>{v}</td>
              ))}
            </tr>
            <tr>
              <td>H</td>
              {bins.map((v) => (
                <td key={v}>{guide.slice(0, read).filter((a) => a === v).length}</td>
              ))}
            </tr>
            <tr>
              <td>Σ</td>
              {bins.map((v) => (
                <td key={v}>{prefix >= v ? pic.cumulative[v] : '·'}</td>
              ))}
            </tr>
            <tr>
              <td>LUT</td>
              {bins.map((v) => (
                <td key={v}>{lut >= v ? pic.lut[v] : '·'}</td>
              ))}
            </tr>
          </tbody>
        </table>
        <span>floor(20 × Σ / 16)</span>
      </div>
      <div className="matrix">
        {Array.from(pic.out).map((v, i) => (
          <b key={i} className={i === mapped - 1 ? 'reading' : ''}>
            {i < mapped ? v : '·'}
          </b>
        ))}
      </div>
    </div>
  )
}
function App() {
  const [tab, openTab] = useState<Tab>('Workspace')
  const [side, panel] = useState(''),
    [kind, setKind] = useState<Kind>('omp')
  const [standardCounts, setCounts] = useState(defaultCounts)
  const [cloudCounts, setCloudCounts] = useState({
    seq: 1,
    omp: limits.maxWorkers as number,
    mpi: limits.maxWorkers as number,
  })
  const [selected, select] = useState<Kind[]>([...kinds])
  const [layout, resize] = usePreference('ip:layout', defaults)
  const [full, max] = useState<Panel | null>(null)
  const [fit, fitMode] = usePreference<'cover' | 'contain'>('ip:fit', 'cover')
  const [live, reveal] = usePreference('ip:live', true)
  const [pic, setPic] = useState<Picture>(example)
  const [standard, result] = useState<Experiment>()
  const [cloudResult, setCloudResult] = useState<Experiment>()
  const [connection, setConnection] = useState<'off' | 'checking' | 'online'>('off')
  const [remote, setRemote] = useState(configuredRemote)
  const cloud = connection === 'online' && !pic.guided
  const exp = cloud ? cloudResult : standard
  const counts = cloud ? cloudCounts : standardCounts
  const canRun = local || cloud
  const [native, isNative] = useState(false),
    [ready, connected] = useState(false)
  const [splitSource, split] = useState(true)
  const [pixel, pick] = useState(0),
    [pinned, pin] = useState(false)
  const [sel, choose] = useState(-1)
  const [error, warn] = useState(''),
    [busy, work] = useState(false),
    [loading, setLoading] = useState(true)
  const [started, start] = useState(false),
    [iteration, reset] = useState(0)
  const [protocol, configure] = useState<Protocol>(defaultProtocol)
  const clock = useClock(0.28)
  const transport = {
    ...clock,
    seek: (value: number) => {
      start(true)
      clock.seek(value)
    },
  }
  const file = useRef<HTMLInputElement>(null),
    area = useRef<HTMLDivElement>(null)
  const cancel = useRef<AbortController | null>(null),
    generation = useRef(0)
  const current = exp?.rows.find((r) => r.kind === kind && r.workers === counts[kind])
  const lanes = useMemo(() => current?.lanes ?? [serialLane(pic.pixels.length)], [current, pic])
  const output = useMemo(() => (current ? observedOutput(pic.pixels, current) : pic.out), [pic, current])
  const inspected = useMemo(
    () => (current?.mismatches ? { ...pic, out: output, after: histogram(output) } : pic),
    [pic, output, current],
  )
  const frames = useMemo(() => schedule(current?.kind ?? 'seq', lanes), [current, lanes]).map((m) =>
    snapshot(m, clock.p),
  )
  const worker = current ? frames[sel] : undefined
  const missing = !current && (kind !== 'seq' || cloud)
  const origin = cloud
    ? exp
      ? 'Live C++ · shared cloud demo'
      : 'Cloud demo · awaiting run'
    : native
      ? 'Measured locally'
      : exp
        ? 'Recorded benchmark'
        : 'Browser walkthrough'
  const title = kind === 'mpi' ? 'MPI ranks' : kind === 'omp' ? 'OpenMP threads' : 'Sequential path'
  const owner = frames.find((f) => f.state === 'merge')
  const focus = worker ?? owner ?? frames[0]
  function switchTab(t: Tab) {
    clock.play(false)
    openTab(t)
    max(null)
    warn('')
  }
  function resetPlayback(p = 0) {
    clock.play(false)
    clock.seek(p)
    choose(-1)
    start(false)
  }
  function fallback(message = '') {
    setConnection('off')
    setCloudResult(undefined)
    if (!standard) {
      setKind('seq')
      if (tab === 'Compare' || tab === 'Benchmarks') switchTab('Workspace')
    }
    resetPlayback(0.28)
    reset((i) => i + 1)
    warn(message)
  }
  useEffect(() => {
    if (!remote || !Number.isFinite(expiresAt)) return
    const timer = window.setTimeout(() => {
      setRemote('')
      if (connection !== 'off') {
        cancel.current?.abort()
        fallback('The live preview has ended. Browser demo restored.')
      }
    }, Math.max(0, expiresAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [remote, connection, standard, tab])
  async function toggleRemote() {
    if (connection === 'online') {
      fallback()
      return
    }
    setConnection('checking')
    warn('')
    try {
      await probe()
      setConnection('online')
      resetPlayback(0)
      reset((i) => i + 1)
    } catch {
      setConnection('off')
      warn('Live C++ may be waking up. The browser demo is available. Try again in about a minute.')
    }
  }
  async function change(src: number | File) {
    cancel.current?.abort()
    const id = ++generation.current
    warn('')
    panel('')
    setLoading(true)
    try {
      const data = src === -2 ? { pic: example(), exp: undefined } : await load(src)
      if (generation.current !== id) return
      setPic(data.pic)
      result(data.exp)
      setCloudResult(undefined)
      isNative(false)
      if (data.exp)
        setCounts((old) => ({
          ...old,
          omp: choices.includes(old.omp) ? old.omp : 4,
          mpi: choices.includes(old.mpi) ? old.mpi : 4,
        }))
      if (!data.exp && (connection !== 'online' || src === -2)) setKind('seq')
      else if (pic.guided) setKind('omp')
      if (src === -2) {
        switchTab('Workspace')
        resize(defaults)
        reveal(true)
      }
      if (typeof src !== 'number' && tab === 'Compare' && !canRun) switchTab('Workspace')
      pin(false)
      pick(Math.floor(data.pic.height / 2) * data.pic.width + Math.floor(data.pic.width / 2))
      resetPlayback(src === -2 ? 0 : 0.28)
      reset((i) => i + 1)
    } catch (e) {
      warn(String(e))
    } finally {
      if (id === generation.current) setLoading(false)
    }
  }
  useEffect(() => {
    void change(0)
    if (local)
      fetch(import.meta.env.BASE_URL + 'api/run')
        .then((r) => r.json())
        .then((x) => connected(x.ready))
        .catch(() => connected(false))
  }, [])
  useEffect(() => {
    if (clock.playing) start(true)
  }, [clock.playing])
  function showSide(name: string) {
    panel(side === name ? '' : name)
  }
  function tool(k: Panel) {
    const hidden = layout.hidden.includes(k)
    return (
      <PanelTools
        full={full === k}
        hidden={hidden}
        expand={() => {
          max(full === k ? null : k)
          resize({ ...layout, hidden: layout.hidden.filter((x) => x !== k) })
        }}
        hide={() => {
          max(null)
          resize({
            ...layout,
            hidden: hidden ? layout.hidden.filter((x) => x !== k) : [...layout.hidden, k],
          })
        }}
      />
    )
  }
  function drag(e: PointerEvent, axis: 'width' | 'height') {
    const r = area.current!.getBoundingClientRect()
    const move = (ev: globalThis.PointerEvent) => {
      const ratio = axis === 'width' ? (ev.clientX - r.left) / r.width : (ev.clientY - r.top) / r.height
      resize({
        ...layout,
        [axis]: clamp(ratio * 100, axis === 'width' ? 40 : 28, axis === 'width' ? 76 : 75),
      })
    }
    window.addEventListener('pointermove', move)
    function end() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
    }
    window.addEventListener('pointerup', end)
  }
  async function launch() {
    if (busy) {
      cancel.current?.abort()
      return
    }
    warn('')
    if (canRun && !pic.guided) {
      if (cloud && !validShape(pic.width, pic.height)) {
        fallback(
          'Live runs accept up to 2,097,152 pixels and 4,096 per side. The image stays in your browser.',
        )
        return
      }
      const controller = new AbortController()
      cancel.current = controller
      work(true)
      clock.play(false)
      try {
        const sweep = local && tab === 'Benchmarks'
        const numbers = [...new Set([1, ...protocol.counts.split(',').map(Number)])].sort((a, b) => a - b)
        if (
          sweep &&
          (!numbers.every((x) => Number.isInteger(x) && x >= 1 && x <= 16) || protocol.repeats < 1)
        )
          throw Error('Use worker counts 1–16 and at least one repetition')
        const requested = sweep
          ? kinds
          : cloud && tab === 'Benchmarks'
            ? kinds
            : tab === 'Compare'
              ? [...new Set<Kind>(['seq', ...selected])]
              : [kind]
        const configs = requested.flatMap((k) =>
          (k === 'seq' ? [1] : sweep ? numbers : [counts[k]]).map((workers) => ({ kind: k, workers })),
        )
        const next = cloud
          ? await remoteRun(pic, configs, controller.signal)
          : await run(pic, configs, protocol.repeats, protocol.warmup, controller.signal)
        if (controller.signal.aborted) return
        if (cloud) setCloudResult(next)
        else {
          result({ ...next, execution: 'local' })
          isNative(true)
        }
        choose(-1)
        if (next.rows.some((row) => row.mismatches))
          warn('Output mismatch detected. Inspect Compare before interpreting times.')
      } catch (e) {
        if (!controller.signal.aborted) {
          if (cloud)
            fallback(
              (e instanceof Error && e.message === 'Demo rate limit reached.'
                ? 'Demo rate limit reached.'
                : 'Live C++ unavailable.') +
                ' Browser demo restored. No upload will be retried automatically.',
            )
          else warn(String(e))
        }
        return
      } finally {
        work(false)
      }
    }
    if (tab === 'Compare' || tab === 'Benchmarks') return
    resetPlayback()
    start(true)
    clock.play(true)
  }
  const width = layout.hidden.includes('image')
    ? 44
    : layout.hidden.includes('intensity')
      ? 44
      : layout.width
  const isFull = Boolean(full)
  const hidden = (id: Panel) => layout.hidden.includes(id)
  const col = full
    ? '1fr'
    : hidden('image')
      ? '40px 1fr'
      : hidden('intensity')
        ? '1fr 40px'
        : width + '% 1fr'
  const row = full ? '1fr' : hidden('trace') ? '1fr 40px' : layout.height + '% 1fr'
  function workers(k: Kind) {
    if (k === 'seq') return null
    return (
      <select
        aria-label={k === 'omp' ? 'Thread count' : 'Process count'}
        disabled={busy || pic.guided}
        value={counts[k]}
        onChange={(e) => {
          const update = cloud ? setCloudCounts : setCounts
          update({ ...counts, [k]: +e.target.value })
          resetPlayback(0.28)
        }}
      >
        {(canRun ? Array.from({ length: cloud ? limits.maxWorkers : 16 }, (_, i) => i + 1) : choices).map(
          (n) => (
            <option value={n} key={n}>
              {n} {k === 'omp' ? 'thread' : 'rank'}
              {n === 1 ? '' : 's'}
            </option>
          ),
        )}
      </select>
    )
  }
  const upload = () => file.current?.click()
  const imageSide = () => showSide('Images')
  function chooseWorker(id: number) {
    choose(id)
    if (id >= 0 && hidden('intensity'))
      resize({ ...layout, hidden: layout.hidden.filter((h) => h !== 'intensity') })
  }
  function section(id: Panel, content: ReactNode) {
    if (isFull && full !== id) return null
    return (
      <section className={'panel ' + id + (hidden(id) ? ' collapsed' : '')}>
        {hidden(id) ? (
          <button onClick={() => resize({ ...layout, hidden: layout.hidden.filter((h) => h !== id) })}>
            + Restore {id}
          </button>
        ) : (
          content
        )}
      </section>
    )
  }
  const graph = (
    <>
      <div className="panelbar" onDoubleClick={() => max(full === 'trace' ? null : 'trace')}>
        <Workflow />
        <strong>Execution trace</strong>
        <small className="tracelabel">
          {missing ? 'No trace' : current ? 'Trace replay · expanded stages' : 'Guided walkthrough'}{' '}
          {kind === 'mpi' ? '· logical packets' : ''}
        </small>
        <span className="grow" />
        {!missing && (
          <>
            <small className="operation">{describeStage(kind, focus.state)}</small>
            <span className="stage">
              {owner ? 'T' + owner.i + ' in critical' + (worker && worker !== owner ? ' · ' : '') : ''}
              {!owner || (worker && worker !== owner) ? labels[focus.state] : ''}
            </span>
          </>
        )}
        {tab === 'Workspace' && tool('trace')}
      </div>
      {missing ? (
        <div className="empty">
          {cloud
            ? 'Choose Run on server to execute this image with native C++.'
            : local
              ? 'Run this configuration to record its execution.'
              : 'Choose a sample for recorded parallel execution or switch to Sequential for a walkthrough.'}
        </div>
      ) : (
        <>
          <Graph
            kind={kind}
            frames={frames}
            p={clock.p}
            selected={sel}
            select={kind === 'seq' ? undefined : (i) => chooseWorker(i === sel ? -1 : i)}
          />
          {worker && (full === 'trace' || tab === 'Source.cpp') && (
            <Worker frame={worker} mpi={kind === 'mpi'} />
          )}
          <Transport clock={transport} guide={pic.guided} />
        </>
      )}
    </>
  )
  const disabled = pic.guided
    ? tab === 'Compare' || tab === 'Benchmarks'
    : cloud
      ? false
      : local
        ? !ready
        : tab === 'Benchmarks' || missing
  return (
    <main
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const f = e.dataTransfer.files[0]
        if (f) void change(f)
      }}
    >
      <input
        hidden
        type="file"
        accept="image/png,image/jpeg,image/webp,image/bmp"
        ref={file}
        onChange={(e) => {
          if (e.target.files?.[0]) void change(e.target.files[0])
          e.target.value = ''
        }}
      />
      <aside className="rail">
        <button className="brand" aria-label="Open workspace" onClick={() => switchTab('Workspace')}>
          <i />
          <i />
        </button>
        <Icon name="Image explorer" onClick={imageSide} active={side === 'Images'}>
          <FolderOpen />
        </Icon>
        <Icon
          name="Algorithm visualization"
          active={side === 'Execution'}
          onClick={() => {
            switchTab('Workspace')
            showSide('Execution')
          }}
        >
          <Workflow />
        </Icon>
        <Icon
          name="Compare implementations"
          active={tab === 'Compare'}
          onClick={() => switchTab('Compare')}
        >
          <GitCompareArrows />
        </Icon>
        <Icon name="Source code" active={tab === 'Source.cpp'} onClick={() => switchTab('Source.cpp')}>
          <CodeXml />
        </Icon>
        <Icon name="Benchmarks" active={tab === 'Benchmarks'} onClick={() => switchTab('Benchmarks')}>
          <ChartColumn />
        </Icon>
        <div className="grow" />
        <Icon name="Settings" active={side === 'Settings'} onClick={() => showSide('Settings')}>
          <Settings2 />
        </Icon>
      </aside>
      {side && (
        <aside className="drawer">
          <div className="panelbar">
            {side}
            <span className="grow" />
            <Icon name="Close panel" onClick={() => panel('')}>
              <X />
            </Icon>
          </div>
          {side === 'Images' ? (
            <>
              <button className="flat" onClick={upload}>
                <Upload />
                Upload image
              </button>
              {samples.map((s, i) => {
                const box = s.lol?.panel
                return (
                  <Fragment key={s.name}>
                    {s.lol && !samples[i - 1]?.lol && (
                      <div className="collection">
                        LOL · Low light<small>Report inputs · 528 × 352</small>
                      </div>
                    )}
                    <button
                      className={'sample ' + (pic.sample === i ? 'chosen' : '')}
                      onClick={() => change(i)}
                      aria-pressed={pic.sample === i}
                    >
                      {box && s.lol ? (
                        <>
                          <svg
                            className="scene"
                            aria-hidden="true"
                            viewBox={[box.x, box.y, box.width, box.height].join(' ')}
                          >
                            <image href={s.url} width={box.fullWidth} height={box.fullHeight} />
                          </svg>
                          <span>
                            {s.lol.title}
                            <small>our485 / {s.lol.id}</small>
                          </span>
                        </>
                      ) : (
                        <>
                          <img src={s.url} alt="" />
                          {s.name}
                        </>
                      )}
                    </button>
                  </Fragment>
                )
              })}
              <button className="sample" onClick={() => change(-2)}>
                4 × 4 guided example
              </button>
              <p>
                Drop an image anywhere.{' '}
                {remote
                  ? 'Images stay on this device until you choose Run on server.'
                  : 'Uploads stay in your browser or local runner.'}
              </p>
              {native && pic.sample >= 0 && (
                <button className="flat" onClick={() => change(pic.sample)}>
                  Restore recordings
                </button>
              )}
            </>
          ) : side === 'Execution' ? (
            <>
              <p>{title}</p>
              {!missing && <p>{describeStage(kind, focus.state)}</p>}
              {!missing &&
                frames.map((f) => (
                  <button
                    key={f.i}
                    style={{ color: colors[f.i] }}
                    disabled={kind === 'seq'}
                    className="sample"
                    onClick={() => chooseWorker(f.i)}
                  >
                    {kind === 'mpi' ? 'R' : kind === 'seq' ? 'S' : 'T'}
                    {f.i} · {labels[f.state]}
                  </button>
                ))}
              {worker && kind !== 'seq' && <Worker frame={worker} mpi={kind === 'mpi'} />}
              <p>
                Replay expands short steps. Thread merge order follows the trace. MPI packets illustrate
                the operation, not network routes.
              </p>
              <button className="flat" onClick={() => change(-2)}>
                Try 4 × 4
              </button>
            </>
          ) : (
            <>
              <label>
                <input type="checkbox" checked={live} onChange={() => reveal(!live)} />
                Progressive reveal
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={fit === 'contain'}
                  onChange={() => fitMode(fit === 'cover' ? 'contain' : 'cover')}
                />
                Fit whole image
              </label>
              <button
                className="flat"
                onClick={() => {
                  resize(defaults)
                  max(null)
                  panel('')
                }}
              >
                Reset panel layout
              </button>
              <p>
                {local
                  ? ready
                    ? 'Native runners ready. Run measures locally.'
                    : 'Build the native runners and reload.'
                  : cloud
                    ? 'Live native demo. Each run sends grayscale pixels, dimensions and worker settings. The original file, filename and EXIF data stay on this device.'
                    : 'Static demo. Samples use recorded native traces. Uploads use a sequential TypeScript walkthrough.'}
              </p>
            </>
          )}
        </aside>
      )}
      <div className="desk">
        <nav>
          {tabs.map((t, i) => {
            const I = tabIcons[i]
            return (
              <button key={t} onClick={() => switchTab(t)} className={tab === t ? 'chosen' : ''}>
                <I />
                {t}
              </button>
            )
          })}
          <span className="grow" />
          {remote && (
            <button
              className="remote-toggle"
              disabled={
                connection === 'checking' ||
                loading ||
                busy ||
                (pic.guided && !cloud && connection === 'off')
              }
              onClick={toggleRemote}
            >
              {connection === 'checking'
                ? 'Checking server…'
                : connection === 'online'
                  ? 'Use browser demo'
                  : 'Enable live C++'}
            </button>
          )}
          <button className="statusmode" onClick={() => showSide('Settings')}>
            <i />
            {local ? 'Local runtime' : cloud ? 'Cloud demo' : 'Browser demo'}
          </button>
        </nav>
        <header>
          <h1>In Parallel</h1>
          <span className="grow" />
          {tab === 'Workspace' || tab === 'Source.cpp' ? (
            <>
              <select
                aria-label="Implementation"
                disabled={busy}
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as Kind)
                  resetPlayback(0.28)
                }}
              >
                {kinds.map((k) => (
                  <option key={k} value={k} disabled={k !== 'seq' && (pic.guided || (!canRun && !exp))}>
                    {names[k]}
                  </option>
                ))}
              </select>
              {workers(kind)}
            </>
          ) : tab === 'Compare' || cloud ? (
            <>
              {(tab === 'Benchmarks' || selected.includes('omp')) && workers('omp')}
              {(tab === 'Benchmarks' || selected.includes('mpi')) && workers('mpi')}
            </>
          ) : null}
          {tab !== 'Workspace' && (
            <button className="flat pick" onClick={imageSide}>
              <ImageIcon />
              {pic.name}
              <ChevronDown />
            </button>
          )}
          {tab === 'Source.cpp' && (
            <Icon name="Toggle graph" onClick={() => split(!splitSource)}>
              <Columns2 />
            </Icon>
          )}
          {(canRun || !(tab === 'Benchmarks' || tab === 'Compare')) && (
            <button
              className="run"
              onClick={launch}
              disabled={!busy && (disabled || loading)}
              title={
                cloud
                  ? 'Send grayscale pixels for live native execution'
                  : local
                    ? 'Execute native runner'
                    : 'Start educational playback'
              }
            >
              {busy ? <Square /> : <Play fill="currentColor" />}
              {busy
                ? 'Cancel'
                : cloud
                  ? 'Run on server'
                  : tab === 'Benchmarks'
                    ? 'Run sweep'
                    : local && !pic.guided
                      ? 'Run'
                      : 'Replay'}
            </button>
          )}
        </header>
        {cloud && (
          <div className="cloud-notice" role="status">
            <strong>Live native C++</strong>
            <span>
              Run sends grayscale pixels to {new URL(remote).host}. Temporary files are deleted after each
              job.
            </span>
            <span>Shared CPU · single host · demo timings only</span>
          </div>
        )}
        {error && (
          <div role="alert">
            {error}
            <Icon name="Dismiss" onClick={() => warn('')}>
              <X />
            </Icon>
          </div>
        )}
        {loading ? (
          <div className="empty">Reading image…</div>
        ) : tab === 'Compare' ? (
          <Compare
            cloud={cloud}
            key={iteration}
            exp={exp}
            pic={pic}
            counts={counts}
            selected={selected}
            setSelected={select}
            origin={origin}
          />
        ) : tab === 'Benchmarks' ? (
          <Benchmarks
            cloud={cloud}
            exp={exp}
            origin={origin}
            local={local}
            settings={protocol}
            configure={configure}
          />
        ) : tab === 'Source.cpp' ? (
          <div className="sourcegrid" style={{ gridTemplateRows: splitSource ? '55% 45%' : '1fr auto' }}>
            <Source kind={kind} state={missing ? '' : focus.state} />
            {splitSource ? (
              <section className="panel">{graph}</section>
            ) : (
              <Transport clock={transport} guide={pic.guided} />
            )}
          </div>
        ) : (
          <div
            ref={area}
            className="workspace"
            style={{ gridTemplateColumns: col, gridTemplateRows: row }}
          >
            {section(
              'image',
              pic.guided ? (
                <>
                  <div className="panelbar">
                    <button className="filename" onClick={imageSide}>
                      4 × 4 guided example
                    </button>
                    <span className="grow" />
                    {tool('image')}
                  </div>
                  <Guided pic={pic} p={clock.p} frame={frames[0]} />
                </>
              ) : (
                <Viewer
                  key={iteration}
                  pic={pic}
                  output={output}
                  pixel={pixel}
                  pinned={pinned}
                  onPick={(i, click) => {
                    if (click) pin(!(pinned && i === pixel))
                    pick(i)
                  }}
                  fit={fit}
                  onSamples={imageSide}
                  onUpload={upload}
                  tools={tool('image')}
                  worker={worker}
                  frames={frames}
                  progressive={started && live && !missing}
                />
              ),
            )}
            {section(
              'intensity',
              <Inspector
                pic={inspected}
                pixel={pixel}
                pinned={pinned}
                unpin={() => pin(!pinned)}
                worker={worker}
                parallel={!missing && kind !== 'seq'}
                lanes={lanes}
                frames={frames}
                live={started && live && !missing}
                p={clock.p}
                mpi={kind === 'mpi'}
                tools={tool('intensity')}
                choose={chooseWorker}
              />,
            )}
            {section('trace', graph)}
            {!full && !hidden('image') && !hidden('intensity') && (
              <div
                className="gutter v"
                style={{
                  left: layout.width + '%',
                  height: hidden('trace') ? 'calc(100% - 40px)' : layout.height + '%',
                }}
                onPointerDown={(e) => drag(e, 'width')}
              />
            )}
            {!full && !hidden('trace') && (
              <div
                className="gutter h"
                style={{ top: layout.height + '%' }}
                onPointerDown={(e) => drag(e, 'height')}
              />
            )}
          </div>
        )}
        <footer>
          <span>
            {pic.name} · {pic.width} × {pic.height}
          </span>
          <span>8-bit grayscale</span>
          <div className="grow" />
          {busy ? (
            'Capturing native runs…'
          ) : tab === 'Workspace' || tab === 'Source.cpp' ? (
            missing ? (
              cloud ? (
                'Browser preview · awaiting native execution'
              ) : (
                'Sequential preview · trace unavailable'
              )
            ) : current ? (
              <>
                <Check />
                {current.mismatches
                  ? 'Mismatch'
                  : current.actual +
                    ' active ' +
                    (kind === 'mpi' ? 'ranks' : kind === 'seq' ? 'worker' : 'threads') +
                    ' verified'}{' '}
                · {cloud ? 'Live cloud demo' : native ? 'Local' : 'Recorded'}
              </>
            ) : (
              'Sequential · walkthrough'
            )
          ) : (
            origin
          )}
        </footer>
      </div>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
