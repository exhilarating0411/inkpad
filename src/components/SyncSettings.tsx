import { useEffect, useReducer, useState } from 'react'
import { connect, disconnect, loadConfig, pauseSync, resumeSync, syncNow, type SyncState } from '../sync/sync'
import { WORKSPACE_DOC, dirtyDocs, onDirtyChange, pagesMap } from '../store/workspace'
import { formatBytes, requestPersistence, storageStatus, type StorageStatus } from '../store/storage'
import { desktop } from '../desktop/api'
import { APP_VERSION, versionLabel } from '../version'

export default function SyncSettings({ state, onClose }: { state: SyncState; onClose(): void }) {
  const saved = loadConfig()
  const pending = usePending()
  const [owner, setOwner] = useState(saved?.owner ?? '')
  const [repo, setRepo] = useState(saved?.repo ?? 'inkpad-notes')
  const [token, setToken] = useState(saved?.token ?? '')
  const [branch, setBranch] = useState(saved?.branch ?? 'main')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      // tests point the app at a fake GitHub; real use never sets this
      const apiBase = localStorage.getItem('inkpad:test-api') ?? undefined
      await connect({ owner, repo, token, branch, apiBase })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="paste-sheet" onClick={onClose}>
      <form className="sync-card" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="paste-title">Sync with GitHub</div>
        <p className="sync-help">
          Your notes are saved in a <b>private</b> GitHub repository, and every device with these settings stays in sync.
        </p>
        <label>
          GitHub user name
          <input value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="your-name" autoCapitalize="off" autoCorrect="off" spellCheck={false} required />
        </label>
        <label>
          Notes repository
          <input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="inkpad-notes" autoCapitalize="off" autoCorrect="off" spellCheck={false} required />
        </label>
        <label>
          Access token
          <input
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="github_pat_…"
            type="password"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            required
          />
        </label>
        <details>
          <summary>Advanced</summary>
          <label>
            Branch
            <input value={branch} onChange={(e) => setBranch(e.target.value)} autoCapitalize="off" spellCheck={false} />
          </label>
        </details>

        <DeviceStorage />

        {error && <p className="sync-error">{error}</p>}
        {saved && !error && <p className={isPending(state, pending) ? 'sync-waiting' : 'sync-ok'}>{describe(state, pending)}</p>}

        <div className="sync-actions">
          {saved && (
            <button
              type="button"
              className="paste-cancel"
              onClick={() => {
                if (confirm('Stop syncing on this device? Your notes stay on this device and on GitHub.')) {
                  disconnect()
                  onClose()
                }
              }}
            >
              Turn off
            </button>
          )}
          {saved && (
            <button type="button" className="paste-cancel" onClick={() => void syncNow()}>
              Sync now
            </button>
          )}
          <button type="submit" className="primary-btn" disabled={busy}>
            {busy ? 'Checking…' : saved ? 'Save' : 'Connect'}
          </button>
        </div>
        <button type="button" className="link-btn" onClick={onClose}>
          Close
        </button>
        <p className="version-info">Version {versionLabel(APP_VERSION)}</p>
      </form>
    </div>
  )
}

/** How much this device stores, and whether the browser may clear it. */
function DeviceStorage() {
  if (desktop) return <NotesFolder />
  if (import.meta.env.MODE === 'android') {
    return <p className="storage-line">Saved in this Android app. Sync before clearing app data or uninstalling.</p>
  }
  return <BrowserStorage />
}

/** Windows app: where the notes folder is, and changing it. */
function NotesFolder() {
  const [busy, setBusy] = useState(false)
  const change = async () => {
    setBusy(true)
    // nothing may be written while the notes are moved
    await pauseSync()
    const result = await desktop!.changeFolder(!!loadConfig()).catch(() => 'failed' as const)
    // when the folder changed, the app reloads from the new one; otherwise carry on
    if (result === 'cancelled' || result === 'failed') {
      resumeSync()
      setBusy(false)
    }
  }
  return (
    <p className="storage-line">
      Notes are saved in <b>{desktop!.notesFolder}</b>{' '}
      <button type="button" className="link-btn inline" onClick={() => desktop!.revealNotesFolder()}>
        Show in Explorer
      </button>
      {' · '}
      <button type="button" className="link-btn inline" disabled={busy} onClick={() => void change()}>
        {busy ? 'Changing…' : 'Change…'}
      </button>
    </p>
  )
}

function BrowserStorage() {
  const [status, setStatus] = useState<StorageStatus | null>(null)
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    void storageStatus().then(setStatus)
  }, [])
  if (!status) return null
  const used = status.usage !== undefined ? `${formatBytes(status.usage)} on this device` : 'On this device'
  if (status.persisted !== false) {
    return <p className="storage-line">{used}{status.persisted ? ' · kept safe from automatic clearing' : ''}</p>
  }
  return (
    <p className="storage-line storage-warn">
      {used} · the browser may clear it if the device runs out of space.{' '}
      {asked ? (
        <span>Not allowed yet: installing the app (Add to Home Screen / Install) usually allows it.</span>
      ) : (
        <button
          type="button"
          className="link-btn inline"
          onClick={async () => {
            if (await requestPersistence()) setStatus({ ...status, persisted: true })
            else setAsked(true)
          }}
        >
          Keep it safe
        </button>
      )}
    </p>
  )
}

/** What this device has not uploaded yet. */
export interface Pending {
  pages: number
  /** the list of notebooks, sections and pages changed */
  structure: boolean
}

export function usePending(): Pending {
  const [, bump] = useReducer((x: number) => x + 1, 0)
  useEffect(() => {
    const off = onDirtyChange(bump)
    return () => void off()
  }, [])
  const ids = dirtyDocs()
  return { pages: ids.filter((id) => pagesMap.has(id)).length, structure: ids.includes(WORKSPACE_DOC) }
}

function pendingText(p: Pending): string {
  if (p.pages) return `${p.pages} page${p.pages === 1 ? '' : 's'} not uploaded yet`
  if (p.structure) return 'Page list not uploaded yet'
  return ''
}

const pagesLeft = (n: number) => `${n} page${n === 1 ? '' : 's'} to go`

/** Sync is on but something is still waiting to be uploaded (and no sync is running). */
export const isPending = (s: SyncState, p: Pending) => s.kind !== 'off' && s.kind !== 'syncing' && (p.pages > 0 || p.structure)

export function describe(s: SyncState, p: Pending = { pages: 0, structure: false }): string {
  const waiting = pendingText(p)
  switch (s.kind) {
    case 'off':
      return 'Saved on this device · sync is off'
    case 'syncing':
      return s.left ? `Downloading notes · ${pagesLeft(s.left)}` : 'Syncing…'
    case 'offline':
      return waiting ? `Offline · ${waiting}` : 'Offline · will sync when back online'
    case 'error':
      if (s.storage) return s.message
      return `Sync problem: ${s.message}${waiting ? ` · ${waiting}` : ''}`
    case 'idle':
      if (waiting) return waiting
      if (s.left) return `Downloading notes · ${pagesLeft(s.left)}`
      return s.lastSync ? `Synced ${new Date(s.lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Sync on'
  }
}
