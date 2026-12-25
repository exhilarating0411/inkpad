import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type * as Y from 'yjs'
import type { ImageElement, StrokeElement, TableElement, TextElement } from '../store/types'
import { imageUrl } from '../store/images'
import { strokeOptions, strokePath } from './ink'
import { inkColor } from '../theme'
import type { Scale } from './geometry'
import { TABLE, cellKey } from './table'

// ---------- ink ----------

/**
 * Outlines already computed, by stroke points (the same array as long as the stroke's shape does
 * not change, also after moving it). Opening a page again then draws it without computing every
 * stroke again; outlines go when their stroke does.
 */
const outlines = new WeakMap<number[], Map<string, string>>()
function outlineOf(el: StrokeElement): string {
  const key = `${el.size}|${el.highlighter ? 1 : 0}|${el.uniform ? 1 : 0}`
  let byStyle = outlines.get(el.points)
  if (!byStyle) outlines.set(el.points, (byStyle = new Map()))
  let d = byStyle.get(key)
  if (d === undefined) byStyle.set(key, (d = strokePath(el.points, strokeOptions(el))))
  return d
}

export const StrokePath = memo(function StrokePath({ el, ox = 0, oy = 0, scale }: { el: StrokeElement; ox?: number; oy?: number; scale?: Scale }) {
  const d = outlineOf(el)
  const tx = el.dx + ox
  const ty = el.dy + oy
  // while being resized: shown scaled (line width included) until the new size is saved
  const transform = scale
    ? `translate(${scale.ax} ${scale.ay}) scale(${scale.k}) translate(${tx - scale.ax} ${ty - scale.ay})`
    : tx || ty
      ? `translate(${tx} ${ty})`
      : undefined
  if (el.uniform) return <path d={d} fill="none" stroke={inkColor(el.color)} strokeWidth={el.size} transform={transform} />
  return <path d={d} style={{ fill: inkColor(el.color) }} opacity={el.highlighter ? 0.35 : 1} transform={transform} />
})

// ---------- images ----------

export const ImageView = memo(function ImageView(props: {
  el: ImageElement
  ox: number
  oy: number
  w?: number
  h?: number
}) {
  const { el, ox, oy } = props
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    let timer = 0
    const load = () =>
      imageUrl(el.imageId).then((u) => {
        if (!alive) return
        setSrc(u)
        // picture made on another device and not downloaded yet: try again shortly
        if (!u) timer = window.setTimeout(load, 8000)
      })
    void load()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [el.imageId])
  return (
    <div
      className="el-image"
      style={{ left: el.x + ox, top: el.y + oy, width: props.w ?? el.w, height: props.h ?? el.h }}
    >
      {src ? <img src={src} draggable={false} alt="" /> : <div className="img-missing">image not available on this device yet</div>}
    </div>
  )
})

// ---------- text boxes ----------

export interface LinkPart {
  text: string
  /** set for a web address: where it leads */
  href?: string
}

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'，。、；：！？「」『』（）【】]+/gi

/** Splits text into plain parts and web addresses (http://…, https://…, www.…). */
export function linkParts(text: string): LinkPart[] {
  const out: LinkPart[] = []
  let last = 0
  for (const m of text.matchAll(URL_RE)) {
    let url = m[0]
    // punctuation right after an address belongs to the sentence, not the address
    for (;;) {
      const trimmed = url.replace(/[.,;:!?'"\]}>]+$/, '')
      // a closing bracket stays if the address opened one (e.g. Wikipedia links)
      const t2 = trimmed.endsWith(')') && (trimmed.match(/\(/g)?.length ?? 0) < (trimmed.match(/\)/g)?.length ?? 0) ? trimmed.slice(0, -1) : trimmed
      if (t2 === url) break
      url = t2
    }
    if (!url.includes('.') || /^www\.$/i.test(url)) continue
    const start = m.index
    if (start > last) out.push({ text: text.slice(last, start) })
    out.push({ text: url, href: /^www\./i.test(url) ? `https://${url}` : url })
    last = start + url.length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

/** The web address the text position `pos` is in, if any. */
function linkAt(parts: LinkPart[], pos: number): string | null {
  let i = 0
  for (const p of parts) {
    if (p.href && pos >= i && pos <= i + p.text.length) return p.href
    i += p.text.length
  }
  return null
}

export function openLink(href: string) {
  window.open(href, '_blank', 'noopener,noreferrer')
}

export const TextBox = memo(function TextBox(props: {
  el: TextElement
  ox: number
  oy: number
  w?: number
  /** shown this many times bigger while a selection is being resized */
  scale?: number
  editable: boolean
  autoFocus: boolean
  onText: (id: string, text: string) => void
  onBlur: (id: string, text: string) => void
  onFocus: (id: string) => void
  onHeight: (id: string, h: number) => void
}) {
  const { el, ox, oy, editable, autoFocus, onText, onBlur, onFocus, onHeight } = props
  const ref = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState(el.text)
  const focused = useRef(false)
  const parts = useMemo(() => linkParts(text), [text])
  const hasLinks = parts.some((p) => p.href)
  /** the address the cursor is in while typing: offered as a button to open it */
  const [caretLink, setCaretLink] = useState<string | null>(null)
  const blurTimer = useRef(0)
  const updateCaretLink = () => {
    const ta = ref.current
    if (!ta || !focused.current || !hasLinks) return setCaretLink(null)
    setCaretLink(linkAt(parts, ta.selectionStart) ?? (ta.selectionEnd !== ta.selectionStart ? linkAt(parts, ta.selectionEnd) : null))
  }
  useEffect(updateCaretLink, [parts])
  useEffect(() => () => clearTimeout(blurTimer.current), [])
  const color = el.color ? inkColor(el.color) : undefined

  // Take changes from elsewhere (undo, another device) unless the user is typing here.
  useEffect(() => {
    if (!focused.current) setText(el.text)
  }, [el.text])

  useLayoutEffect(() => {
    const ta = ref.current!
    ta.style.height = '0px'
    ta.style.height = ta.scrollHeight + 'px'
    onHeight(el.id, ta.scrollHeight + 10)
  }, [text, props.w, el.w, el.fontSize, el.id, onHeight])

  useEffect(() => {
    if (autoFocus) ref.current?.focus({ preventScroll: true })
  }, [autoFocus])

  return (
    <div
      className={'el-text' + (editable ? ' editable' : '') + (hasLinks ? ' has-links' : '')}
      data-id={el.id}
      style={{
        left: el.x + ox,
        top: el.y + oy,
        width: props.w ?? el.w,
        ...(props.scale ? { transform: `scale(${props.scale})`, transformOrigin: '0 0' } : null),
      }}
    >
      <div className="tb-handle" data-handle="move" data-id={el.id} title="Drag to move" />
      {caretLink && (
        <a
          className="tb-open"
          href={caretLink}
          target="_blank"
          rel="noopener noreferrer"
          data-textedit
          // keep the cursor in the text box
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
        >
          Open link ↗
        </a>
      )}
      <div className="tb-body">
        <textarea
          ref={ref}
          data-textedit
          value={text}
          spellCheck
          placeholder="Type here…"
          // with links the text is shown by the layer on top; the box keeps the cursor and selection
          style={{ fontSize: el.fontSize, color: hasLinks ? 'transparent' : color, caretColor: color }}
          onFocus={() => {
            clearTimeout(blurTimer.current)
            focused.current = true
            onFocus(el.id)
            updateCaretLink()
          }}
          onSelect={updateCaretLink}
          onChange={(e) => {
            setText(e.target.value)
            onText(el.id, e.target.value)
          }}
          onBlur={(e) => {
            focused.current = false
            onBlur(el.id, e.target.value)
            // a moment later, so a tap on "Open link" still lands
            blurTimer.current = window.setTimeout(() => setCaretLink(null), 300)
          }}
        />
        {hasLinks && (
          <div className="tb-links" aria-hidden style={{ fontSize: el.fontSize, color }}>
            {parts.map((p, i) =>
              p.href ? (
                <a key={i} href={p.href} tabIndex={-1}>
                  {p.text}
                </a>
              ) : (
                p.text
              ),
            )}
            {/* a final line break still takes a line, as in the text box */}
            {text.endsWith('\n') ? '​' : null}
          </div>
        )}
      </div>
    </div>
  )
})

// ---------- tables ----------

export type TableOp = 'rowAbove' | 'rowBelow' | 'colLeft' | 'colRight' | 'deleteRow' | 'deleteCol' | 'appendRow'

/** Keeps the cell focused (and the iPad keyboard up) when a table button is tapped. */
const keepCellFocus = {
  onPointerDown: (e: React.PointerEvent) => e.preventDefault(),
  onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
}

const TableCell = memo(function TableCell(props: {
  tableId: string
  row: string
  col: string
  value: string
  width: number
  fontSize: number
  header: boolean
  editable: boolean
  onText: (id: string, row: string, col: string, text: string) => void
  onFocus: (row: string, col: string) => void
  onBlur: () => void
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>, row: string, col: string) => void
}) {
  const { tableId, row, col, value, fontSize, header, editable, onText, onFocus, onBlur, onKeyDown } = props
  const ref = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState(value)
  const focused = useRef(false)

  // Take changes from elsewhere (undo, another device) unless the user is typing here.
  useEffect(() => {
    if (!focused.current) setText(value)
  }, [value])

  // As tall as its text; the row is as tall as its tallest cell (the others stretch).
  useLayoutEffect(() => {
    const ta = ref.current!
    ta.style.minHeight = '0px'
    ta.style.height = '0px'
    const h = ta.scrollHeight
    ta.style.height = ''
    ta.style.minHeight = h + 'px'
  }, [text, props.width, fontSize, header])

  return (
    <div className="tbl-cell" style={{ width: props.width }}>
      <textarea
        ref={ref}
        data-textedit
        data-cell={`${row}|${col}`}
        value={text}
        spellCheck
        rows={1}
        tabIndex={editable ? 0 : -1}
        style={{ fontSize }}
        onFocus={() => {
          focused.current = true
          onFocus(row, col)
        }}
        onBlur={() => {
          focused.current = false
          onBlur()
        }}
        onChange={(e) => {
          setText(e.target.value)
          onText(tableId, row, col, e.target.value)
        }}
        onKeyDown={(e) => onKeyDown(e, row, col)}
      />
    </div>
  )
})

export const TableView = memo(function TableView(props: {
  el: TableElement
  /** the page's cell texts; `rev` changes whenever any of them does */
  cells: Y.Map<string>
  rev: number
  ox: number
  oy: number
  /** column widths while being resized */
  widths?: number[]
  /** shown this many times bigger while a selection is being resized */
  scale?: number
  editable: boolean
  /** put the cursor in this cell (a new `n` asks again) */
  focus: { row: string; col: string; n: number } | null
  onText: (id: string, row: string, col: string, text: string) => void
  onFocus: (id: string, row: string, col: string) => void
  onBlur: (id: string) => void
  onHeight: (id: string, h: number) => void
  onOp: (id: string, op: TableOp, row: string, col: string) => void
}) {
  const { el, cells, ox, oy, editable, focus, onText, onFocus, onBlur, onHeight, onOp } = props
  const rootRef = useRef<HTMLDivElement>(null)
  /** the cell with the cursor: the row and column the table buttons act on */
  const [active, setActive] = useState<{ row: string; col: string } | null>(null)
  const widths = props.widths ?? el.cols.map((c) => c.w)
  const color = el.color ? inkColor(el.color) : undefined

  useLayoutEffect(() => {
    const root = rootRef.current!
    const report = () => onHeight(el.id, root.offsetHeight)
    report()
    const ro = new ResizeObserver(report)
    ro.observe(root)
    return () => ro.disconnect()
  }, [el.id, onHeight])

  const focusCell = (row: string, col: string, caret: 'start' | 'end' = 'end') => {
    const ta = rootRef.current?.querySelector<HTMLTextAreaElement>(`textarea[data-cell="${row}|${col}"]`)
    if (!ta) return
    ta.focus({ preventScroll: true })
    const at = caret === 'end' ? ta.value.length : 0
    ta.setSelectionRange(at, at)
  }

  useEffect(() => {
    if (focus) focusCell(focus.row, focus.col)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus])

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>, row: string, col: string) => {
    const r = el.rows.indexOf(row)
    const c = el.cols.findIndex((x) => x.id === col)
    const ta = e.currentTarget
    if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      const i = r * el.cols.length + c + (e.shiftKey ? -1 : 1)
      if (i < 0) return
      // Tab in the last cell adds a row
      if (i >= el.rows.length * el.cols.length) return onOp(el.id, 'appendRow', row, col)
      focusCell(el.rows[Math.floor(i / el.cols.length)], el.cols[i % el.cols.length].id)
      return
    }
    // arrow up at the very start / down at the very end of a cell goes to the cell above / below
    const collapsed = ta.selectionStart === ta.selectionEnd
    if (e.key === 'ArrowUp' && collapsed && ta.selectionStart === 0 && r > 0 && !e.shiftKey) {
      e.preventDefault()
      focusCell(el.rows[r - 1], col)
    } else if (e.key === 'ArrowDown' && collapsed && ta.selectionEnd === ta.value.length && r < el.rows.length - 1 && !e.shiftKey) {
      e.preventDefault()
      focusCell(el.rows[r + 1], col, 'start')
    }
  }

  const cellFocus = useCallback(
    (row: string, col: string) => {
      setActive({ row, col })
      onFocus(el.id, row, col)
    },
    [el.id, onFocus],
  )
  const cellBlur = useCallback(() => {
    // the next cell's focus (if any) comes right after; only hide the buttons if none does
    setTimeout(() => {
      if (!rootRef.current?.contains(document.activeElement)) setActive(null)
    }, 0)
    onBlur(el.id)
  }, [el.id, onBlur])

  // the row or column with the cursor may have been deleted (here or on another device)
  const current = active && el.rows.includes(active.row) && el.cols.some((c) => c.id === active.col) ? active : null
  const op = (o: TableOp) => current && onOp(el.id, o, current.row, current.col)
  // column borders, for dragging a column wider or narrower
  let edge = TABLE.line
  const edges = widths.map((w) => (edge += w) - TABLE.line / 2)

  return (
    <div
      ref={rootRef}
      className={'el-table' + (editable ? ' editable' : '')}
      data-id={el.id}
      style={{
        left: el.x + ox,
        top: el.y + oy,
        color,
        ...(props.scale ? { transform: `scale(${props.scale})`, transformOrigin: '0 0' } : null),
      }}
    >
      <div className="tb-handle" data-handle="move" data-id={el.id} title="Drag to move" />
      {current && editable && (
        <div className="tbl-tools" data-textedit role="toolbar" aria-label="Table">
          <span className="tbl-label">Row</span>
          <button {...keepCellFocus} onClick={() => op('rowAbove')} title="Insert a row above">
            + Above
          </button>
          <button {...keepCellFocus} onClick={() => op('rowBelow')} title="Insert a row below (Tab in the last cell adds one too)">
            + Below
          </button>
          <button {...keepCellFocus} onClick={() => op('deleteRow')} disabled={el.rows.length < 2} title="Delete this row">
            Delete
          </button>
          <span className="sep" />
          <span className="tbl-label">Column</span>
          <button {...keepCellFocus} onClick={() => op('colLeft')} title="Insert a column to the left">
            + Left
          </button>
          <button {...keepCellFocus} onClick={() => op('colRight')} title="Insert a column to the right">
            + Right
          </button>
          <button {...keepCellFocus} onClick={() => op('deleteCol')} disabled={el.cols.length < 2} title="Delete this column">
            Delete
          </button>
        </div>
      )}
      <div className="tbl-grid">
        {el.rows.map((row, ri) => (
          <div key={row} className={'tbl-row' + (ri === 0 ? ' tbl-head' : '')}>
            {el.cols.map((col, ci) => (
              <TableCell
                key={col.id}
                tableId={el.id}
                row={row}
                col={col.id}
                value={cells.get(cellKey(el.id, row, col.id)) ?? ''}
                width={widths[ci]}
                fontSize={el.fontSize}
                header={ri === 0}
                editable={editable}
                onText={onText}
                onFocus={cellFocus}
                onBlur={cellBlur}
                onKeyDown={onKeyDown}
              />
            ))}
          </div>
        ))}
        {editable &&
          edges.map((x, i) => (
            <div
              key={el.cols[i].id}
              className="tbl-col-handle"
              data-handle="col"
              data-id={el.id}
              data-col={i}
              style={{ left: x }}
              title="Drag to change the column width"
            />
          ))}
      </div>
    </div>
  )
})
