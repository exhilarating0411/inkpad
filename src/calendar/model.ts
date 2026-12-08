/**
 * The calendar: one for the whole workspace (not a page), shown as a small
 * calendar in the page list. Each day can carry a few marks ("items", e.g. a
 * habit or a symptom) and an optional note.
 *
 * It lives in the workspace document, so it syncs with the list of pages. Flat
 * maps with one entry per fact keep edits made on two devices at once:
 *   cal-items   itemId               → { name, color, order, from, until? }
 *   cal-marks   'YYYY-MM-DD|itemId'  → 1
 *   cal-notes   'YYYY-MM-DD'         → text
 * An item shows from the month it was added (`from`) until the month it was
 * removed (`until`, not included), so every month simply carries on the items
 * of the month before; removing one keeps its earlier marks.
 */
import * as Y from 'yjs'
import { nanoid } from 'nanoid'
import { LOCAL, workspaceDoc } from '../store/workspace'

export interface CalItem {
  id: string
  name: string
  /** a key of CAL_COLORS */
  color: string
  order: number
  /** first month it shows ('YYYY-MM') */
  from: string
  /** month from which it no longer shows */
  until?: string
}

/** Soft colours: light theme, dark theme. */
export const CAL_COLORS: Record<string, [string, string]> = {
  green: ['#6fbf8b', '#7dcb98'],
  rose: ['#ec8aa2', '#f096ad'],
  blue: ['#73a7e6', '#84b4ec'],
  apricot: ['#eaa66a', '#f0b47c'],
  lavender: ['#a990e6', '#b8a2ee'],
  honey: ['#dcbf5e', '#e3c96f'],
  teal: ['#62bcb8', '#72c8c4'],
}
export const COLOR_KEYS = Object.keys(CAL_COLORS)
/** CSS colour of an item (follows the theme) */
export const cssColor = (key: string) => `var(--cal-${CAL_COLORS[key] ? key : 'green'})`

export const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3))

const pad = (n: number) => String(n).padStart(2, '0')
export const monthKey = (y: number, m: number) => {
  const d = new Date(y, m, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}
export const parseMonth = (k: string) => ({ y: Number(k.slice(0, 4)), m: Number(k.slice(5, 7)) - 1 })
export const addMonths = (k: string, n: number) => {
  const { y, m } = parseMonth(k)
  return monthKey(y, m + n)
}
export const daysIn = (k: string) => {
  const { y, m } = parseMonth(k)
  return new Date(y, m + 1, 0).getDate()
}
export const dayKey = (k: string, d: number) => `${k}-${pad(d)}`
export const monthLabel = (k: string) => {
  const { y, m } = parseMonth(k)
  return `${MONTH_NAMES[m]} ${y}`
}
/** day number since 1970 (for gaps between dates) */
export const dayNumber = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m, d) / 864e5)
/** Today by this device's clock (works offline). */
export function today() {
  const t = new Date()
  return { y: t.getFullYear(), m: t.getMonth(), d: t.getDate(), key: monthKey(t.getFullYear(), t.getMonth()), n: dayNumber(t.getFullYear(), t.getMonth(), t.getDate()) }
}

export interface CalMaps {
  items: Y.Map<Omit<CalItem, 'id'>>
  marks: Y.Map<number>
  notes: Y.Map<string>
}

export const calMaps = (doc: Y.Doc = workspaceDoc): CalMaps => ({
  items: doc.getMap('cal-items'),
  marks: doc.getMap('cal-marks'),
  notes: doc.getMap('cal-notes'),
})

/** A read-only picture of the calendar, rebuilt after every change. */
export interface CalData {
  /** every item, also removed ones, in their order */
  items: CalItem[]
  /** item ids per day ('YYYY-MM-DD') */
  marks: Map<string, Set<string>>
  notes: Map<string, string>
  /** months from the first one used up to this month, oldest first */
  months: string[]
}

export const showsIn = (it: CalItem, k: string) => it.from <= k && (!it.until || k < it.until)
/** the items shown in a month */
export const itemsOf = (data: CalData, k: string) => data.items.filter((it) => showsIn(it, k))

export function readCalendar(c: CalMaps = calMaps()): CalData {
  const items = [...c.items].map(([id, v]) => ({ id, ...v })).sort((a, b) => a.order - b.order)
  const byId = new Map(items.map((it) => [it.id, it]))
  const marks = new Map<string, Set<string>>()
  for (const key of c.marks.keys()) {
    const [day, id] = key.split('|')
    const it = byId.get(id)
    // a mark counts while its item shows in that month
    if (!it || !showsIn(it, day.slice(0, 7))) continue
    let set = marks.get(day)
    if (!set) marks.set(day, (set = new Set()))
    set.add(id)
  }
  const notes = new Map<string, string>()
  for (const [day, text] of c.notes) if (text.trim()) notes.set(day, text)

  const t = today()
  let first = t.key
  for (const it of items) if (it.from < first) first = it.from
  for (const day of [...marks.keys(), ...notes.keys()]) if (day.slice(0, 7) < first) first = day.slice(0, 7)
  const months: string[] = []
  for (let k = first; k <= t.key; k = addMonths(k, 1)) months.push(k)
  return { items, marks, notes, months }
}

const edit = (fn: () => void) => workspaceDoc.transact(fn, LOCAL)

export function setMark(c: CalMaps, k: string, d: number, itemId: string, on: boolean) {
  const key = `${dayKey(k, d)}|${itemId}`
  if (on === c.marks.has(key)) return
  edit(() => (on ? c.marks.set(key, 1) : c.marks.delete(key)))
}

export function setNote(c: CalMaps, k: string, d: number, text: string) {
  const key = dayKey(k, d)
  edit(() => (text.trim() ? c.notes.set(key, text) : c.notes.delete(key)))
}

/** A new item, shown from month `k` on. */
export function addItem(c: CalMaps, data: CalData, k: string): string {
  const shown = itemsOf(data, k)
  const used = new Set(shown.map((i) => i.color))
  const id = nanoid(8)
  edit(() =>
    c.items.set(id, {
      name: 'New item',
      color: COLOR_KEYS.find((x) => !used.has(x)) ?? COLOR_KEYS[shown.length % COLOR_KEYS.length],
      order: (data.items[data.items.length - 1]?.order ?? 0) + 1,
      from: k,
    }),
  )
  return id
}

/** Renaming and recolouring apply to every month. */
export function updateItem(c: CalMaps, item: CalItem, patch: Partial<Pick<CalItem, 'name' | 'color'>>) {
  const { id, ...rest } = item
  edit(() => c.items.set(id, { ...rest, ...patch }))
}

/**
 * Stops showing an item from month `k` on, with its marks from then on; earlier
 * months keep it. An item that started in `k` or later is removed completely.
 */
export function removeItem(c: CalMaps, item: CalItem, k: string) {
  const { id, ...rest } = item
  edit(() => {
    if (item.from >= k) c.items.delete(id)
    else c.items.set(id, { ...rest, until: item.until && item.until < k ? item.until : k })
    for (const key of [...c.marks.keys()]) if (key.endsWith('|' + id) && (item.from >= k || key.slice(0, 7) >= k)) c.marks.delete(key)
  })
}

export const markCount = (data: CalData, k: string, itemId: string) => {
  let n = 0
  for (let d = daysIn(k); d > 0; d--) if (data.marks.get(dayKey(k, d))?.has(itemId)) n++
  return n
}

// ---------- statistics ----------

export type Range = '3' | '6' | 'year' | 'all'
export const RANGES: { id: Range; label: string }[] = [
  { id: '3', label: 'Last 3 months' },
  { id: '6', label: 'Last 6 months' },
  { id: 'year', label: 'This year' },
  { id: 'all', label: 'All' },
]

/** Months of a period, up to this month. */
export function monthsIn(data: CalData, range: Range): string[] {
  if (range === 'all') return data.months
  if (range === 'year') return data.months.filter((k) => parseMonth(k).y === today().y)
  return data.months.slice(-Number(range))
}

/** Items shown in any of these months. */
export const itemsIn = (data: CalData, months: string[]) => data.items.filter((it) => months.some((k) => showsIn(it, k)))

export interface ItemStats {
  total: number
  perMonth: number | null
  /** days since the last mark up to today, null if none */
  since: number | null
  /** average days from the start of one run of marked days to the next */
  every: number | null
  /** average length of a run of marked days */
  lasts: number | null
}

export function itemStats(data: CalData, months: string[], item: CalItem): ItemStats {
  const days: number[] = []
  let live = 0
  for (const k of months) {
    if (!showsIn(item, k)) continue
    live++
    const { y, m } = parseMonth(k)
    for (let d = 1; d <= daysIn(k); d++) if (data.marks.get(dayKey(k, d))?.has(item.id)) days.push(dayNumber(y, m, d))
  }
  const runs: { s: number; e: number }[] = []
  for (const x of days) {
    const r = runs[runs.length - 1]
    if (r && r.e === x - 1) r.e = x
    else runs.push({ s: x, e: x })
  }
  const t = today().n
  const past = days.filter((x) => x <= t)
  const last = past[past.length - 1]
  return {
    total: days.length,
    perMonth: live ? days.length / live : null,
    since: last === undefined ? null : t - last,
    every: runs.length > 1 ? (runs[runs.length - 1].s - runs[0].s) / (runs.length - 1) : null,
    lasts: runs.length ? days.length / runs.length : null,
  }
}
