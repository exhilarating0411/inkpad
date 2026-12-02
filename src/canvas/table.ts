/**
 * Tables on handwriting pages: where their cell texts live, how they are laid
 * out (the same way as on screen, for the PDF and the clipboard picture) and
 * how they are drawn there.
 *
 * Cell texts are kept in the page's `cells` map, one entry per cell, keyed
 * `${tableId}|${rowId}|${colId}`. Typing in one cell then only changes that
 * entry, so two devices editing different cells of the same table both keep
 * their text when they sync.
 */
import type * as Y from 'yjs'
import { nanoid } from 'nanoid'
import type { CanvasElement, TableElement } from '../store/types'
import { layoutText, type TextLayout } from '../export/text'

/** Geometry shared with the CSS (.el-table): grab bar, borders and cell padding, in world pixels. */
export const TABLE = {
  /** grab bar above the grid */
  bar: 10,
  /** grid line width */
  line: 1,
  padX: 6,
  padY: 4,
  /** narrowest a column can be made */
  minCol: 40,
}

export const cellKey = (tableId: string, rowId: string, colId: string) => `${tableId}|${rowId}|${colId}`

export const tableWidth = (el: TableElement) => TABLE.line + el.cols.reduce((s, c) => s + c.w, 0)

/** A new table with `nRows` rows (the first is the header) and `nCols` columns of width `colW`. */
export function newTable(x: number, y: number, nRows: number, nCols: number, colW: number, fontSize: number, color: string | undefined, z: number): TableElement {
  return {
    id: nanoid(12),
    type: 'table',
    z,
    x,
    y,
    rows: Array.from({ length: nRows }, () => nanoid(8)),
    cols: Array.from({ length: nCols }, () => ({ id: nanoid(8), w: colW })),
    fontSize,
    color,
  }
}

/** The text of every cell, row by row ('' for an empty cell). */
export function tableGrid(el: TableElement, cells: Y.Map<string> | Record<string, string>): string[][] {
  const get = (r: string, c: string) =>
    (isYMap(cells) ? cells.get(cellKey(el.id, r, c)) : cells[`${r}|${c}`]) ?? ''
  return el.rows.map((r) => el.cols.map((c) => get(r, c.id)))
}

const isYMap = (m: unknown): m is Y.Map<string> => typeof (m as Y.Map<string>).observe === 'function'

/** A copy of the table carrying its cell texts (for the clipboard and for duplicates). */
export function withCells(el: CanvasElement, cells: Y.Map<string>): CanvasElement {
  if (el.type !== 'table') return el
  const out: Record<string, string> = {}
  for (const r of el.rows) {
    for (const c of el.cols) {
      const t = cells.get(cellKey(el.id, r, c.id))
      if (t) out[`${r}|${c.id}`] = t
    }
  }
  return { ...el, cells: out }
}

/**
 * Stores a table that carries its cell texts (a pasted or duplicated one) into
 * the page: the texts go to the cells map, the element without them. Call inside
 * a transaction.
 */
export function storeTable(el: TableElement, elements: Y.Map<CanvasElement>, cells: Y.Map<string>) {
  const { cells: texts, ...plain } = el
  elements.set(el.id, plain)
  for (const [k, t] of Object.entries(texts ?? {})) {
    const [r, c] = k.split('|')
    if (t) cells.set(cellKey(el.id, r, c), t)
  }
}

/** Removes the cell texts of a table (or of some of its rows / columns). Call inside a transaction. */
export function deleteCells(el: TableElement, cells: Y.Map<string>, rows = el.rows, cols = el.cols.map((c) => c.id)) {
  for (const r of rows) for (const c of cols) cells.delete(cellKey(el.id, r, c))
}

/** The table as tab-separated text, the way spreadsheets copy and paste it. */
export function tableTsv(grid: string[][]): string {
  return grid.map((row) => row.map((t) => t.replace(/\s*\n\s*/g, ' ')).join('\t')).join('\n')
}

/**
 * Text copied from a spreadsheet (tab-separated, at least two columns and two
 * rows), as rows of cells; null for any other text.
 */
export function parseTsv(text: string): string[][] | null {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n')
  if (lines.length < 2 || lines.length > 200) return null
  const rows = lines.map((l) => l.split('\t'))
  const n = rows[0].length
  if (n < 2 || n > 30 || rows.some((r) => r.length !== n)) return null
  return rows
}

// ---------- layout and drawing (PDF, clipboard picture) ----------

export interface TableLayout {
  /** text of each cell, wrapped into lines */
  cells: TextLayout[][]
  /** height of each row, its bottom grid line included */
  rowH: number[]
  width: number
  /** grid height (the grab bar not included) */
  height: number
}

export function layoutTable(el: TableElement, grid: string[][]): TableLayout {
  const cells = grid.map((row, ri) =>
    row.map((text, ci) => layoutText(text, el.fontSize, Math.max(4, el.cols[ci].w - TABLE.line - 2 * TABLE.padX), ri === 0)),
  )
  const rowH = cells.map((row) => Math.max(...row.map((l) => Math.max(1, l.lines.length) * l.lineHeight)) + 2 * TABLE.padY + TABLE.line)
  return { cells, rowH, width: tableWidth(el), height: TABLE.line + rowH.reduce((s, h) => s + h, 0) }
}

/** Height of the whole element (grab bar included), as measured on screen. */
export const tableHeight = (layout: TableLayout) => TABLE.bar + layout.height

export const TABLE_PRINT = { line: '#b4b0a8', header: '#efede8', text: '#1f1f1f' }

/**
 * Draws the grid with (x, y) at its top-left corner (below the grab bar):
 * paper, header shading, lines and text, in print colours.
 */
export function drawTable(ctx: CanvasRenderingContext2D, el: TableElement, layout: TableLayout, x: number, y: number, textColour: string, paper = '#ffffff') {
  const { rowH, width, height } = layout
  ctx.save()
  // like on screen, the table covers the paper pattern (and anything under it)
  ctx.fillStyle = paper
  ctx.fillRect(x, y, width, height)
  if (rowH.length) {
    ctx.fillStyle = TABLE_PRINT.header
    ctx.fillRect(x, y, width, TABLE.line + rowH[0])
  }
  ctx.fillStyle = TABLE_PRINT.line
  // horizontal lines
  let ly = y
  ctx.fillRect(x, ly, width, TABLE.line)
  for (const h of rowH) {
    ly += h
    ctx.fillRect(x, ly, width, TABLE.line)
  }
  // vertical lines
  let lx = x
  ctx.fillRect(lx, y, TABLE.line, height)
  for (const c of el.cols) {
    lx += c.w
    ctx.fillRect(lx, y, TABLE.line, height)
  }
  ctx.fillStyle = textColour
  ctx.textBaseline = 'middle'
  let top = y + TABLE.line
  layout.cells.forEach((row, ri) => {
    let left = x + TABLE.line
    row.forEach((l, ci) => {
      ctx.font = l.font
      l.lines.forEach((line, i) => ctx.fillText(line, left + TABLE.padX, top + TABLE.padY + (i + 0.5) * l.lineHeight))
      left += el.cols[ci].w
    })
    top += rowH[ri]
  })
  ctx.restore()
}
