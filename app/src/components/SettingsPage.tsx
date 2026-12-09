import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Library } from '../hooks/useLibrary'
import { INSTRUMENTS } from '../lib/instruments'
import { FILTERS, SORTS, VIEWS } from '../lib/sorting'
import type { UserSettings } from '../lib/userSettings'
import { isOffline } from '../lib/connectivity'
import { removeSetlistOffline, useOfflinePins } from '../lib/offlineFiles'
import { ALL_OFFLINE_PIN, saveEverythingOffline } from '../lib/offlineAll'
import { ensureOfflineShell } from '../lib/serviceWorker'
import type { AutomaticOfflineSync } from '../hooks/useAutomaticOfflineSync'

export function SettingsPage({ lib, userId, settings, loadError, onRetry, onSave, autoOffline }: {
  lib: Library
  userId: string
  settings: UserSettings
  loadError: string | null
  onRetry: () => void
  onSave: (settings: UserSettings) => Promise<void>
  autoOffline?: AutomaticOfflineSync
}) {
  const [draft, setDraft] = useState(settings)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const { pins } = useOfflinePins()
  const everything = pins[ALL_OFFLINE_PIN]
  const autoBusy = autoOffline?.status.phase === 'checking' || autoOffline?.status.phase === 'downloading'
  const [offlineProgress, setOfflineProgress] = useState<{ done: number; total: number } | null>(null)
  const [offlineMessage, setOfflineMessage] = useState('')
  const [offlineError, setOfflineError] = useState('')
  const saveEverything = async () => {
    if (offlineProgress) return
    setOfflineError('')
    setOfflineMessage('')
    setOfflineProgress({ done: 0, total: 0 })
    try {
      await ensureOfflineShell()
      const { pin, failed } = await saveEverythingOffline(userId, (done, total) => setOfflineProgress({ done, total }))
      setOfflineMessage(`Saved ${pin.paths.length} files (${(pin.bytes / 1048576).toFixed(1)} MB) for offline use.${failed ? ` ${failed} could not be downloaded.` : ''}`)
    } catch (reason) {
      setOfflineError(reason instanceof Error ? reason.message : 'Could not save offline data.')
    } finally {
      setOfflineProgress(null)
    }
  }
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const change = <K extends keyof UserSettings>(key: K, value: UserSettings[K]) => {
    setDraft((current) => ({ ...current, [key]: value }))
    setMessage('')
    setError('')
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (loadError || savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setError('')
    setMessage('')
    try {
      await onSave(draft)
      setMessage('Settings saved.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save your settings.')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return <div className="settings-page">
    <div className="library-intro"><div><h2>Settings</h2><p>Preferences sync across your devices.</p></div></div>
    {loadError && <div className="error" role="alert">Could not load your settings: {loadError} <button type="button" className="link" onClick={onRetry}>Try again</button></div>}
    <form className="settings-form" onSubmit={(event) => void submit(event)}>
      <fieldset disabled={saving || Boolean(loadError)}>
        <section className="settings-section">
          <h3>Appearance</h3>
          <label>Theme
            <select value={draft.theme} onChange={(event) => change('theme', event.target.value as UserSettings['theme'])}>
              <option value="system">Match device</option><option value="light">Light</option><option value="dark">Dark</option>
            </select>
          </label>
        </section>
        <section className="settings-section">
          <h3>Library defaults</h3>
          <p>These are applied when you open the app. You can still change them in the library.</p>
          <div className="settings-grid">
            <label>Default view
              <select value={draft.library_view} onChange={(event) => change('library_view', event.target.value as UserSettings['library_view'])}>
                <option value="remember">Remember last view on this device</option>
                {VIEWS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label>Default sort
              <select value={draft.library_sort} onChange={(event) => change('library_sort', event.target.value as UserSettings['library_sort'])}>
                {SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label>Default filter
              <select value={draft.library_filter} onChange={(event) => change('library_filter', event.target.value as UserSettings['library_filter'])}>
                {FILTERS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label>Default instrument
              <select value={draft.library_instrument} onChange={(event) => change('library_instrument', event.target.value as UserSettings['library_instrument'])}>
                <option value="all">All instruments</option>
                {INSTRUMENTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          </div>
        </section>
        <section className="settings-section">
          <h3>Videos</h3>
          <label>Default order
            <select value={draft.video_order} onChange={(event) => change('video_order', event.target.value as UserSettings['video_order'])}>
              <option value="original">Library order</option><option value="random">Random</option>
            </select>
          </label>
        </section>
        <button type="submit" className="btn primary">{saving ? 'Saving…' : 'Save settings'}</button>
      </fieldset>
      {message && <p className="settings-message" role="status">{message}</p>}
      {error && <p className="error" role="alert">Could not save your settings: {error}</p>}
    </form>
    <section className="settings-section">
      <h3>Backup</h3>
      <p>Download your data and scores as a zip file.</p>
      <button type="button" className="btn" disabled={lib.backingUp} onClick={() => void lib.backup()}>{lib.backingUp ? 'Preparing…' : 'Download backup'}</button>
    </section>
    <section className="settings-section">
      <h3>Offline data</h3>
      <p>Save all your library data, scores and teaching materials on this device so everything can be read without a connection. Videos still need a connection.</p>
      {autoOffline && <label className="offline-auto-toggle">
        <input type="checkbox" checked={autoOffline.enabled} disabled={Boolean(offlineProgress)} onChange={(event) => autoOffline.setEnabled(event.target.checked)} />
        Automatically update offline data on this device
      </label>}
      {autoOffline && <p>Updates while the app is open and online, including on reconnect. This setting is separate on each device and may use mobile data.</p>}
      <p>Files are stored in this app's browser storage (IndexedDB database <code>sheet-music-offline</code>, store <code>files</code>), not in an accessible folder. The app shell is stored separately in the browser's service worker cache. iOS does not expose a stable file path for these stores.</p>
      {everything && !offlineProgress && <p className="settings-message" role="status">Saved {everything.paths.length} files · {(everything.bytes / 1048576).toFixed(1)} MB · {new Date(everything.savedAt).toLocaleString()}</p>}
      <button type="button" className="btn" disabled={Boolean(offlineProgress) || autoBusy || isOffline()} onClick={() => void saveEverything()}>
        {offlineProgress ? (offlineProgress.total ? `Saving ${offlineProgress.done}/${offlineProgress.total}…` : 'Saving…') : everything ? 'Update offline data' : 'Save everything for offline'}
      </button>
      {everything && !offlineProgress && <button type="button" className="link" disabled={autoBusy || autoOffline?.enabled} onClick={() => void removeSetlistOffline(ALL_OFFLINE_PIN)}>Remove offline data</button>}
      {everything && autoOffline?.enabled && <p>Turn off automatic updates before removing offline data.</p>}
      {offlineMessage && <p className="settings-message" role="status">{offlineMessage}</p>}
      {offlineError && <p className="error" role="alert">Could not save offline data: {offlineError}</p>}
    </section>
  </div>
}
