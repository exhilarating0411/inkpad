// Android sends the port only to the packaged top-level editor. Acknowledge
// each write before reading the next chunk so memory use stays bounded.
let port: MessagePort | undefined
let pending: File | undefined
let offset = 0

if (import.meta.env.MODE === 'android') {
  window.addEventListener('message', (event) => {
    if (port || event.data !== 'neatnotes' || !event.ports[0]) return
    port = event.ports[0]
    port.onmessage = ({ data }) => {
      if (data !== 'next') {
        pending = undefined
        return
      }
      if (!pending || offset >= pending.size) {
        port!.postMessage('end')
        return
      }
      const chunk = pending.slice(offset, offset + 192 * 1024)
      offset += chunk.size
      const reader = new FileReader()
      reader.onload = () => port!.postMessage('data:' + String(reader.result).split(',')[1])
      reader.onerror = () => port!.postMessage('error')
      reader.readAsDataURL(chunk)
    }
  })
  window.addEventListener('neatnotes-back', (event) => {
    // Dismiss overlays through their existing close handlers, front to back.
    for (const selector of ['.menu-scrim', '.paste-sheet', '[aria-label="Calendar"][aria-expanded="true"]', '[aria-label="Close search"]', '.scrim']) {
      const backdrop = document.querySelector<HTMLElement>(selector)
      if (!backdrop) continue
      event.preventDefault()
      backdrop.click()
      return
    }
  })
}

// Finish any composing text before the system picker or print preview takes
// focus. Otherwise the IME may resume an old composition when returning.
function endEditing() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

export function saveAndroidFile(file: File) {
  if (!port) return alert('File saving is not ready yet. Please try again.')
  if (pending) return alert('Please finish saving the previous file first.')
  endEditing()
  pending = file
  offset = 0
  port.postMessage('save:' + file.name)
}

export function printDocument() {
  if (import.meta.env.MODE !== 'android') return window.print()
  if (!port) return alert('Printing is not ready yet. Please try again.')
  endEditing()
  port.postMessage('print')
}
