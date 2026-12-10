import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../supabase'
import { SetlistComment } from './SetlistComment'

type Entry = { id: string; title: string; comment: string | null; musical_key: string | null }
type SharedList = { name: string; archived: boolean; entries: Entry[] }

export function SharedSetlistPage({ token, onClose }: { token: string; onClose: () => void }) {
  const [list, setList] = useState<SharedList | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [placeholder, setPlaceholder] = useState('')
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

  return (
    <section className="panel shared-setlist">
      <button type="button" className="link" onClick={onClose}>Back to my library</button>
      <h2>{list?.name ?? 'Shared setlist'}</h2>
      <p>Shared setlist · Scores are not included.</p>
      {error && <div className="error" role="alert">{error}</div>}
      {!list && !error && <p role="status">Loading shared setlist…</p>}
      {list && <>
        {list.archived && <p>This setlist is archived and cannot be edited.</p>}
        <ol className="shared-setlist-entries">
          {list.entries.map((entry, index) => (
            <li key={entry.id}>
              <strong>{entry.title}</strong>{' '}
              {entry.musical_key && <span>Key: {entry.musical_key}</span>}{' '}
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
