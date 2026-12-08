/** Pieces of a calendar page that are drawn the same on screen and in an exported PDF. */
import {
  MONTH_SHORT,
  WEEKDAYS,
  cssColor,
  dayKey,
  dayNumber,
  daysIn,
  itemStats,
  itemsIn,
  itemsOf,
  markCount,
  monthLabel,
  parseMonth,
  showsIn,
  today,
  type CalData,
  type CalItem,
} from './model'

/** Ring around a date: one arc per item, with small gaps between arcs. */
function Ring({ items }: { items: CalItem[] }) {
  if (!items.length) return null
  const n = items.length
  const gap = n > 1 ? 7 : 0
  const len = 100 / n - gap
  return (
    <svg className="cal-ring" viewBox="0 0 40 40" aria-hidden>
      {items.map((it, i) => (
        <circle
          key={it.id}
          cx="20"
          cy="20"
          r="17"
          pathLength={100}
          stroke={cssColor(it.color)}
          strokeDasharray={`${len} ${100 - len}`}
          strokeDashoffset={-(i * (100 / n) + gap / 2)}
        />
      ))}
    </svg>
  )
}

export const itemName = (it: CalItem) => it.name.trim() || 'Untitled'

interface GridProps {
  data: CalData
  month: string
  /** names this grid, so a day picker finds its own day when two grids show the same month */
  scope?: string
  /** the day whose picker is open */
  selected?: number | null
  brush?: boolean
  onDay?(d: number, e: React.MouseEvent<HTMLButtonElement>): void
  onPointerDown?(e: React.PointerEvent<HTMLDivElement>): void
  onPointerMove?(e: React.PointerEvent<HTMLDivElement>): void
  onPointerUp?(): void
}

export function MonthGrid({ data, month, scope, selected, brush, onDay, onPointerDown, onPointerMove, onPointerUp }: GridProps) {
  const { y, m } = parseMonth(month)
  const first = new Date(y, m, 1).getDay()
  const t = today()
  const items = itemsOf(data, month)
  const cells = []
  for (let b = 0; b < first; b++) cells.push(<div key={'b' + b} />)
  for (let d = 1; d <= daysIn(month); d++) {
    const key = dayKey(month, d)
    const ids = data.marks.get(key)
    const on = ids ? items.filter((it) => ids.has(it.id)) : []
    const n = dayNumber(y, m, d)
    const note = data.notes.get(key)
    const label = `${MONTH_SHORT[m]} ${d}${on.length ? ': ' + on.map(itemName).join(', ') : ''}${note ? ' (note)' : ''}`
    cells.push(
      <button
        key={d}
        data-d={d}
        className={'cal-day' + (n > t.n ? ' future' : '') + (n === t.n ? ' today' : '') + (selected === d ? ' selected' : '')}
        aria-label={label}
        title={note || undefined}
        onClick={onDay && ((e) => onDay(d, e))}
        tabIndex={onDay ? 0 : -1}
      >
        <Ring items={on} />
        <span className="cal-num">{d}</span>
        {note && <i className="cal-note-dot" />}
      </button>,
    )
  }
  return (
    <>
      <div className="cal-week">
        {WEEKDAYS.map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
      <div
        className={'cal-grid' + (brush ? ' brush' : '')}
        data-scope={scope}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {cells}
      </div>
    </>
  )
}

/** Count table (items × months) and one card per item with its numbers and a strip of days. */
export function StatsView({ data, months, compact, onOpenMonth }: { data: CalData; months: string[]; compact?: boolean; onOpenMonth?(k: string): void }) {
  const items = itemsIn(data, months)
  if (!months.length || !items.length) return <p className="cal-empty">Nothing recorded in this period yet.</p>
  const t = today()
  return (
    <div className={'cal-stats' + (compact ? ' compact' : '')}>
      <div className="cal-scroll">
        <table className="cal-table">
          <thead>
            <tr>
              <th />
              {months.map((k, i) => {
                const { y, m } = parseMonth(k)
                const head = (
                  <>
                    {(i === 0 || m === 0) && <small>{y}</small>}
                    {MONTH_SHORT[m]}
                  </>
                )
                return (
                  <th key={k} className={k === t.key ? 'now' : ''}>
                    {onOpenMonth ? (
                      <button onClick={() => onOpenMonth(k)} title={`Open ${monthLabel(k)}`}>
                        {head}
                      </button>
                    ) : (
                      <span>{head}</span>
                    )}
                  </th>
                )
              })}
              <th className="avg">Avg</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => {
              const live = months.filter((k) => showsIn(it, k))
              const counts = new Map(live.map((k) => [k, markCount(data, k, it.id)]))
              const max = Math.max(1, ...counts.values())
              const sum = [...counts.values()].reduce((a, b) => a + b, 0)
              return (
                <tr key={it.id} style={{ '--c': cssColor(it.color) } as React.CSSProperties}>
                  <th scope="row">
                    <span>
                      <i className="cal-swatch" />
                      {itemName(it)}
                    </span>
                  </th>
                  {months.map((k) =>
                    counts.has(k) ? (
                      <td key={k} style={{ '--p': `${Math.round((counts.get(k)! / max) * 62)}%` } as React.CSSProperties}>
                        {counts.get(k)}
                      </td>
                    ) : (
                      <td key={k} className="none">
                        –
                      </td>
                    ),
                  )}
                  <td className="avg">{live.length ? (sum / live.length).toFixed(1) : '–'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="cal-cards">
        {items.map((it) => (
          <ItemCard key={it.id} data={data} months={months} item={it} />
        ))}
      </div>
    </div>
  )
}

const days = (n: number) => `${Math.round(n)} day${Math.round(n) === 1 ? '' : 's'}`

function ItemCard({ data, months, item }: { data: CalData; months: string[]; item: CalItem }) {
  const s = itemStats(data, months, item)
  const t = today()
  const first = parseMonth(months[0])
  const last = parseMonth(months[months.length - 1])
  const start = dayNumber(first.y, first.m, 1)
  const end = dayNumber(last.y, last.m + 1, 0)
  const gridStart = start - new Date(first.y, first.m, 1).getDay()
  const squares = []
  const labels = []
  for (let x = gridStart; x <= end; x++) {
    const dt = new Date(x * 864e5)
    const y = dt.getUTCFullYear(), m = dt.getUTCMonth(), d = dt.getUTCDate()
    if (x < start) {
      squares.push(<i key={x} className="out" />)
      continue
    }
    if (d === 1) labels.push(<span key={x} className="cal-strip-m" style={{ '--col': Math.floor((x - gridStart) / 7) } as React.CSSProperties}>{MONTH_SHORT[m]}</span>)
    const on = data.marks.get(dayKey(`${y}-${String(m + 1).padStart(2, '0')}`, d))?.has(item.id)
    squares.push(<i key={x} className={on ? 'on' : x > t.n ? 'future' : ''} title={`${MONTH_SHORT[m]} ${d}`} />)
  }
  const since = s.since === null ? '–' : s.since === 0 ? 'Today' : s.since === 1 ? 'Yesterday' : `${s.since} days ago`
  return (
    <div className="cal-card" style={{ '--c': cssColor(item.color) } as React.CSSProperties}>
      <h3>
        <i className="cal-swatch" />
        {itemName(item)}
      </h3>
      <div className="cal-figures">
        <span>
          <b>{s.total}</b>days in all
        </span>
        <span>
          <b>{s.perMonth === null ? '–' : s.perMonth.toFixed(1)}</b>per month
        </span>
        <span>
          <b>{since}</b>last time
        </span>
        <span>
          <b>{s.every === null ? '–' : days(s.every)}</b>apart on average
        </span>
        <span>
          <b>{s.lasts === null ? '–' : s.lasts < 1.05 ? '1 day' : s.lasts.toFixed(1) + ' days'}</b>each time
        </span>
      </div>
      <div className="cal-scroll">
        <div className="cal-strip">
          {labels}
          <div className="cal-squares">{squares}</div>
        </div>
      </div>
    </div>
  )
}

/** Item names with their number of marked days in a month. */
export function Legend({ data, month }: { data: CalData; month: string }) {
  return (
    <div className="cal-legend">
      {itemsOf(data, month).map((it) => (
        <span key={it.id} className="cal-chip static" style={{ '--c': cssColor(it.color) } as React.CSSProperties}>
          <i className="cal-swatch" />
          {itemName(it)}
          <span className="cal-count">{markCount(data, month, it.id)}</span>
        </span>
      ))}
    </div>
  )
}

/** One month as it appears in an exported PDF. */
export function PrintMonth({ data, month, title }: { data: CalData; month: string; title: string }) {
  const notes = []
  for (let d = 1; d <= daysIn(month); d++) {
    const n = data.notes.get(dayKey(month, d))
    if (n) notes.push({ d, n })
  }
  const { m } = parseMonth(month)
  return (
    <div className="cal-print">
      <div className="cal-print-title">{title}</div>
      <h2 className="cal-print-month">{monthLabel(month)}</h2>
      <MonthGrid data={data} month={month} />
      <Legend data={data} month={month} />
      {notes.length > 0 && (
        <ul className="cal-print-notes">
          {notes.map(({ d, n }) => (
            <li key={d}>
              <b>
                {MONTH_SHORT[m]} {d}
              </b>
              {n}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
