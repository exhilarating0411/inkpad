/** Pieces of the calendar used by its views in the page list and in the top bar. */
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { workspaceReady } from '../store/workspace'
import { calMaps, cssColor, dayKey, itemsOf, monthLabel, readCalendar, setMark, setNote, type CalData, type CalMaps } from './model'
import { itemName } from './views'

/** The calendar, read again after every change (also changes from other devices). */
export function useCalendar() {
  const c = useMemo(() => calMaps(), [])
  const [version, bump] = useReducer((x: number) => x + 1, 0)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    const on = () => bump()
    c.items.observe(on)
    c.marks.observe(on)
    c.notes.observe(on)
    void workspaceReady.then(() => {
      setLoaded(true)
      bump()
    })
    return () => {
      c.items.unobserve(on)
      c.marks.unobserve(on)
      c.notes.unobserve(on)
    }
  }, [c])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const data = useMemo(() => readCalendar(c), [c, version])
  return { c, data, loaded }
}

/**
 * "Today" comes from this device's clock (no network needed). Draws again when the
 * date changes while the calendar stays open: at midnight, or when the device wakes
 * up or the app comes back to the front.
 */
export function useDateChange() {
  const [, redraw] = useReducer((x: number) => x + 1, 0)
  useEffect(() => {
    let timer = 0
    const arm = () => {
      const now = new Date()
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1)
      timer = window.setTimeout(() => {
        redraw()
        arm()
      }, next.getTime() - now.getTime())
    }
    arm()
    const wake = () => document.visibilityState === 'visible' && redraw()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('focus', wake)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('focus', wake)
    }
  }, [])
}

interface PickerProps {
  c: CalMaps
  data: CalData
  month: string
  day: number
  /** the `scope` of the MonthGrid the day belongs to */
  scope: string
  onClose(): void
}

/** The small strip under a day: one circle per item, and a pencil for a note. */
export function DayPicker({ c, data, month, day, scope, onClose }: PickerProps) {
  const ref = useRef<HTMLDivElement>(null)
  const note = data.notes.get(dayKey(month, day)) ?? ''
  const [noting, setNoting] = useState(!!note)
  const items = itemsOf(data, month)
  const ids = data.marks.get(dayKey(month, day))
  const daySel = `.cal-grid[data-scope="${scope}"] .cal-day`

  // just below the day (later days are usually still empty); above it when there is no room
  const place = () => {
    const el = ref.current
    const cell = document.querySelector<HTMLElement>(`${daySel}[data-d="${day}"]`)
    if (!el || !cell) return
    const r = cell.getBoundingClientRect()
    const w = el.offsetWidth
    const h = el.offsetHeight
    el.style.left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8) + 'px'
    el.style.top = (r.bottom + 6 + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px'
  }
  useLayoutEffect(place)
  useEffect(() => {
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    const outside = (e: PointerEvent) => {
      const t = e.target as HTMLElement
      if (!t.closest('.cal-picker') && !t.closest(daySel)) onClose()
    }
    document.addEventListener('pointerdown', outside)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      document.removeEventListener('pointerdown', outside)
    }
  })

  return (
    <div ref={ref} className={'cal-picker' + (noting ? ' noting' : '')} role="dialog" aria-label={`Marks for ${monthLabel(month)} ${day}`}>
      {items.length === 0 && <span className="cal-picker-empty">No items yet</span>}
      {items.map((it) => {
        const on = !!ids?.has(it.id)
        return (
          <button
            key={it.id}
            className={'cal-opt' + (on ? ' on' : '')}
            style={{ '--c': cssColor(it.color) } as React.CSSProperties}
            title={itemName(it)}
            aria-label={itemName(it)}
            aria-pressed={on}
            onClick={() => setMark(c, month, day, it.id, !on)}
          >
            <i />
          </button>
        )
      })}
      <button className={'cal-pencil' + (note ? ' on' : '')} title="Note" aria-label="Note" onClick={() => setNoting(!noting)}>
        ✎
      </button>
      {noting && (
        <textarea
          rows={1}
          autoFocus={!note}
          defaultValue={note}
          placeholder="Add a note…"
          onChange={(e) => setNote(c, month, day, e.target.value)}
        />
      )}
    </div>
  )
}
