/**
 * Lays out the calendar for PDF export, off screen and in light colours: one
 * sheet per month, then the statistics (one sheet per twelve months). Each
 * sheet is handed to `fn` to be turned into a PDF page.
 */
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { monthLabel, readCalendar } from './model'
import { PrintMonth, StatsView } from './views'

export async function withCalendarSheets(title: string, width: number, fn: (sheet: HTMLElement) => Promise<void>) {
  const data = readCalendar()
  const host = document.createElement('div')
  host.className = 'pdf-host'
  const frame = document.createElement('div')
  frame.className = 'pdf-frame cal-pdf'
  frame.style.width = width + 'px'
  host.append(frame)
  document.body.append(host)
  const root = createRoot(frame)

  const sheets = data.months.map((k) => <PrintMonth key={k} data={data} month={k} title={title} />)
  for (let i = 0; i < data.months.length; i += 12) {
    const months = data.months.slice(i, i + 12)
    const span = months.length > 1 ? `${monthLabel(months[0])} – ${monthLabel(months[months.length - 1])}` : monthLabel(months[0])
    sheets.push(
      <div key={'s' + i} className="cal-print">
        <div className="cal-print-title">{title}</div>
        <h2 className="cal-print-month">Statistics · {span}</h2>
        <StatsView data={data} months={months} compact />
      </div>,
    )
  }
  try {
    for (const sheet of sheets) {
      flushSync(() => root.render(sheet))
      await document.fonts.ready
      await fn(frame)
    }
  } finally {
    root.unmount()
    host.remove()
  }
}
