import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { nanoid } from 'nanoid'
import type { CanvasElement, ImageElement, StrokeElement, TableElement, TextElement, Tool, Viewport } from '../store/types'
import { LOCAL, TYPING, openPage } from '../store/workspace'
import { storeImage } from '../store/images'
import { PREDICT_MS, computeBBox, isIPadPen, recentPointAt, strokeOptions, strokePath } from './ink'
import {
  elementBounds,
  elementInLasso,
  elementInRect,
  lassoIsRect,
  pointInRect,
  polygonBounds,
  rectFromPoints,
  rectsOverlap,
  scaleElement,
  scaleRect,
  strokeHit,
  unionBounds,
  type Rect,
  type Scale,
} from './geometry'
import { ImageView, StrokePath, TableView, TextBox, openLink, type TableOp } from './ElementViews'
import { TABLE, cellKey, deleteCells, newTable, parseTsv, storeTable, tableWidth, withCells } from './table'
import { inkColor } from '../theme'
import { PATTERN_GAP, paperCss, patternImage, type Paper } from '../paper'
import { clipFromHtml, cloneElements, copyElements, lastClip, type Clip } from './clipboard'
import { noteInk } from '../store/activity'
import { Icons } from '../components/icons'

export interface CanvasApi {
  undo(): void
  redo(): void
  insertImages(files: Blob[]): void
  pasteFromClipboard(): void
  zoomBy(factor: number): void
  resetZoom(): void
  deleteSelection(): void
  /** Restyle the text box or table being edited (or the selected ones). */
  styleText(patch: { color?: string; fontSize?: number }): void
  /** A new table in the middle of the screen, with the cursor in its first cell. */
  insertTable(): void
}

export interface CanvasContext {
  selectionCount: number
  /** a text box is being edited or is selected */
  textActive: boolean
}

export interface InkSettings {
  penColor: string
  penSize: number
  hlColor: string
  hlSize: number
  textColor: string
  textSize: number
  /** Let a finger draw even after a pen has been seen. */
  fingerDraw: boolean
}

interface Props {
  pageId: string
  paper: Paper
  tool: Tool
  ink: InkSettings
  apiRef: RefObject<CanvasApi | null>
  onToolChange(t: Tool): void
  onPenDetected(): void
  penDetected: boolean
  onZoomChange(scale: number): void
  onContextChange(ctx: CanvasContext): void
}

type Gesture =
  | {
      kind: 'draw'
      pointerId: number
      points: number[]
      /** time of each point (ms), to guess where the pen is heading */
      times: number[]
      /** the pen touched down with pressure 0: the first real reading replaces the stand-in */
      firstPressureMissing: boolean
      color: string
      size: number
      highlighter: boolean
      pressure: boolean
      uniform?: true
    }
  | { kind: 'erase'; pointerId: number }
  | { kind: 'pan'; pointerId: number; lastX: number; lastY: number; startX: number; startY: number; moved: boolean; tap?: 'clear' | 'text' | 'eraser-toggle' }
  | { kind: 'pinch'; ids: [number, number]; startDist: number; startScale: number; worldX: number; worldY: number }
  | { kind: 'move'; pointerId: number; startX: number; startY: number }
  | { kind: 'resize'; pointerId: number; id: string; startX: number; startW: number; ratio: number; isImage: boolean; min: number }
  /** drag one column border of a table */
  | { kind: 'colresize'; pointerId: number; id: string; col: number; startX: number; startW: number }
  /** resize the whole selection about its top-left corner (ax, ay); (bw, bh) = its size when started */
  | { kind: 'scale'; pointerId: number; ax: number; ay: number; bw: number; bh: number }
  /** select by drawing around things (screen points); a tap on `hit` selects just that stroke */
  | { kind: 'lasso'; pointerId: number; pts: number[]; hit?: string; additive: boolean }

const MIN_SCALE = 0.1
const MAX_SCALE = 8
const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s))
const vpKey = (id: string) => `inkpad:vp:${id}`
const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * The live line, extended to where the pen will probably be `ms` from now
 * (from its speed over the last ~25 ms). Hides some of the delay between the
 * pen and the screen; the guess is dropped when the pen lifts.
 */
function withPrediction(points: number[], times: number[], ms: number): number[] {
  const n = times.length
  if (ms <= 0 || n < 3) return points
  const last = n - 1
  let first = last
  while (first > 0 && times[last] - times[first - 1] <= 25) first--
  const dt = times[last] - times[first]
  if (first === last || dt <= 0) return points
  const vx = (points[last * 3] - points[first * 3]) / dt
  const vy = (points[last * 3 + 1] - points[first * 3 + 1]) / dt
  let dx = vx * ms
  let dy = vy * ms
  // never guess far: a sudden turn would draw a visible spike
  const len = Math.hypot(dx, dy)
  const max = 20
  if (len > max) {
    dx = (dx / len) * max
    dy = (dy / len) * max
  }
  if (len < 0.5) return points
  return [...points, points[last * 3] + dx, points[last * 3 + 1] + dy, points[last * 3 + 2]]
}

/**
 * Size of the ink drawing area, centred on the origin (ink outside it still shows: overflow is
 * visible; it only scrolls less smoothly). Measured in Chrome: up to 100 000 scrolling stays fast
 * at every zoom, at 200 000 it is slow again.
 */
const INK_AREA = 100_000
/** Width of a new text box: as wide as fits on screen up to MAX, never narrower than MIN. */
const TEXT_MIN_W = 360
const TEXT_MAX_W = 640
/** the toolbar buttons in order; Alt/⌥+1…5 picks them */
const TOOL_ORDER: Tool[] = ['select', 'pen', 'highlighter', 'eraser', 'text']

function isTextInput(el: Element | null) {
  return !!el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || (el as HTMLElement).isContentEditable)
}

export default function Canvas(props: Props) {
  const { pageId, tool, ink, apiRef } = props
  const page = openPage(pageId)

  const rootRef = useRef<HTMLDivElement>(null)
  const livePathRef = useRef<SVGPathElement>(null)
  const [elements, setElements] = useState<CanvasElement[]>([])
  const elementsRef = useRef(elements)
  elementsRef.current = elements

  const [vp, setVpState] = useState<Viewport>(() => loadViewport(pageId))
  /**
   * The zoom the page content was last drawn at. While zooming, the drawn
   * picture is only stretched (fast, but a shrunken picture gets jagged
   * edges); once zooming stops, the content is drawn again at the new zoom so
   * ink stays smooth at any size.
   */
  const [drawnAt, setDrawnAt] = useState<Viewport>(vp)
  const vpRef = useRef(vp)
  const setVp = useCallback((v: Viewport) => {
    vpRef.current = v
    setVpState(v)
  }, [])

  const [selection, setSelectionState] = useState<Set<string>>(new Set())
  const selectionRef = useRef(selection)
  const setSelection = useCallback((s: Set<string>) => {
    selectionRef.current = s
    setSelectionState(s)
  }, [])

  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null)
  const [resize, setResize] = useState<{ id: string; w: number; h: number } | null>(null)
  /** the table column whose border is being dragged, and its width so far */
  const [colResize, setColResize] = useState<{ id: string; col: number; w: number } | null>(null)
  /** bumped whenever a table cell's text changes (here, by undo or from another device) */
  const [cellsRev, setCellsRev] = useState(0)
  /** a table cell to put the cursor in (a new `n` asks again) */
  const [tableFocus, setTableFocus] = useState<{ id: string; row: string; col: string; n: number } | null>(null)
  /** the table cell that last had the cursor, so a colour or size pick can return to it */
  const lastCell = useRef<{ id: string; row: string; col: string } | null>(null)
  /** the selection being resized: shown scaled until the pen lifts */
  const [scaling, setScaling] = useState<Scale | null>(null)
  /** the lasso being drawn (screen coordinates); shown as a rectangle when it encloses almost nothing */
  const [lasso, setLasso] = useState<{ pts: number[]; rect: boolean } | null>(null)
  /** how often each clip was pasted here, so repeated pastes do not land on top of each other */
  const pasteCount = useRef(new Map<string, number>())
  const [editingId, setEditingId] = useState<string | null>(null)

  const gesture = useRef<Gesture | null>(null)
  const touches = useRef(new Map<number, { x: number; y: number }>())
  const penDown = useRef(false)
  const spaceHeld = useRef(false)
  const textHeights = useRef(new Map<string, number>())
  const clearLiveAfterRender = useRef(false)
  const liveFrame = useRef(0)
  const propsRef = useRef(props)
  propsRef.current = props
  const lastFingerTap = useRef<{ t: number; x: number; y: number } | null>(null)
  const toolBeforeEraser = useRef<Tool>('pen')
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null)
  const [pasteSheet, setPasteSheet] = useState(false)
  const [focusedText, setFocusedText] = useState<string | null>(null)
  /** last text box that had focus, and when it lost it (tapping a toolbar button may blur it on iPad) */
  const lastText = useRef<{ id: string; blurredAt: number } | null>(null)
  const blurTimer = useRef(0)

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 900)
    return () => clearTimeout(t)
  }, [toast])

  /**
   * Safari does not expose the Apple Pencil double-tap to web pages, so a quick
   * double-tap with a finger toggles pen ⇄ eraser instead.
   */
  const onFingerTap = (x: number, y: number) => {
    const now = performance.now()
    const prev = lastFingerTap.current
    if (!prev || now - prev.t > 350 || Math.hypot(x - prev.x, y - prev.y) > 40) {
      lastFingerTap.current = { t: now, x, y }
      return
    }
    lastFingerTap.current = null
    const current = propsRef.current.tool
    if (current === 'eraser') {
      const back = toolBeforeEraser.current
      propsRef.current.onToolChange(back)
      setToast({ text: back === 'highlighter' ? 'Highlighter' : 'Pen', key: now })
    } else {
      toolBeforeEraser.current = current
      propsRef.current.onToolChange('eraser')
      setToast({ text: 'Eraser', key: now })
    }
  }

  // ---------- subscribe to the page document ----------
  useEffect(() => {
    let alive = true
    const update = () => {
      if (!alive) return
      setElements([...page.elements.values()].sort((a, b) => a.z - b.z))
    }
    const cellsChanged = () => alive && setCellsRev((n) => n + 1)
    page.elements.observe(update)
    page.cells.observe(cellsChanged)
    update()
    page.ready.then(update)
    setSelection(new Set())
    const v = loadViewport(pageId)
    setVp(v)
    setDrawnAt(v)
    return () => {
      alive = false
      page.elements.unobserve(update)
      page.cells.unobserve(cellsChanged)
    }
  }, [page, pageId, setSelection, setVp])

  // The new stroke is now drawn by React, so hide the live preview without a flicker.
  useLayoutEffect(() => {
    if (clearLiveAfterRender.current) {
      clearLiveAfterRender.current = false
      livePathRef.current?.setAttribute('d', '')
    }
  }, [elements])

  // Drop selected ids that no longer exist (after undo, erase, delete…)
  useEffect(() => {
    const ids = new Set(elements.map((e) => e.id))
    const sel = selectionRef.current
    if ([...sel].some((id) => !ids.has(id))) setSelection(new Set([...sel].filter((id) => ids.has(id))))
  }, [elements, setSelection])

  useEffect(() => {
    const textSelected = elements.some((el) => (el.type === 'text' || el.type === 'table') && selection.has(el.id))
    props.onContextChange({ selectionCount: selection.size, textActive: !!focusedText || textSelected })
  }, [selection, focusedText, elements, props.onContextChange])
  useEffect(() => props.onZoomChange(vp.scale), [vp.scale, props.onZoomChange])

  // Zooming stopped: draw the content again, sharp, at the new zoom.
  // (Scrolling alone needs no redraw: a moved picture stays sharp.)
  useEffect(() => {
    if (vp.scale === drawnAt.scale) return
    const t = setTimeout(() => setDrawnAt(vpRef.current), 200)
    return () => clearTimeout(t)
  }, [vp, drawnAt.scale])

  // Remember where each page was scrolled to.
  useEffect(() => {
    const t = setTimeout(() => localStorage.setItem(vpKey(pageId), JSON.stringify(vp)), 300)
    return () => clearTimeout(t)
  }, [vp, pageId])

  // Leaving the select tool clears the selection.
  useEffect(() => {
    if (tool !== 'select') setSelection(new Set())
  }, [tool, setSelection])

  // ---------- coordinate helpers ----------
  const toScreen = (e: { clientX: number; clientY: number }) => {
    const r = rootRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const rootRect = () => rootRef.current!.getBoundingClientRect()
  /** The link in a text box under this point of the window (with `pad` px of slack for fingers), if any. */
  const linkAtPoint = (clientX: number, clientY: number, pad = 0): string | null => {
    for (const a of rootRef.current!.querySelectorAll<HTMLAnchorElement>('.tb-links a')) {
      for (const r of a.getClientRects()) {
        if (clientX >= r.left - pad && clientX <= r.right + pad && clientY >= r.top - pad && clientY <= r.bottom + pad) return a.href
      }
    }
    return null
  }
  const toWorld = (sx: number, sy: number) => {
    const v = vpRef.current
    return { x: (sx - v.x) / v.scale, y: (sy - v.y) / v.scale }
  }
  const viewportCenterWorld = () => {
    const r = rootRef.current!.getBoundingClientRect()
    return toWorld(r.width / 2, r.height / 2)
  }
  const zoomAround = (sx: number, sy: number, newScale: number) => {
    const v = vpRef.current
    const s = clampScale(newScale)
    const wx = (sx - v.x) / v.scale
    const wy = (sy - v.y) / v.scale
    setVp({ scale: s, x: sx - wx * s, y: sy - wy * s })
  }

  // ---------- editing operations ----------
  /** One undoable step. */
  const transact = (fn: () => void) => {
    page.undo.stopCapturing()
    page.doc.transact(fn, LOCAL)
  }
  const nextZ = () => Date.now() + Math.random()

  const deleteIds = (ids: Iterable<string>) =>
    transact(() => {
      for (const id of ids) {
        const el = page.elements.get(id)
        if (el?.type === 'table') deleteCells(el, page.cells)
        page.elements.delete(id)
      }
    })

  /** A new text box at this point, or centred on it (pasted text). */
  const createText = (wx: number, wy: number, text = '', centred = false) => {
    const { textColor, textSize } = propsRef.current.ink
    const view = viewRect()
    const margin = 24 / vpRef.current.scale
    const room = centred ? view.w - 2 * margin : view.x + view.w - margin - wx
    const w = Math.round(Math.max(TEXT_MIN_W, Math.min(TEXT_MAX_W, room)))
    const el: TextElement = {
      id: nanoid(12),
      type: 'text',
      z: nextZ(),
      x: centred ? wx - w / 2 : wx,
      y: wy - textSize * 0.8,
      w,
      text,
      fontSize: textSize,
      color: textColor,
    }
    transact(() => page.elements.set(el.id, el))
    if (!text) setEditingId(el.id)
    return el
  }

  /**
   * A new table centred in the visible part of the page: 3 x 3 (a header and two rows) or the
   * given cell texts (pasted from a spreadsheet). An empty one gets the cursor in its first cell.
   */
  const createTable = (grid?: string[][]) => {
    const { textColor, textSize } = propsRef.current.ink
    const view = viewRect()
    const nRows = grid?.length ?? 3
    const nCols = grid?.[0].length ?? 3
    const room = view.w - 48 / vpRef.current.scale
    const colW = Math.round(Math.max(TABLE.minCol * 2, Math.min(grid ? 200 : 160, room / nCols)))
    const c = viewportCenterWorld()
    const rowH = textSize * 1.5 + 2 * TABLE.padY + TABLE.line
    const el = newTable(0, 0, nRows, nCols, colW, textSize, textColor, nextZ())
    el.x = Math.round(c.x - tableWidth(el) / 2)
    el.y = Math.round(c.y - (TABLE.bar + nRows * rowH) / 2)
    if (grid) {
      const cells: Record<string, string> = {}
      grid.forEach((row, r) =>
        row.forEach((t, ci) => {
          if (t.trim()) cells[`${el.rows[r]}|${el.cols[ci].id}`] = t.trim()
        }),
      )
      el.cells = cells
    }
    transact(() => storeTable(el, page.elements, page.cells))
    if (grid) {
      propsRef.current.onToolChange('select')
      setSelection(new Set([el.id]))
    } else {
      const t = propsRef.current.tool
      if (t !== 'select' && t !== 'text') propsRef.current.onToolChange('select')
      setTableFocus({ id: el.id, row: el.rows[0], col: el.cols[0].id, n: performance.now() })
    }
  }

  /** Pasted text: a table if it came from a spreadsheet, otherwise a text box. */
  const pasteText = (text: string) => {
    const grid = parseTsv(text)
    if (grid) return createTable(grid)
    const c = viewportCenterWorld()
    createText(c.x, c.y, text, true)
  }

  const insertImages = async (files: Blob[], at?: { x: number; y: number }) => {
    const center = at ?? viewportCenterWorld()
    const rootW = rootRef.current!.clientWidth
    const added: string[] = []
    let offset = 0
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue
      try {
        const img = await storeImage(file)
        const maxW = (rootW * 0.6) / vpRef.current.scale
        const w = Math.min(img.width, maxW)
        const h = (w * img.height) / img.width
        const el: ImageElement = {
          id: nanoid(12),
          type: 'image',
          z: nextZ(),
          x: center.x - w / 2 + offset,
          y: center.y - h / 2 + offset,
          w,
          h,
          imageId: img.id,
        }
        transact(() => page.elements.set(el.id, el))
        added.push(el.id)
        offset += 24 / vpRef.current.scale
      } catch (err) {
        console.error('Could not add image', err)
        alert('Sorry, that image could not be added.')
      }
    }
    if (added.length) {
      propsRef.current.onToolChange('select')
      setSelection(new Set(added))
    }
  }

  /** Handles whatever was pasted: images first (a copied web image also carries its URL as text). */
  const handlePasteData = (data: DataTransfer): boolean => {
    const clip = clipFromHtml(data.getData('text/html'))
    if (clip) {
      pasteClip(clip)
      return true
    }
    const files: File[] = []
    for (const item of data.items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile()
        if (f) files.push(f)
      }
    }
    if (!files.length) files.push(...[...data.files].filter((f) => f.type.startsWith('image/')))
    if (files.length) {
      void insertImages(files)
      return true
    }
    const text = data.getData('text/plain')
    if (text.trim()) {
      pasteText(text)
      return true
    }
    return pasteLocalClip()
  }

  /** What was copied here when the system clipboard could not take it. */
  const pasteLocalClip = () => {
    const clip = lastClip()
    if (!clip || clip.system) return false
    pasteClip(clip)
    return true
  }

  const pasteFromClipboard = async () => {
    // Reading the clipboard from a button needs https. Over plain http (or if the
    // browser refuses) show a box the user can paste into with the system Paste menu.
    if (!window.isSecureContext || !navigator.clipboard?.read) {
      setPasteSheet(true)
      return
    }
    try {
      const items = await navigator.clipboard.read()
      // copied in this app: paste the real ink, not its picture
      for (const item of items) {
        if (!item.types.includes('text/html')) continue
        const clip = clipFromHtml(await (await item.getType('text/html')).text())
        if (clip) return pasteClip(clip)
      }
      const images: Blob[] = []
      let text = ''
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'))
        if (imgType) images.push(await item.getType(imgType))
        else if (item.types.includes('text/plain')) text += await (await item.getType('text/plain')).text()
      }
      if (images.length) await insertImages(images)
      else if (text.trim()) pasteText(text)
      else if (!pasteLocalClip()) alert('The clipboard is empty.')
    } catch (err) {
      // refused (e.g. the Paste bubble was dismissed): the device's own copy, or the paste box
      console.warn(err)
      if (!pasteLocalClip()) setPasteSheet(true)
    }
  }

  // ---------- copy, cut, paste, duplicate ----------
  const selectedElements = () => elementsRef.current.filter((el) => selectionRef.current.has(el.id))
  /** the selection as copies that carry their table cell texts */
  const selectedCopies = () => selectedElements().map((el) => withCells(el, page.cells))

  const addElements = (els: CanvasElement[]) => {
    if (!els.length) return
    transact(() => {
      for (const el of els) {
        if (el.type === 'table') storeTable(el, page.elements, page.cells)
        else page.elements.set(el.id, el)
      }
    })
    propsRef.current.onToolChange('select')
    setSelection(new Set(els.map((el) => el.id)))
  }

  /** Copies the selection; returns false if nothing is selected. */
  const copySelection = (): boolean => {
    const els = selectedCopies()
    const bounds = unionBounds(els, textHeights.current)
    if (!bounds) return false
    void copyElements(pageId, els, bounds)
    setToast({ text: 'Copied', key: performance.now() })
    return true
  }

  const cutSelection = () => {
    const els = selectedElements()
    if (!copySelection()) return
    // pasting a cut puts it back where it was
    const clip = lastClip()
    if (clip) pasteCount.current.set(clip.id, -1)
    deleteIds(els.map((el) => el.id))
    setToast({ text: 'Cut', key: performance.now() })
  }

  /** Visible part of the page in world coordinates. */
  const viewRect = (): Rect => {
    const r = rootRef.current!.getBoundingClientRect()
    const v = vpRef.current
    return { x: -v.x / v.scale, y: -v.y / v.scale, w: r.width / v.scale, h: r.height / v.scale }
  }

  /** Pastes next to the original if it is on screen, otherwise in the middle of the screen. */
  const pasteClip = (clip: Clip) => {
    const b = clip.bounds
    let dx: number
    let dy: number
    if (clip.page === pageId && rectsOverlap(b, viewRect())) {
      const n = (pasteCount.current.get(clip.id) ?? 0) + 1
      pasteCount.current.set(clip.id, n)
      dx = dy = (24 / vpRef.current.scale) * n
    } else {
      const c = viewportCenterWorld()
      dx = c.x - (b.x + b.w / 2)
      dy = c.y - (b.y + b.h / 2)
    }
    addElements(cloneElements(clip.elements, dx, dy))
  }

  const duplicateSelection = () => {
    const off = 24 / vpRef.current.scale
    addElements(cloneElements(selectedCopies(), off, off))
  }

  const styleText = (patch: { color?: string; fontSize?: number }) => {
    const recent = lastText.current && performance.now() - lastText.current.blurredAt < 1500 ? lastText.current.id : null
    const target = focusedText ?? recent
    const ids = target ? [target] : [...selectionRef.current]
    transact(() => {
      for (const id of ids) {
        const el = page.elements.get(id)
        if (el?.type === 'text' || el?.type === 'table') page.elements.set(id, { ...el, ...patch })
      }
    })
    // keep typing in the box (or table cell) after picking a colour
    if (target && document.activeElement?.tagName !== 'TEXTAREA') {
      const cell = lastCell.current?.id === target ? lastCell.current : null
      const sel = cell ? `.el-table[data-id="${target}"] textarea[data-cell="${cell.row}|${cell.col}"]` : `.el-text[data-id="${target}"] textarea`
      rootRef.current?.querySelector<HTMLTextAreaElement>(sel)?.focus({ preventScroll: true })
    }
  }

  const commitDrag = (dx: number, dy: number) => {
    if (!dx && !dy) return
    transact(() => {
      for (const id of selectionRef.current) {
        const el = page.elements.get(id)
        if (!el) continue
        if (el.type === 'stroke') page.elements.set(id, { ...el, dx: el.dx + dx, dy: el.dy + dy })
        else page.elements.set(id, { ...el, x: el.x + dx, y: el.y + dy })
      }
    })
  }

  const eraseAt = (wx: number, wy: number) => {
    const r = 8 / vpRef.current.scale
    const hits = elementsRef.current.filter((el) => el.type === 'stroke' && strokeHit(el, wx, wy, r)).map((el) => el.id)
    // no stopCapturing here: everything erased in one drag is a single undo step
    if (hits.length)
      page.doc.transact(() => {
        for (const id of hits) page.elements.delete(id)
      }, LOCAL)
  }

  const hitTest = (wx: number, wy: number): CanvasElement | null => {
    const els = elementsRef.current
    const tol = 6 / vpRef.current.scale
    for (let i = els.length - 1; i >= 0; i--) {
      const el = els[i]
      if (el.type === 'stroke' && strokeHit(el, wx, wy, tol)) return el
    }
    for (const type of ['text', 'table', 'image'] as const) {
      for (let i = els.length - 1; i >= 0; i--) {
        const el = els[i]
        if (el.type === type && pointInRect(wx, wy, elementBounds(el, textHeights.current))) return el
      }
    }
    return null
  }

  apiRef.current = {
    undo: () => page.undo.undo(),
    redo: () => page.undo.redo(),
    insertImages: (files) => void insertImages(files),
    pasteFromClipboard: () => void pasteFromClipboard(),
    zoomBy: (f) => {
      const r = rootRef.current!.getBoundingClientRect()
      zoomAround(r.width / 2, r.height / 2, vpRef.current.scale * f)
    },
    resetZoom: () => {
      const r = rootRef.current!.getBoundingClientRect()
      zoomAround(r.width / 2, r.height / 2, 1)
    },
    deleteSelection: () => deleteIds(selectionRef.current),
    styleText,
    insertTable: () => createTable(),
  }

  // ---------- live stroke preview ----------
  const renderLive = () => {
    liveFrame.current = 0
    const g = gesture.current
    const path = livePathRef.current
    if (!path || !g || g.kind !== 'draw') return
    path.setAttribute('d', strokePath(withPrediction(g.points, g.times, PREDICT_MS), strokeOptions(g, false)))
  }
  const scheduleLive = () => {
    if (!liveFrame.current) liveFrame.current = requestAnimationFrame(renderLive)
  }
  const cancelDraw = () => {
    if (gesture.current?.kind === 'draw') {
      gesture.current = null
      livePathRef.current?.setAttribute('d', '')
      noteInk(false)
    }
  }

  /** How much bigger the selection gets when its corner is dragged to (wx, wy): along the diagonal, so it keeps its shape. */
  const scaleFactor = (g: { ax: number; ay: number; bw: number; bh: number }, wx: number, wy: number) => {
    const k = ((wx - g.ax) * g.bw + (wy - g.ay) * g.bh) / (g.bw * g.bw + g.bh * g.bh)
    return Math.min(20, Math.max(0.1, k))
  }

  // ---------- pointer input ----------
  const onPointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement
    // Ctrl/⌘-click on a link in a text box opens it, whatever the tool
    if ((e.ctrlKey || e.metaKey) && e.pointerType !== 'touch') {
      const href = linkAtPoint(e.clientX, e.clientY)
      if (href) {
        e.preventDefault()
        openLink(href)
        return
      }
    }
    const editingText = target.closest('[data-textedit]') && (tool === 'select' || tool === 'text')
    if (editingText) return // let the textarea handle it
    if (target.closest('.sel-actions')) return // copy / cut / … buttons above the selection

    const active = document.activeElement
    if (isTextInput(active) && active !== target) (active as HTMLElement).blur()
    e.preventDefault()

    const s = toScreen(e)

    if (e.pointerType === 'pen') {
      if (!props.penDetected) props.onPenDetected()
      penDown.current = true
      // A palm touched down first: stop whatever it started.
      const g = gesture.current
      if (g && (g.kind === 'pinch' || (g.kind === 'pan' && touches.current.has(g.pointerId)))) gesture.current = null
      touches.current.clear()
    }

    if (e.pointerType === 'touch') {
      if (penDown.current) return // palm while writing
      touches.current.set(e.pointerId, s)
      if (touches.current.size >= 2) {
        cancelDraw()
        const [a, b] = [...touches.current.entries()]
        const w = toWorld((a[1].x + b[1].x) / 2, (a[1].y + b[1].y) / 2)
        gesture.current = {
          kind: 'pinch',
          ids: [a[0], b[0]],
          startDist: Math.hypot(a[1].x - b[1].x, a[1].y - b[1].y) || 1,
          startScale: vpRef.current.scale,
          worldX: w.x,
          worldY: w.y,
        }
        setDrag(null)
        setLasso(null)
        return
      }
    }

    if (gesture.current) return // already busy with another pointer
    try {
      rootRef.current!.setPointerCapture(e.pointerId)
    } catch {
      /* pointer already gone; the gesture still works without capture */
    }
    const w = toWorld(s.x, s.y)
    const startPan = (tap?: 'clear' | 'text' | 'eraser-toggle') => {
      gesture.current = { kind: 'pan', pointerId: e.pointerId, lastX: s.x, lastY: s.y, startX: s.x, startY: s.y, moved: false, tap }
    }

    // Move / resize handles
    const handle = target.closest<HTMLElement>('[data-handle]')
    if (handle?.dataset.handle === 'scale') {
      const box = unionBounds(selectedElements(), textHeights.current)
      if (box && box.w + box.h > 0) gesture.current = { kind: 'scale', pointerId: e.pointerId, ax: box.x, ay: box.y, bw: box.w, bh: box.h }
      return
    }
    if (handle && (tool === 'select' || tool === 'text')) {
      const id = handle.dataset.id!
      const el = page.elements.get(id)
      if (!el) return
      if (handle.dataset.handle === 'col') {
        const col = Number(handle.dataset.col)
        if (el.type === 'table' && el.cols[col]) gesture.current = { kind: 'colresize', pointerId: e.pointerId, id, col, startX: w.x, startW: el.cols[col].w }
        return
      }
      if (handle.dataset.handle === 'move') {
        if (!selectionRef.current.has(id)) setSelection(new Set([id]))
        if (tool !== 'select') props.onToolChange('select')
        gesture.current = { kind: 'move', pointerId: e.pointerId, startX: w.x, startY: w.y }
      } else if (el.type === 'image' || el.type === 'text' || el.type === 'table') {
        gesture.current = {
          kind: 'resize',
          pointerId: e.pointerId,
          id,
          startX: w.x,
          startW: el.type === 'table' ? tableWidth(el) : el.w,
          ratio: el.type === 'image' ? el.h / el.w : 0,
          isImage: el.type === 'image',
          min: el.type === 'image' ? 24 : el.type === 'table' ? el.cols.length * (TABLE.minCol / 2) : 80,
        }
      }
      return
    }

    if (e.button === 1 || spaceHeld.current) return startPan()

    const touch = e.pointerType === 'touch'
    const fingerPans = touch && props.penDetected && !ink.fingerDraw

    switch (tool) {
      case 'pen':
      case 'highlighter': {
        if (fingerPans) return startPan('eraser-toggle')
        const hl = tool === 'highlighter'
        const isPen = e.pointerType === 'pen'
        const uniform = !hl && isIPadPen(e.pointerType, navigator)
        const color = hl ? ink.hlColor : ink.penColor
        gesture.current = {
          kind: 'draw',
          pointerId: e.pointerId,
          points: [round1(w.x), round1(w.y), isPen ? e.pressure || 0.5 : 0.5],
          times: [e.timeStamp],
          firstPressureMissing: isPen && !e.pressure,
          color,
          size: hl ? ink.hlSize : ink.penSize,
          highlighter: hl,
          pressure: isPen && !hl,
          uniform: uniform || undefined,
        }
        const path = livePathRef.current!
        // The same preview path is reused when switching between tools.
        path.style.fill = uniform ? 'none' : inkColor(color)
        path.style.stroke = uniform ? inkColor(color) : 'none'
        path.style.strokeWidth = uniform ? String(ink.penSize) : ''
        path.setAttribute('opacity', hl ? '0.35' : '1')
        noteInk(true)
        scheduleLive()
        return
      }
      case 'eraser':
        if (fingerPans) return startPan('eraser-toggle')
        noteInk(true)
        gesture.current = { kind: 'erase', pointerId: e.pointerId }
        page.undo.stopCapturing()
        eraseAt(w.x, w.y)
        return
      case 'text':
        if (touch) return startPan('text')
        createText(w.x, w.y)
        return
      case 'select': {
        const sel = selectionRef.current
        const additive = e.shiftKey || e.metaKey || e.ctrlKey
        // inside what is selected: drag it
        const selBox = unionBounds(selectedElements(), textHeights.current)
        const pad = 8 / vpRef.current.scale
        if (!additive && selBox && pointInRect(w.x, w.y, { x: selBox.x - pad, y: selBox.y - pad, w: selBox.w + 2 * pad, h: selBox.h + 2 * pad })) {
          gesture.current = { kind: 'move', pointerId: e.pointerId, startX: w.x, startY: w.y }
          return
        }
        const hit = hitTest(w.x, w.y)
        // a picture or text box: select and drag it straight away
        if (hit && hit.type !== 'stroke') {
          if (additive) {
            const next = new Set(sel)
            if (next.has(hit.id)) next.delete(hit.id)
            else next.add(hit.id)
            setSelection(next)
          } else if (!sel.has(hit.id)) setSelection(new Set([hit.id]))
          gesture.current = { kind: 'move', pointerId: e.pointerId, startX: w.x, startY: w.y }
          return
        }
        // fingers scroll when a pen does the selecting
        if (fingerPans) return startPan('clear')
        // otherwise draw around what to select; starting on a line is fine (a tap selects that line)
        if (!additive) setSelection(new Set())
        gesture.current = { kind: 'lasso', pointerId: e.pointerId, pts: [s.x, s.y], hit: hit?.id, additive }
        return
      }
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const s = toScreen(e)
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) touches.current.set(e.pointerId, s)
    const g = gesture.current
    if (!g) return

    if (g.kind === 'pinch') {
      const a = touches.current.get(g.ids[0])
      const b = touches.current.get(g.ids[1])
      if (!a || !b) return
      const scale = clampScale((g.startScale * Math.hypot(a.x - b.x, a.y - b.y)) / g.startDist)
      const cx = (a.x + b.x) / 2
      const cy = (a.y + b.y) / 2
      setVp({ scale, x: cx - g.worldX * scale, y: cy - g.worldY * scale })
      return
    }
    if (e.pointerId !== g.pointerId) return

    switch (g.kind) {
      case 'draw': {
        const evs = e.nativeEvent.getCoalescedEvents?.() ?? []
        for (const ev of evs.length ? evs : [e.nativeEvent]) {
          const p = toScreen(ev)
          const w = toWorld(p.x, p.y)
          const x = round1(w.x)
          const y = round1(w.y)
          const pressure = g.pressure ? Math.round((ev.pressure || 0.5) * 100) / 100 : 0.5
          if (g.firstPressureMissing && ev.pressure > 0) {
            // iPad often reports 0 at touch-down: keep the real first reading, not the stand-in
            g.points[2] = pressure
            g.firstPressureMissing = false
          }
          // iPad sends each Apple Pencil point again once its pressure is known: a correction, not a new point
          const again = recentPointAt(g.points, x, y)
          if (again >= 0) {
            if (g.pressure) g.points[again + 2] = pressure
            continue
          }
          // A delayed Pencil correction can be older than our coordinate
          // window. Don't backtrack, but keep distinct points with equal times.
          if (g.uniform && ev.timeStamp < g.times[g.times.length - 1]) continue
          g.points.push(x, y, pressure)
          g.times.push(ev.timeStamp)
        }
        noteInk(true)
        scheduleLive()
        return
      }
      case 'erase': {
        const w = toWorld(s.x, s.y)
        noteInk(true)
        eraseAt(w.x, w.y)
        return
      }
      case 'pan': {
        const v = vpRef.current
        setVp({ ...v, x: v.x + s.x - g.lastX, y: v.y + s.y - g.lastY })
        g.lastX = s.x
        g.lastY = s.y
        if (Math.hypot(s.x - g.startX, s.y - g.startY) > 6) g.moved = true
        return
      }
      case 'move': {
        const w = toWorld(s.x, s.y)
        setDrag({ dx: w.x - g.startX, dy: w.y - g.startY })
        return
      }
      case 'resize': {
        const w = toWorld(s.x, s.y)
        const newW = Math.max(g.min, g.startW + w.x - g.startX)
        setResize({ id: g.id, w: newW, h: newW * g.ratio })
        return
      }
      case 'colresize': {
        const w = toWorld(s.x, s.y)
        setColResize({ id: g.id, col: g.col, w: Math.max(TABLE.minCol, g.startW + w.x - g.startX) })
        return
      }
      case 'scale': {
        const w = toWorld(s.x, s.y)
        setScaling({ ax: g.ax, ay: g.ay, k: scaleFactor(g, w.x, w.y) })
        return
      }
      case 'lasso': {
        const n = g.pts.length
        if (Math.hypot(s.x - g.pts[n - 2], s.y - g.pts[n - 1]) < 3) return
        g.pts.push(s.x, s.y)
        setLasso({ pts: [...g.pts], rect: lassoIsRect(g.pts) })
        return
      }
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const cancelled = e.type === 'pointercancel'
    if (e.pointerType === 'touch') touches.current.delete(e.pointerId)
    if (e.pointerType === 'pen') penDown.current = false
    const g = gesture.current
    if (!g) return
    if (g.kind === 'pinch') {
      if (touches.current.size < 2) gesture.current = null
      return
    }
    if (e.pointerId !== g.pointerId) return
    gesture.current = null
    if (g.kind === 'draw' || g.kind === 'erase') noteInk(false)

    switch (g.kind) {
      case 'draw': {
        if (liveFrame.current) cancelAnimationFrame(liveFrame.current)
        liveFrame.current = 0
        if (cancelled) {
          livePathRef.current?.setAttribute('d', '')
          return
        }
        const el: StrokeElement = {
          id: nanoid(12),
          type: 'stroke',
          z: nextZ(),
          points: g.points,
          color: g.color,
          size: g.size,
          highlighter: g.highlighter,
          pressure: g.pressure,
          ...(g.uniform && { uniform: g.uniform }),
          dx: 0,
          dy: 0,
          bbox: computeBBox(g.points),
        }
        clearLiveAfterRender.current = true
        transact(() => page.elements.set(el.id, el))
        return
      }
      case 'move': {
        const s = toScreen(e)
        const w = toWorld(s.x, s.y)
        setDrag(null)
        if (!cancelled) commitDrag(w.x - g.startX, w.y - g.startY)
        return
      }
      case 'resize': {
        setResize(null)
        const s = toScreen(e)
        const w = toWorld(s.x, s.y)
        const el = page.elements.get(g.id)
        if (cancelled || !el || el.type === 'stroke') return
        const newW = Math.max(g.min, g.startW + w.x - g.startX)
        transact(() =>
          page.elements.set(
            g.id,
            el.type === 'image' ? { ...el, w: newW, h: newW * g.ratio } : el.type === 'table' ? { ...el, cols: scaledCols(el, newW) } : { ...el, w: newW },
          ),
        )
        return
      }
      case 'colresize': {
        setColResize(null)
        const s = toScreen(e)
        const w = toWorld(s.x, s.y)
        const el = page.elements.get(g.id)
        if (cancelled || el?.type !== 'table' || !el.cols[g.col]) return
        const newW = Math.round(Math.max(TABLE.minCol, g.startW + w.x - g.startX))
        if (newW === el.cols[g.col].w) return
        transact(() => page.elements.set(g.id, { ...el, cols: el.cols.map((c, i) => (i === g.col ? { ...c, w: newW } : c)) }))
        return
      }
      case 'scale': {
        setScaling(null)
        const s = toScreen(e)
        const w = toWorld(s.x, s.y)
        const k = scaleFactor(g, w.x, w.y)
        if (cancelled || Math.abs(k - 1) < 0.005) return
        const sc = { ax: g.ax, ay: g.ay, k }
        transact(() => {
          for (const id of selectionRef.current) {
            const el = page.elements.get(id)
            if (el) page.elements.set(id, scaleElement(el, sc))
          }
        })
        return
      }
      case 'lasso': {
        setLasso(null)
        if (cancelled) return
        const s = toScreen(e)
        const pts = [...g.pts, s.x, s.y]
        const box = polygonBounds(pts)
        const keep = g.additive ? [...selectionRef.current] : []
        if (box.w < 6 && box.h < 6) {
          // a tap: select the line under the pen, if any
          if (!g.hit) return
          const next = new Set(keep)
          if (g.additive && next.has(g.hit)) next.delete(g.hit)
          else next.add(g.hit)
          setSelection(next)
          return
        }
        const v = vpRef.current
        const worldPts = pts.map((n, i) => (i % 2 === 0 ? (n - v.x) / v.scale : (n - v.y) / v.scale))
        let picked: CanvasElement[]
        if (lassoIsRect(pts)) {
          const r = rectFromPoints(pts[0], pts[1], s.x, s.y)
          const a = toWorld(r.x, r.y)
          const wr = { x: a.x, y: a.y, w: r.w / v.scale, h: r.h / v.scale }
          picked = elementsRef.current.filter((el) => elementInRect(el, wr, textHeights.current))
        } else {
          const wbox = polygonBounds(worldPts)
          picked = elementsRef.current.filter((el) => elementInLasso(el, worldPts, wbox, textHeights.current))
        }
        setSelection(new Set([...keep, ...picked.map((el) => el.id)]))
        return
      }
      case 'pan':
        if (!g.moved && !cancelled) {
          // a finger tap on a link opens it
          const href = g.tap && linkAtPoint(g.startX + rootRect().left, g.startY + rootRect().top, 6)
          if (href) return openLink(href)
          if (g.tap === 'eraser-toggle') onFingerTap(g.startX, g.startY)
          if (g.tap === 'clear') setSelection(new Set())
          if (g.tap === 'text') {
            const w = toWorld(g.startX, g.startY)
            createText(w.x, w.y)
          }
        }
        return
    }
  }

  // ---------- wheel, touch defaults, keyboard, paste ----------
  useEffect(() => {
    const root = rootRef.current!
    // Text boxes grow to fit their text, so the wheel always scrolls or zooms the canvas.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = root.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) {
        zoomAround(e.clientX - r.left, e.clientY - r.top, vpRef.current.scale * Math.exp(-e.deltaY * 0.01))
      } else {
        const v = vpRef.current
        const k = e.deltaMode === 1 ? 16 : 1
        setVp({ ...v, x: v.x - e.deltaX * k, y: v.y - e.deltaY * k })
      }
    }
    // iOS: stop page scrolling, text selection loupes and Scribble on the canvas.
    const stopTouch = (e: TouchEvent) => {
      if (!(e.target as Element).closest('[data-textedit], .sel-actions')) e.preventDefault()
    }
    const stopGesture = (e: Event) => e.preventDefault()
    root.addEventListener('wheel', onWheel, { passive: false })
    root.addEventListener('touchstart', stopTouch, { passive: false })
    root.addEventListener('touchmove', stopTouch, { passive: false })
    root.addEventListener('gesturestart', stopGesture)
    return () => {
      root.removeEventListener('wheel', onWheel)
      root.removeEventListener('touchstart', stopTouch)
      root.removeEventListener('touchmove', stopTouch)
      root.removeEventListener('gesturestart', stopGesture)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Alt/⌥+1…5 picks a tool, also while typing in a text box (by key position: ⌥1 types ¡ on a Mac)
      const digit = /^Digit([1-5])$/.exec(e.code)
      if (digit && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault()
        const next = TOOL_ORDER[Number(digit[1]) - 1]
        const active = document.activeElement as HTMLElement | null
        if (next !== 'text' && next !== 'select' && active && rootRef.current?.contains(active)) active.blur()
        propsRef.current.onToolChange(next)
        return
      }
      if (isTextInput(document.activeElement)) {
        if (e.key === 'Escape') (document.activeElement as HTMLElement).blur()
        return
      }
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (e.key === ' ') {
        spaceHeld.current = true
        e.preventDefault()
      } else if (mod && k === 'z') {
        e.preventDefault()
        if (e.shiftKey) page.undo.redo()
        else page.undo.undo()
      } else if (mod && k === 'y') {
        e.preventDefault()
        page.undo.redo()
      } else if (mod && k === 'a') {
        e.preventDefault()
        propsRef.current.onToolChange('select')
        setSelection(new Set(elementsRef.current.map((el) => el.id)))
      } else if (mod && (k === 'c' || k === 'x' || k === 'd') && !e.shiftKey && !e.altKey) {
        // with nothing selected, leave the browser's own copy alone
        if (!selectionRef.current.size) return
        e.preventDefault()
        if (k === 'c') copySelection()
        else if (k === 'x') cutSelection()
        else duplicateSelection()
      } else if (e.key.startsWith('Arrow') && !mod && selectionRef.current.size) {
        e.preventDefault()
        const step = (e.shiftKey ? 10 : 1) / vpRef.current.scale
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
        commitDrag(dx, dy)
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectionRef.current.size) {
          e.preventDefault()
          deleteIds(selectionRef.current)
        }
      } else if (e.key === 'Escape') {
        setSelection(new Set())
      } else if (!mod && !e.altKey) {
        const tools: Record<string, Tool> = { v: 'select', p: 'pen', h: 'highlighter', e: 'eraser', t: 'text' }
        if (tools[k]) propsRef.current.onToolChange(tools[k])
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') spaceHeld.current = false
    }
    const onPaste = (e: ClipboardEvent) => {
      const data = e.clipboardData
      if (!data || e.defaultPrevented) return
      // Inside a text box, text pastes into the box as usual (also when it was copied here).
      const ours = !!clipFromHtml(data.getData('text/html'))
      const hasImage = [...data.items].some((i) => i.kind === 'file' && i.type.startsWith('image/'))
      if ((ours || !hasImage) && isTextInput(document.activeElement)) return
      if (handlePasteData(data)) e.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('paste', onPaste)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page])

  // ---------- text box callbacks (stable so TextBox can stay memoised) ----------
  const onText = useCallback(
    (id: string, text: string) => {
      const el = page.elements.get(id)
      if (el?.type === 'text') page.doc.transact(() => page.elements.set(id, { ...el, text }), TYPING)
    },
    [page],
  )
  /** A text box or table cell lost the cursor. */
  const leaveText = useCallback((id: string) => {
    setEditingId((cur) => (cur === id ? null : cur))
    lastText.current = { id, blurredAt: performance.now() }
    // Delay hiding the text toolbar so a tap on a colour still lands.
    clearTimeout(blurTimer.current)
    blurTimer.current = window.setTimeout(() => setFocusedText((cur) => (cur === id ? null : cur)), 300)
  }, [])
  const onTextBlur = useCallback(
    (id: string, text: string) => {
      leaveText(id)
      if (!text.trim() && page.elements.get(id)?.type === 'text') page.doc.transact(() => page.elements.delete(id), TYPING)
    },
    [page, leaveText],
  )
  const onTextFocus = useCallback(
    (id: string) => {
      clearTimeout(blurTimer.current)
      setFocusedText(id)
      setSelection(new Set())
    },
    [setSelection],
  )
  const onHeight = useCallback((id: string, h: number) => {
    textHeights.current.set(id, h)
  }, [])

  // ---------- table callbacks ----------
  const onCellText = useCallback(
    (id: string, row: string, col: string, text: string) => {
      page.doc.transact(() => {
        const key = cellKey(id, row, col)
        if (text) page.cells.set(key, text)
        else page.cells.delete(key)
      }, TYPING)
    },
    [page],
  )
  const onCellFocus = useCallback(
    (id: string, row: string, col: string) => {
      lastCell.current = { id, row, col }
      onTextFocus(id)
    },
    [onTextFocus],
  )
  const onTableOp = useCallback(
    (id: string, op: TableOp, row: string, col: string) => {
      const el = page.elements.get(id)
      if (el?.type !== 'table') return
      const r = el.rows.indexOf(row)
      const c = el.cols.findIndex((x) => x.id === col)
      if (r < 0 || c < 0) return
      let next: TableElement = el
      let focus = { row, col }
      const newRow = nanoid(8)
      const newCol = { id: nanoid(8), w: el.cols[c].w }
      switch (op) {
        case 'rowAbove':
        case 'rowBelow':
        case 'appendRow': {
          const at = op === 'rowAbove' ? r : op === 'rowBelow' ? r + 1 : el.rows.length
          next = { ...el, rows: [...el.rows.slice(0, at), newRow, ...el.rows.slice(at)] }
          focus = { row: newRow, col: op === 'appendRow' ? el.cols[0].id : col }
          break
        }
        case 'colLeft':
        case 'colRight': {
          const at = op === 'colLeft' ? c : c + 1
          next = { ...el, cols: [...el.cols.slice(0, at), newCol, ...el.cols.slice(at)] }
          focus = { row, col: newCol.id }
          break
        }
        case 'deleteRow':
          if (el.rows.length < 2) return
          next = { ...el, rows: el.rows.filter((x) => x !== row) }
          focus = { row: next.rows[Math.min(r, next.rows.length - 1)], col }
          break
        case 'deleteCol':
          if (el.cols.length < 2) return
          next = { ...el, cols: el.cols.filter((x) => x.id !== col) }
          focus = { row, col: next.cols[Math.min(c, next.cols.length - 1)].id }
          break
      }
      page.undo.stopCapturing()
      page.doc.transact(() => {
        if (op === 'deleteRow') deleteCells(el, page.cells, [row])
        if (op === 'deleteCol') deleteCells(el, page.cells, el.rows, [col])
        page.elements.set(id, next)
      }, LOCAL)
      setTableFocus({ id, ...focus, n: performance.now() })
    },
    [page],
  )

  // ---------- rendering ----------
  const offsetFor = (id: string) => (drag && selection.has(id) ? drag : null)
  /** zoom change since the content was last drawn */
  const rel = vp.scale / drawnAt.scale
  const scaleFor = (id: string) => (scaling && selection.has(id) ? scaling : undefined)
  const images = elements.filter((e): e is ImageElement => e.type === 'image')
  const texts = elements.filter((e): e is TextElement => e.type === 'text')
  const tables = elements.filter((e): e is TableElement => e.type === 'table')
  const strokes = elements.filter((e): e is StrokeElement => e.type === 'stroke')
  const textEditable = tool === 'select' || tool === 'text'
  const gap = PATTERN_GAP[props.paper.pattern] * vp.scale
  const single = selection.size === 1 ? elements.find((e) => selection.has(e.id)) : undefined
  const selected = selection.size ? elements.filter((e) => selection.has(e.id)) : []

  // copy / cut / duplicate / delete, just above the selection (below it near the top edge)
  let actions: { left: number; top: number } | null = null
  const selBox = tool === 'select' && !drag && !resize && !lasso && !scaling ? unionBounds(selected, textHeights.current) : null
  if (selBox && rootRef.current) {
    const W = rootRef.current.clientWidth
    const H = rootRef.current.clientHeight
    const left = selBox.x * vp.scale + vp.x + (selBox.w * vp.scale) / 2
    const top = selBox.y * vp.scale + vp.y - 54
    const below = (selBox.y + selBox.h) * vp.scale + vp.y + 14
    const half = W > 560 ? 190 : 90 // half the bar's width (labels are hidden on narrow screens)
    actions = {
      left: Math.min(W - half, Math.max(half, left)),
      top: top >= 8 ? top : Math.min(H - 52, Math.max(8, below)),
    }
  }

  return (
    <>
    <div
      ref={rootRef}
      className={`canvas tool-${tool}`}
      // only the paper colour here: nothing on this element changes while scrolling (see .paper-layer)
      style={{ backgroundColor: paperCss(props.paper.color), backgroundImage: 'none', ['--page-paper' as string]: paperCss(props.paper.color) }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={(e) => e.preventDefault()}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'))
        if (!files.length) return
        const s = toScreen(e)
        void insertImages(files, toWorld(s.x, s.y))
      }}
    >
      {/* The paper pattern on its own layer, one tile larger on each side, slid by less than a tile.
          Scrolling then only moves layers and repaints nothing: a repaint makes the browser sort
          every stroke of the page into layers again, which made scrolling stutter on full pages.
          (The pattern gets too dense to be useful when zoomed far out.) */}
      {gap >= 8 && patternImage(props.paper.pattern) !== 'none' && (
        <div
          className="paper-layer"
          style={{
            width: `calc(100% + ${2 * gap}px)`,
            height: `calc(100% + ${2 * gap}px)`,
            backgroundImage: patternImage(props.paper.pattern),
            backgroundSize: `${gap}px ${gap}px`,
            transform: `translate(${(((vp.x % gap) + gap) % gap) - gap}px, ${(((vp.y % gap) + gap) % gap) - gap}px)`,
          }}
        />
      )}
      {/* outer: only the change since the content was drawn (moved by the compositor, no redraw);
          inner: the zoom it was drawn at (part of the drawing, so ink is drawn sharp at that zoom) */}
      <div className="world" style={{ transform: `translate(${vp.x - rel * drawnAt.x}px, ${vp.y - rel * drawnAt.y}px) scale(${rel})` }}>
      <div
        className="world-inner"
        style={{
          transform: `translate(${drawnAt.x}px, ${drawnAt.y}px) scale(${drawnAt.scale})`,
          ['--inv' as string]: 1 / drawnAt.scale,
        }}
      >
        {images.map((el) => {
          const sc = scaleFor(el.id)
          if (sc) {
            const b = scaleRect(el, sc)
            return <ImageView key={el.id} el={el} ox={b.x - el.x} oy={b.y - el.y} w={b.w} h={b.h} />
          }
          const o = offsetFor(el.id)
          const r = resize?.id === el.id ? resize : null
          return <ImageView key={el.id} el={el} ox={o?.dx ?? 0} oy={o?.dy ?? 0} w={r?.w} h={r?.h} />
        })}
        {tables.map((el) => {
          const sc = scaleFor(el.id)
          const o = sc ? { dx: sc.ax + (el.x - sc.ax) * sc.k - el.x, dy: sc.ay + (el.y - sc.ay) * sc.k - el.y } : offsetFor(el.id)
          const widths =
            resize?.id === el.id
              ? scaledCols(el, resize.w).map((c) => c.w)
              : colResize?.id === el.id
                ? el.cols.map((c, i) => (i === colResize.col ? colResize.w : c.w))
                : undefined
          return (
            <TableView
              key={el.id}
              el={el}
              cells={page.cells}
              rev={cellsRev}
              ox={o?.dx ?? 0}
              oy={o?.dy ?? 0}
              scale={sc?.k}
              widths={widths}
              editable={textEditable}
              focus={tableFocus?.id === el.id ? tableFocus : null}
              onText={onCellText}
              onFocus={onCellFocus}
              onBlur={leaveText}
              onHeight={onHeight}
              onOp={onTableOp}
            />
          )
        })}
        {texts.map((el) => {
          const sc = scaleFor(el.id)
          const o = sc ? { dx: sc.ax + (el.x - sc.ax) * sc.k - el.x, dy: sc.ay + (el.y - sc.ay) * sc.k - el.y } : offsetFor(el.id)
          return (
            <TextBox
              key={el.id}
              el={el}
              ox={o?.dx ?? 0}
              oy={o?.dy ?? 0}
              scale={sc?.k}
              w={resize?.id === el.id ? resize.w : undefined}
              editable={textEditable}
              autoFocus={editingId === el.id}
              onText={onText}
              onBlur={onTextBlur}
              onFocus={onTextFocus}
              onHeight={onHeight}
            />
          )
        })}
        {/* A large drawing area around the origin rather than a 1×1 one with the ink overflowing it:
            with everything outside its box, Chrome sorted every stroke into layers again on each
            scroll step (about 30 ms per frame on a page of 1500 strokes). Coordinates are unchanged. */}
        <svg className="ink" strokeLinecap="round" strokeLinejoin="round" width={INK_AREA} height={INK_AREA} style={{ left: -INK_AREA / 2, top: -INK_AREA / 2 }}>
          <g transform={`translate(${INK_AREA / 2} ${INK_AREA / 2})`}>
            {strokes.map((el) => {
              const o = offsetFor(el.id)
              return <StrokePath key={el.id} el={el} ox={o?.dx} oy={o?.dy} scale={scaleFor(el.id)} />
            })}
            <path ref={livePathRef} />
          </g>
        </svg>
        {selected.map((el) => {
            let b = elementBounds(el, textHeights.current)
            const o = offsetFor(el.id)
            if (o) b = { ...b, x: b.x + o.dx, y: b.y + o.dy }
            if (resize?.id === el.id) b = { ...b, w: resize.w, h: el.type === 'image' ? resize.h : b.h }
            if (colResize?.id === el.id && el.type === 'table') b = { ...b, w: b.w + colResize.w - el.cols[colResize.col].w }
            if (scaling) b = scaleRect(b, scaling)
            return <div key={el.id} className="sel-box" style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />
          })}
        {/* one picture or text box keeps its own handle (a text box then rewraps); anything else scales as a whole */}
        {tool === 'select' && selected.length > 0 && !(single && single.type !== 'stroke') && !drag && !lasso && (() => {
          let b = unionBounds(selected, textHeights.current)!
          if (scaling) b = scaleRect(b, scaling)
          return <div className="resize-handle" data-handle="scale" title="Drag to resize" style={{ left: b.x + b.w, top: b.y + b.h }} />
        })()}
        {single && single.type !== 'stroke' && !drag && (() => {
          let b = elementBounds(single, textHeights.current)
          if (resize?.id === single.id) b = { ...b, w: resize.w, h: single.type === 'image' ? resize.h : b.h }
          return <div className="resize-handle" data-handle="resize" data-id={single.id} style={{ left: b.x + b.w, top: b.y + b.h }} />
        })()}
      </div>
      </div>
      {lasso &&
        (lasso.rect ? (
          (() => {
            const n = lasso.pts.length
            const r = rectFromPoints(lasso.pts[0], lasso.pts[1], lasso.pts[n - 2], lasso.pts[n - 1])
            return <div className="band" style={{ left: r.x, top: r.y, width: r.w, height: r.h }} />
          })()
        ) : (
          <svg className="lasso" width="100%" height="100%">
            <polygon points={lasso.pts.join(' ')} />
          </svg>
        ))}
      {actions && (
        <div className="sel-actions" style={{ left: actions.left, top: actions.top }} role="toolbar" aria-label="Selection">
          <button onClick={() => copySelection()} title="Copy (Ctrl/⌘+C)">
            {Icons.copy}
            <span>Copy</span>
          </button>
          <button onClick={() => cutSelection()} title="Cut (Ctrl/⌘+X)">
            {Icons.cut}
            <span>Cut</span>
          </button>
          <button onClick={() => duplicateSelection()} title="Duplicate (Ctrl/⌘+D)">
            {Icons.duplicate}
            <span>Duplicate</span>
          </button>
          <button onClick={() => deleteIds(selectionRef.current)} title="Delete (Del)">
            {Icons.trash}
            <span>Delete</span>
          </button>
        </div>
      )}
      {toast && (
        <div key={toast.key} className="toast">
          {toast.text}
        </div>
      )}
      {elements.length === 0 && (
        <div className="empty-hint">
          {props.penDetected ? 'Write with your pen, ' : 'Pick the pen to draw, '}
          the <b>T</b> tool to type, or paste an image or a table.
        </div>
      )}
    </div>
    {pasteSheet && <PasteSheet onData={handlePasteData} onImages={(b) => void insertImages(b)} onClose={() => setPasteSheet(false)} />}
    </>
  )
}

/**
 * A box to paste into with the system Paste menu (long-press → Paste on iPad/iPhone,
 * or the paste key above the iPad keyboard). Needed where a page may not read the
 * clipboard directly, e.g. Safari over plain http.
 */
function PasteSheet(props: { onData(d: DataTransfer): boolean; onImages(b: Blob[]): void; onClose(): void }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState('')
  useEffect(() => {
    boxRef.current?.focus()
  }, [])
  return (
    <div className="paste-sheet" onClick={props.onClose}>
      <div className="paste-card" onClick={(e) => e.stopPropagation()}>
        <div className="paste-title">Paste here</div>
        <div
          ref={boxRef}
          className="paste-target"
          contentEditable
          suppressContentEditableWarning
          data-textedit
          onPaste={(e) => {
            if (props.onData(e.clipboardData)) {
              e.preventDefault()
              props.onClose()
              return
            }
            // Some browsers only paste the picture into the box; pick it up from there.
            setStatus('Reading…')
            setTimeout(async () => {
              const img = boxRef.current?.querySelector('img')
              try {
                if (!img?.src) throw new Error('no image')
                const blob = await (await fetch(img.src)).blob()
                props.onImages([blob])
                props.onClose()
              } catch {
                if (boxRef.current) boxRef.current.innerHTML = ''
                setStatus('Could not read that. Try the picture button instead.')
              }
            }, 60)
          }}
          onInput={() => {
            // typing is not useful here; keep the box clean
            if (boxRef.current && !boxRef.current.querySelector('img')) boxRef.current.textContent = ''
          }}
        />
        <p className="paste-help">
          Tap the box above and choose <b>Paste</b>
          <br />
          (or press <b>Ctrl+V</b> / <b>⌘V</b>).
        </p>
        {status && <p className="paste-status">{status}</p>}
        <button className="paste-cancel" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </div>
  )
}

function loadViewport(pageId: string): Viewport {
  try {
    const v = JSON.parse(localStorage.getItem(vpKey(pageId)) ?? '')
    if (typeof v?.x === 'number' && typeof v?.scale === 'number') return v
  } catch {
    /* first visit */
  }
  return { x: 40, y: 40, scale: 1 }
}

/** The table's columns made `w` wide in all, each keeping its share of the width. */
function scaledCols(el: TableElement, w: number): TableElement['cols'] {
  const k = (w - TABLE.line) / Math.max(1, tableWidth(el) - TABLE.line)
  return el.cols.map((c) => ({ ...c, w: Math.max(TABLE.minCol / 2, Math.round(c.w * k)) }))
}
