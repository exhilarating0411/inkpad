import { useRef, useState } from 'react'
import type { Tool } from '../store/types'
import type { CanvasApi, InkSettings } from '../canvas/Canvas'
import { Icons } from './icons'
import { INK, inkColor } from '../theme'
import type { Paper } from '../paper'
import PaperMenu from './PaperMenu'

// Six swatches per row. Keep the original hex values so existing selections
// still match. The first colour in each palette is the default for new users.
const PEN_NAMES = {
  [INK]: 'Black', '#475569': 'Slate', '#9299a5': 'Grey', '#955e43': 'Brown', '#234779': 'Navy', '#4f46b5': 'Indigo',
  '#dc2626': 'Red', '#ea580c': 'Orange', '#ca8a04': 'Gold', '#16a34a': 'Green', '#2563eb': 'Blue', '#7c3aed': 'Purple',
  '#db2777': 'Rose', '#f76658': 'Coral', '#84b51e': 'Lime', '#0d9488': 'Teal', '#089aca': 'Cyan', '#c43dcc': 'Magenta',
  '#fb91b9': 'Pink', '#ffb477': 'Peach', '#f5cf47': 'Lemon', '#5fd8ae': 'Mint', '#6bbdfc': 'Sky blue', '#b69afa': 'Lavender',
}
const HL_NAMES = {
  '#facc15': 'Yellow', '#fb923c': 'Orange', '#f472b6': 'Pink', '#ac83fa': 'Purple', '#38bdf8': 'Blue', '#4ade80': 'Green',
  '#f6f442': 'Lemon', '#ff6868': 'Coral', '#ed49d6': 'Magenta', '#7886ff': 'Periwinkle', '#18d4c1': 'Turquoise', '#a3e635': 'Lime',
}
export const PEN_COLORS = Object.keys(PEN_NAMES)
export const HL_COLORS = Object.keys(HL_NAMES)
const COLOR_NAMES: Record<string, string> = { ...PEN_NAMES, ...HL_NAMES }
/** the colours always on the toolbar; the others are one tap away under the rainbow button */
const PEN_QUICK = [INK, '#dc2626', '#2563eb']
const HL_QUICK = ['#facc15', '#4ade80', '#38bdf8']
export const PEN_SIZES = [1, 1.5, 2, 4, 7]
const PEN_SIZE_NAMES = ['Extra fine', 'Fine', 'Thin', 'Medium', 'Thick']
const HL_SIZE_NAMES = ['Thin', 'Medium', 'Thick']
/** the dot shown on each size button (px), clearly different even for the fine pens */
const PEN_DOTS = [3, 5, 7, 11, 16]
const HL_DOTS = [4, 9, 14]
const sizeDot = (i: number, highlighter: boolean) => (highlighter ? HL_DOTS : PEN_DOTS)[i]
export const HL_SIZES = [12, 20, 30]
export const TEXT_SIZES = [14, 18, 26]

/** Keeps the text box focused (and the iPad keyboard up) when a style button is tapped. */
const keepFocus = {
  onPointerDown: (e: React.PointerEvent) => e.preventDefault(),
  onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
}

interface Props {
  tool: Tool
  onTool(t: Tool): void
  ink: InkSettings
  onInk(patch: Partial<InkSettings>): void
  api: React.RefObject<CanvasApi | null>
  zoom: number
  paper: Paper
  onPaper(p: Paper): void
  selectionCount: number
  textActive: boolean
  showFingerToggle: boolean
}

/** In this order Alt+1 … Alt+5 pick them (see Canvas.tsx); the letters work outside text boxes. */
export const TOOLS: { id: Tool; label: string; key: string }[] = [
  { id: 'select', label: 'Select & move', key: 'V' },
  { id: 'pen', label: 'Pen', key: 'P' },
  { id: 'highlighter', label: 'Highlighter', key: 'H' },
  { id: 'eraser', label: 'Eraser', key: 'E' },
  { id: 'text', label: 'Text', key: 'T' },
]
const ALT = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌥' : 'Alt+'

const PICKER_WIDTH = 6 * 44 + 26 // six touch targets plus padding and borders

/**
 * A few common colours plus a rainbow button with all of them, so the toolbar
 * stays on one line on a tablet. A colour picked from the panel that is not one
 * of the common ones shows next to them while it is in use.
 */
function ColorPicker({ colors, quick, value, label, onPick, keepTextFocus }: {
  colors: string[]
  quick: string[]
  value: string
  label: string
  onPick(c: string): void
  keepTextFocus?: boolean
}) {
  const [at, setAt] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null)
  const focus = keepTextFocus ? keepFocus : {}
  const shown = quick.includes(value) || !colors.includes(value) ? quick : [...quick, value]
  const name = (c: string) => COLOR_NAMES[c] ?? c
  const swatch = (c: string, close: boolean) => (
    <button
      key={c}
      {...focus}
      className={'swatch' + (value === c ? ' active' : '')}
      style={{ ['--c' as string]: inkColor(c) }}
      title={name(c)}
      aria-label={`${label} ${name(c)}`}
      aria-pressed={value === c}
      onClick={() => {
        onPick(c)
        if (close) setAt(null)
      }}
    />
  )
  return (
    <>
      {shown.map((c) => swatch(c, false))}
      <button
        {...focus}
        className={'swatch more-colors' + (at ? ' open' : '')}
        title="More colours"
        aria-label={`More ${label.toLowerCase()}s`}
        aria-expanded={!!at}
        onClick={(e) => {
          if (at) return setAt(null)
          const r = e.currentTarget.getBoundingClientRect()
          const width = Math.min(PICKER_WIDTH, window.innerWidth - 16)
          const left = Math.max(8, Math.min(r.left + (r.width - width) / 2, window.innerWidth - width - 8))
          // Leave the last row accessible above a tablet's on-screen keyboard.
          const viewport = window.visualViewport
          const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight
          const top = Math.max(viewport?.offsetTop ?? 0, Math.min(r.bottom + 6, bottom - 104))
          setAt({ left, top, width, maxHeight: bottom - top - 8 })
        }}
      />
      {at && (
        <>
          <div className="menu-scrim" {...focus} onClick={() => setAt(null)} />
          <div className="paper-menu color-menu" style={at} role="dialog" aria-label={label}>
            {colors.map((c) => swatch(c, true))}
          </div>
        </>
      )}
    </>
  )
}

export default function Toolbar({ tool, onTool, ink, onInk, api, zoom, paper, onPaper, selectionCount, textActive, showFingerToggle }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const isHl = tool === 'highlighter'
  const showInk = tool === 'pen' || isHl
  const showText = tool === 'text' || (tool === 'select' && textActive)

  return (
    <div className="toolbar" role="toolbar">
      <div className="group">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={'tbtn' + (tool === t.id ? ' active' : '')}
            title={`${t.label} (${t.key} · ${ALT}${TOOLS.indexOf(t) + 1})`}
            aria-label={t.label}
            onClick={() => onTool(t.id)}
          >
            {Icons[t.id]}
          </button>
        ))}
      </div>

      {/* right after the tools, so on a narrow screen it is not what wraps to a second row */}
      <div className="group">
        <button className="tbtn" title="Undo (Ctrl/⌘+Z)" aria-label="Undo" onClick={() => api.current?.undo()}>
          {Icons.undo}
        </button>
        <button className="tbtn" title="Redo (Ctrl/⌘+Shift+Z)" aria-label="Redo" onClick={() => api.current?.redo()}>
          {Icons.redo}
        </button>
      </div>

      {showInk && (
        <div className="group">
          <ColorPicker
            key={tool}
            colors={isHl ? HL_COLORS : PEN_COLORS}
            quick={isHl ? HL_QUICK : PEN_QUICK}
            value={isHl ? ink.hlColor : ink.penColor}
            label="Colour"
            onPick={(c) => onInk(isHl ? { hlColor: c } : { penColor: c })}
          />
          <span className="sep" />
          {(isHl ? HL_SIZES : PEN_SIZES).map((s, i) => (
            <button
              key={s}
              className={'size' + ((isHl ? ink.hlSize : ink.penSize) === s ? ' active' : '')}
              aria-label={(isHl ? HL_SIZE_NAMES : PEN_SIZE_NAMES)[i]}
              title={(isHl ? HL_SIZE_NAMES : PEN_SIZE_NAMES)[i]}
              onClick={() => onInk(isHl ? { hlSize: s } : { penSize: s })}
            >
              <span style={{ width: sizeDot(i, isHl), height: sizeDot(i, isHl) }} />
            </button>
          ))}
        </div>
      )}

      {showText && (
        <div className="group" aria-label="Text style">
          <ColorPicker
            colors={PEN_COLORS}
            quick={PEN_QUICK}
            value={ink.textColor}
            label="Text colour"
            keepTextFocus
            onPick={(c) => {
              onInk({ textColor: c })
              api.current?.styleText({ color: c })
            }}
          />
          <span className="sep" />
          {TEXT_SIZES.map((s, i) => (
            <button
              key={s}
              {...keepFocus}
              className={'text-size' + (ink.textSize === s ? ' active' : '')}
              style={{ fontSize: 12 + i * 4 }}
              aria-label={['Small text', 'Medium text', 'Large text'][i]}
              onClick={() => {
                onInk({ textSize: s })
                api.current?.styleText({ fontSize: s })
              }}
            >
              A
            </button>
          ))}
        </div>
      )}

      {tool === 'select' && selectionCount > 0 && (
        <div className="group">
          <button className="tbtn" title="Delete selection (Del)" aria-label="Delete selection" onClick={() => api.current?.deleteSelection()}>
            {Icons.trash}
          </button>
        </div>
      )}

      <div className="group">
        <button className="tbtn" title="Insert picture" aria-label="Insert picture" onClick={() => fileRef.current?.click()}>
          {Icons.image}
        </button>
        <button className="tbtn" title="Insert table" aria-label="Insert table" onClick={() => api.current?.insertTable()}>
          {Icons.table}
        </button>
        <button className="tbtn" title="Paste (Ctrl/⌘+V)" aria-label="Paste" onClick={() => api.current?.pasteFromClipboard()}>
          {Icons.paste}
        </button>
        <PaperMenu paper={paper} onChange={onPaper} />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            if (files.length) api.current?.insertImages(files)
          }}
        />
      </div>

      {showFingerToggle && (
        <div className="group">
          <button
            className={'tbtn' + (ink.fingerDraw ? ' active' : '')}
            title={ink.fingerDraw ? 'Finger draws (tap to make finger scroll)' : 'Finger scrolls (tap to draw with finger)'}
            aria-label="Draw with finger"
            onClick={() => onInk({ fingerDraw: !ink.fingerDraw })}
          >
            {Icons.finger}
          </button>
        </div>
      )}

      <div className="group zoom">
        <button className="tbtn" aria-label="Zoom out" onClick={() => api.current?.zoomBy(1 / 1.25)}>
          {Icons.minus}
        </button>
        <button className="zoom-label" title="Reset zoom" onClick={() => api.current?.resetZoom()}>
          {Math.round(zoom * 100)}%
        </button>
        <button className="tbtn" aria-label="Zoom in" onClick={() => api.current?.zoomBy(1.25)}>
          {Icons.plus}
        </button>
      </div>
    </div>
  )
}
