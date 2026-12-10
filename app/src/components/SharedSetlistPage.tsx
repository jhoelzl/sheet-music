import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { sharedStorageClient, supabase } from '../supabase'
import { PDF_STORAGE_BUCKET } from '../config'
import { exportFile } from '../lib/exportFile'
import { scoreExtension } from '../lib/setlistExport'
import { SetlistComment } from './SetlistComment'

type Entry = { id: string; title: string; comment: string | null; musical_key: string | null; score_path: string | null }
type SharedList = { name: string; archived: boolean; entries: Entry[] }

export function SharedSetlistPage({ token }: { token: string }) {
  const [list, setList] = useState<SharedList | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [placeholder, setPlaceholder] = useState('')
  const [downloading, setDownloading] = useState<string | null>(null)
  const busyRef = useRef(false)
  const load = useCallback(async () => {
    const { data, error: failure } = await supabase.rpc('sm_shared_setlist', { share_token: token })
    if (failure) { setError(failure.message); return false }
    setList(data as SharedList)
    setError('')
    return true
  }, [token])

  useEffect(() => { void load() }, [load])

  const edit = async (args: { action: string; entry_id?: string; other_id?: string; value?: string | null }) => {
    if (busyRef.current) return false
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      const { error: failure } = await supabase.rpc('sm_shared_setlist_edit', { share_token: token, ...args })
      if (failure) { setError(failure.message); return false }
      await load()
      return true
    } finally { busyRef.current = false; setBusy(false) }
  }
  const addPlaceholder = (event: FormEvent) => {
    event.preventDefault()
    if (!placeholder.trim()) return
    void edit({ action: 'placeholder', value: placeholder }).then((success) => { if (success) setPlaceholder('') })
  }

  const download = async (entry: Entry) => {
    if (!entry.score_path || downloading) return
    setDownloading(entry.id)
    setError('')
    try {
      const { data, error: failure } = await sharedStorageClient(token).storage.from(PDF_STORAGE_BUCKET).download(entry.score_path)
      if (failure) throw failure
      if (!data) throw new Error('The score could not be downloaded.')
      const extension = scoreExtension(new Uint8Array(await data.slice(0, 16).arrayBuffer()))
      const name = Array.from(entry.title, (char) => char.charCodeAt(0) < 32 ? ' ' : char)
        .join('').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 100) || 'score'
      await exportFile(data, `${name}.${extension}`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The score could not be downloaded.')
    } finally { setDownloading(null) }
  }

  return (
    <section className="panel shared-setlist">
      <h2>{list?.name ?? 'Shared setlist'}</h2>
      <p>Shared setlist</p>
      {error && <div className="error" role="alert">{error}</div>}
      {!list && !error && <p role="status">Loading shared setlist…</p>}
      {list && <>
        {list.archived && <p>This setlist is archived and cannot be edited.</p>}
        <ol className="shared-setlist-entries">
          {list.entries.map((entry, index) => (
            <li key={entry.id}>
              <strong>{entry.title}</strong>{' '}
              {entry.musical_key && <span>Key: {entry.musical_key}</span>}{' '}
              {entry.score_path && <button type="button" className="link" disabled={downloading !== null}
                onClick={() => void download(entry)}>{downloading === entry.id ? 'Downloading…' : `Download score for ${entry.title}`}</button>}{' '}
              <button type="button" className="link" aria-label={`Move ${entry.title} up`} disabled={busy || list.archived || index === 0}
                onClick={() => void edit({ action: 'swap', entry_id: entry.id, other_id: list.entries[index - 1].id })}>↑</button>
              <button type="button" className="link" aria-label={`Move ${entry.title} down`} disabled={busy || list.archived || index === list.entries.length - 1}
                onClick={() => void edit({ action: 'swap', entry_id: entry.id, other_id: list.entries[index + 1].id })}>↓</button>
              <SetlistComment title={entry.title} comment={entry.comment} disabled={busy || list.archived}
                onSave={(value) => void edit({ action: 'comment', entry_id: entry.id, value })} />
            </li>
          ))}
        </ol>
        <form onSubmit={addPlaceholder}>
          <label>Placeholder<input value={placeholder} onChange={(event) => setPlaceholder(event.target.value)} /></label>{' '}
          <button type="submit" className="btn" disabled={busy || list.archived || !placeholder.trim()}>Add placeholder</button>
        </form>
        <button type="button" className="link" disabled={busy} onClick={() => void load()}>Refresh</button>
      </>}
    </section>
  )
}
