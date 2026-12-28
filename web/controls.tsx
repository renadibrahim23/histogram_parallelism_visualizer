import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Play,
  Pause,
  RotateCcw,
  SkipBack,
  SkipForward,
  Maximize,
  Minimize,
  Minus,
  PanelTopOpen,
} from 'lucide-react'
import { clamp, stages } from '../shared/data'
import { stops, stage, nextFrame } from './replay'
export function Icon({
  name,
  children,
  onClick,
  active,
  disabled,
}: {
  name: string
  children: ReactNode
  onClick: () => void
  active?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className={'icon ' + (active ? 'active' : '')}
      title={name}
      aria-label={name}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
export function useClock(start = 0) {
  const [p, set] = useState(start),
    [playing, play] = useState(false),
    [speed, rate] = useState(1)
  const cursor = useRef(start)
  function seek(value: number) {
    cursor.current = clamp(value)
    set(cursor.current)
  }
  function toggle() {
    if (p >= 1) seek(0)
    play(!playing)
  }
  useEffect(() => {
    if (!playing) return
    let prev = performance.now(),
      id = 0
    function frame(now: number) {
      seek(cursor.current + (Math.max(0, now - prev) * speed) / 14500)
      prev = now
      if (cursor.current === 1) play(false)
      else id = requestAnimationFrame(frame)
    }
    id = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(id)
  }, [playing, speed])
  return { p, seek, playing, play, speed, rate, toggle }
}
export type Clock = ReturnType<typeof useClock>
export function Transport({
  clock: c,
  guide = false,
  compact = false,
  recorded = false,
}: {
  clock: Clock
  guide?: boolean
  compact?: boolean
  recorded?: boolean
}) {
  const go = (p: number) => {
    c.play(false)
    c.seek(p)
  }
  return (
    <div className={'transport ' + (compact ? 'compact' : '')}>
      <Icon name={c.playing ? 'Pause' : 'Play'} onClick={c.toggle}>
        {c.playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
      </Icon>
      <Icon name="Restart" onClick={() => go(0)}>
        <RotateCcw />
      </Icon>
      <Icon name="Step backward" onClick={() => go(nextFrame(c.p, -1, guide))}>
        <SkipBack />
      </Icon>
      <Icon name="Step forward" onClick={() => go(nextFrame(c.p, 1, guide))}>
        <SkipForward />
      </Icon>
      <input
        aria-label="Replay position"
        type="range"
        min="0"
        max="1"
        step=".0001"
        value={c.p}
        onChange={(e) => go(+e.target.value)}
        style={{ background: 'linear-gradient(to right,var(--pink) ' + c.p * 100 + '%,var(--line) 0)' }}
      />
      {!compact && <span className="mono">{Math.round(c.p * 100)}%</span>}
      <select aria-label="Playback speed" value={c.speed} onChange={(e) => c.rate(+e.target.value)}>
        {[0.25, 0.5, 1, 2, 4].map((x) => (
          <option value={x} key={x}>
            {x}×
          </option>
        ))}
      </select>
      {!compact && !recorded && (
        <select
          aria-label="Jump to stage"
          value={stage(c.p)}
          onChange={(e) => go(stops[+e.target.value])}
        >
          {stages.map((s, i) => (
            <option key={s} value={i}>
              {s}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}
export function PanelTools({
  full,
  expand,
  hide,
  hidden,
}: {
  full: boolean
  expand: () => void
  hide: () => void
  hidden: boolean
}) {
  return (
    <>
      <Icon name={hidden ? 'Show panel' : 'Minimize panel'} onClick={hide}>
        {hidden ? <PanelTopOpen /> : <Minus />}
      </Icon>
      <Icon name={full ? 'Restore panel' : 'Maximize panel'} onClick={expand}>
        {full ? <Minimize /> : <Maximize />}
      </Icon>
    </>
  )
}
export function usePreference<T>(id: string, initial: T) {
  const [v, set] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem(id) ?? 'null') ?? initial
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(id, JSON.stringify(v))
    } catch {
      /* storage disabled */
    }
  }, [v, id])
  return [v, set] as const
}
