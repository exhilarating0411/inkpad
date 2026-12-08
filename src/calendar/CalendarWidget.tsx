/**
 * The calendar: a small month view at the bottom of the page list, and the same
 * view in a pop-up from the top bar when the page list is hidden. Days are marked
 * here; the ⋯ menu edits the items, shows the statistics and exports a PDF.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icons } from '../components/icons'
import { ActionMenu, menuAt, type OpenMenu } from '../components/Menu'
import { calendarExport, type ExportRequest } from '../export/plan'
import {
  COLOR_KEYS,
  MONTH_NAMES,
  MONTH_SHORT,
  RANGES,
  addItem,
  addMonths,
  cssColor,
  dayKey,
  itemsOf,
  markCount,
  monthsIn,
  parseMonth,
  removeItem,
  setMark,
  today,
  updateItem,
  type CalData,
  type CalItem,
  type CalMaps,
  type Range,
} from './model'
import { MonthGrid, StatsView, itemName } from './views'
import { DayPicker, useCalendar, useDateChange } from './shared'

const OPEN_KEY = 'inkpad:cal-widget-open'
const RANGE_KEY = 'inkpad:cal-range'
/** how far ahead the calendar can be paged */
const AHEAD = 12

interface Props {
  /** in the page list it can be folded away; in the top bar pop-up it is always open */
  place: 'list' | 'popup'
  onExport(req: ExportRequest): void
  /** asks the pop-up to close (after starting an export) */
  onDone?(): void
}

export default function CalendarWidget({ place, onExport, onDone }: Props) {
  const { c, data, loaded } = useCalendar()
  useDateChange()
  const t = today()
  const [open, setOpen] = useState(() => place === 'popup' || localStorage.getItem(OPEN_KEY) !== '0')
  // the month shown: null = this month (follows the date)
  const [chosen, setChosen] = useState<string | null>(null)
  const month = chosen ?? t.key
  const [picker, setPicker] = useState<number | null>(null)
  const [brushId, setBrush] = useState<string | null>(null)
  const [menu, setMenu] = useState<OpenMenu>(null)
  const [dialog, setDialog] = useState<'items' | 'stats' | null>(null)
  const items = itemsOf(data, month)
  const brushItem = brushId ? items.find((i) => i.id === brushId) : undefined
  const brush = brushItem?.id ?? null

  const go = (k: string | null) => {
    setChosen(k === t.key ? null : k)
    setPicker(null)
    setBrush(null)
  }
  const first = data.months[0] ?? t.key
  const toggle = () => {
    if (place === 'list') localStorage.setItem(OPEN_KEY, open ? '0' : '1')
    setOpen(!open)
    setPicker(null)
    setBrush(null)
  }

  // ---------- marking several days by dragging with an item ----------
  const paint = useRef<{ on: boolean; seen: Set<number> } | null>(null)
  const has = (d: number, id: string) => !!data.marks.get(dayKey(month, d))?.has(id)
  const dayAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>(`.cal-grid[data-scope="${place}"] .cal-day`)
    return el ? Number(el.dataset.d) : null
  }
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!brush) return
    const d = dayAt(e.clientX, e.clientY)
    if (d === null) return
    e.preventDefault()
    paint.current = { on: !has(d, brush), seen: new Set([d]) }
    setMark(c, month, d, brush, paint.current.on)
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = paint.current
    if (!p || !brush) return
    const d = dayAt(e.clientX, e.clientY)
    if (d === null || p.seen.has(d)) return
    p.seen.add(d)
    setMark(c, month, d, brush, p.on)
  }
  const onDay = (d: number, e: React.MouseEvent) => {
    if (brush) {
      if (e.detail === 0) setMark(c, month, d, brush, !has(d, brush)) // Enter / Space
      return
    }
    setPicker(picker === d ? null : d)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !dialog && setBrush(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog])

  const moreMenu = (e: React.MouseEvent) => {
    setPicker(null)
    setBrush(null)
    setMenu(
      menuAt(e, [
        { label: 'Edit items', icon: Icons.pen, onClick: () => setDialog('items') },
        { label: 'Statistics', icon: Icons.table, onClick: () => setDialog('stats') },
        {
          label: 'Export as PDF',
          icon: Icons.download,
          separator: true,
          onClick: () => {
            onExport(calendarExport())
            onDone?.()
          },
        },
      ]),
    )
  }

  const { y, m } = parseMonth(month)
  return (
    <section className={'calw calw-' + place} aria-label="Calendar">
      <div className="calw-head">
        <button
          className="calw-title"
          title={chosen ? 'Back to this month' : 'Calendar'}
          onClick={() => (chosen ? go(null) : place === 'list' && toggle())}
        >
          {Icons.calendar}
          <span className="calw-month">{place === 'list' ? MONTH_SHORT[m] : MONTH_NAMES[m]}</span>
          {y !== t.y && <span className="calw-year">{y}</span>}
        </button>
        {open && (
          <>
            <button className="calw-btn" aria-label="Previous month" disabled={month <= first} onClick={() => go(addMonths(month, -1))}>
              ‹
            </button>
            <button className="calw-btn" aria-label="Next month" disabled={month >= addMonths(t.key, AHEAD)} onClick={() => go(addMonths(month, 1))}>
              ›
            </button>
          </>
        )}
        <button className="calw-btn" aria-label="More" title="Items, statistics, export" onClick={moreMenu}>
          ⋯
        </button>
        {place === 'list' && (
          <button className="calw-btn" aria-expanded={open} aria-label={open ? 'Hide the calendar' : 'Show the calendar'} onClick={toggle}>
            {open ? '▾' : '▸'}
          </button>
        )}
      </div>
      {open && loaded && (
        <>
          <MonthGrid
            data={data}
            month={month}
            scope={place}
            selected={picker}
            brush={!!brush}
            onDay={onDay}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => (paint.current = null)}
          />
          <ItemRow>
            {items.map((it) => (
              <button
                key={it.id}
                className={'calw-item' + (brush === it.id ? ' on' : '')}
                style={{ '--c': cssColor(it.color) } as React.CSSProperties}
                aria-pressed={brush === it.id}
                title={brush === it.id ? 'Stop marking' : `Mark several days with “${itemName(it)}”`}
                onClick={() => {
                  setPicker(null)
                  setBrush(brush === it.id ? null : it.id)
                }}
              >
                <i className="cal-swatch" />
                {itemName(it)}
                <span className="cal-count">{markCount(data, month, it.id)}</span>
              </button>
            ))}
            {items.length === 0 && (
              <button className="calw-item ghost" onClick={() => setDialog('items')}>
                + Add an item
              </button>
            )}
          </ItemRow>
          {brushItem && <p className="calw-hint">Tap or drag across days. Tap “{itemName(brushItem)}” again to stop.</p>}
        </>
      )}
      {open && picker !== null && (
        <DayPicker key={month + picker} c={c} data={data} month={month} day={picker} scope={place} onClose={() => setPicker(null)} />
      )}
      {menu && createPortal(<ActionMenu menu={menu} onClose={() => setMenu(null)} />, document.body)}
      {dialog === 'items' && createPortal(<ItemsDialog c={c} data={data} month={month} onClose={() => setDialog(null)} />, document.body)}
      {dialog === 'stats' &&
        createPortal(
          <StatsDialog
            data={data}
            onOpenMonth={(k) => {
              setDialog(null)
              setOpen(true)
              go(k)
            }}
            onClose={() => setDialog(null)}
          />,
          document.body,
        )}
    </section>
  )
}

/** Add, rename, recolour and remove items. */
function ItemsDialog({ c, data, month, onClose }: { c: CalMaps; data: CalData; month: string; onClose(): void }) {
  const items = itemsOf(data, month)
  const [confirm, setConfirm] = useState<string | null>(null)
  const focusLast = useRef(false)
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!focusLast.current) return
    focusLast.current = false
    // the new item: in view at the end of the list, its name ready to type over
    const input = [...(listRef.current?.querySelectorAll('input') ?? [])].pop()
    input?.scrollIntoView({ block: 'nearest' })
    input?.focus()
    input?.select()
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const close = () => {
    for (const it of items) if (!it.name.trim()) updateItem(c, it, { name: 'Untitled' })
    onClose()
  }
  // marked days a removal clears: from this month on, or all of them for an item that starts here
  const cleared = (it: CalItem) => {
    let n = 0
    for (const [day, ids] of data.marks) if (ids.has(it.id) && (it.from >= month || day.slice(0, 7) >= month)) n++
    return n
  }
  const name = MONTH_NAMES[parseMonth(month).m]
  return (
    <div className="paste-sheet" onClick={close}>
      <div className="sync-card cal-items-card" onClick={(e) => e.stopPropagation()}>
        <div className="paste-title">Calendar items</div>
        <div ref={listRef} className="cal-item-list">
          {items.map((it) => {
            const n = cleared(it)
            const label = it.from >= month ? 'Remove' : `Remove from ${name} on`
            return (
              <div key={it.id} className="cal-item-row">
                <input value={it.name} maxLength={40} aria-label="Name" onChange={(e) => updateItem(c, it, { name: e.target.value })} />
                <div className="cal-colors">
                  {COLOR_KEYS.map((k) => (
                    <button
                      key={k}
                      className={'cal-color' + (k === it.color ? ' on' : '')}
                      style={{ '--c': cssColor(k) } as React.CSSProperties}
                      aria-label={k}
                      onClick={() => updateItem(c, it, { color: k })}
                    />
                  ))}
                  <button
                    className={'cal-remove' + (confirm === it.id ? ' confirm' : '')}
                    onClick={() => {
                      if (confirm !== it.id) return setConfirm(it.id)
                      setConfirm(null)
                      removeItem(c, it, month)
                    }}
                  >
                    {confirm === it.id ? (n ? `${label}, clearing ${n} marked day${n === 1 ? '' : 's'}` : label + '?') : 'Remove'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
        <button
          className="cal-add-item"
          onClick={() => {
            focusLast.current = true
            setConfirm(null)
            addItem(c, data, month)
          }}
        >
          + Add an item
        </button>
        <div className="sync-actions">
          <button className="primary-btn" onClick={close}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

function StatsDialog({ data, onOpenMonth, onClose }: { data: CalData; onOpenMonth(k: string): void; onClose(): void }) {
  const [range, setRange] = useState<Range>(() => (localStorage.getItem(RANGE_KEY) as Range | null) ?? '6')
  useEffect(() => localStorage.setItem(RANGE_KEY, range), [range])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="paste-sheet" onClick={onClose}>
      <div className="sync-card cal-stats-card" role="dialog" aria-label="Calendar statistics" onClick={(e) => e.stopPropagation()}>
        <div className="cal-stats-top">
          <div className="paste-title">Statistics</div>
          <button className="calw-btn" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="cal-ranges">
          {RANGES.map((r) => (
            <button key={r.id} className={'cal-pill' + (range === r.id ? ' on' : '')} onClick={() => setRange(r.id)}>
              {r.label}
            </button>
          ))}
        </div>
        <StatsView data={data} months={monthsIn(data, range)} onOpenMonth={onOpenMonth} />
      </div>
    </div>
  )
}

/** The calendar button of the top bar, for when the page list is hidden: opens the calendar in a pop-up. */
export function CalendarButton({ onExport }: { onExport(req: ExportRequest): void }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const place = () => {
      const r = btn.current?.getBoundingClientRect()
      if (!r || !pop.current) return
      pop.current.style.top = r.bottom + 6 + 'px'
      pop.current.style.right = Math.max(8, window.innerWidth - r.right) + 'px'
    }
    place()
    // closes on a tap outside it (its menus, dialogs and day strip count as inside)
    const outside = (e: PointerEvent) => {
      const t = e.target as HTMLElement
      if (pop.current?.contains(t) || btn.current?.contains(t) || t.closest('.paste-sheet, .action-menu, .menu-scrim, .cal-picker')) return
      setOpen(false)
    }
    window.addEventListener('resize', place)
    document.addEventListener('pointerdown', outside)
    return () => {
      window.removeEventListener('resize', place)
      document.removeEventListener('pointerdown', outside)
    }
  }, [open])
  return (
    <>
      <button ref={btn} className={'tbtn' + (open ? ' active' : '')} aria-label="Calendar" title="Calendar" aria-expanded={open} onClick={() => setOpen(!open)}>
        {Icons.calendar}
      </button>
      {open &&
        createPortal(
          <div ref={pop} className="calw-pop">
            <CalendarWidget place="popup" onExport={onExport} onDone={() => setOpen(false)} />
          </div>,
          document.body,
        )}
    </>
  )
}

/** The items under the calendar in one row; with more than fit, small arrows show that it scrolls sideways. */
function ItemRow({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })
  const measure = () => {
    const el = ref.current
    if (!el) return
    const left = el.scrollLeft > 2
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }))
  }
  useLayoutEffect(measure)
  useEffect(() => {
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * 120, behavior: 'smooth' })
  return (
    <div className="calw-row">
      <div ref={ref} className="calw-legend" onScroll={measure}>
        {children}
      </div>
      {edges.left && (
        <button className="calw-more left" aria-label="Earlier items" tabIndex={-1} onClick={() => scroll(-1)}>
          ‹
        </button>
      )}
      {edges.right && (
        <button className="calw-more right" aria-label="More items" tabIndex={-1} onClick={() => scroll(1)}>
          ›
        </button>
      )}
    </div>
  )
}
