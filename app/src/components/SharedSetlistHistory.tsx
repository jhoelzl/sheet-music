import { useCallback, useEffect, useState } from 'react'
import { sharedStorageClient } from '../supabase'

type Detail = { title?: string; other?: string; from?: string | number | null; to?: string | number | null }
type Change = { id: number; created_at: string; action: string; detail: Detail }

const quote = (value: string | number | null | undefined) => value === null || value === undefined || value === '' ? 'empty' : `“${value}”`

function describe({ action, detail }: Change): string {
  if (action === 'comment') return `Edited the comment on “${detail.title}”: ${quote(detail.from)} → ${quote(detail.to)}`
  if (action === 'placeholder') return `Added the placeholder “${detail.title}”`
  if (action === 'swap') return `Moved “${detail.title}” from position ${detail.from} to ${detail.to}, swapping with “${detail.other}”`
  if (action === 'restore') return `Rolled back to before ${new Date(String(detail.to)).toLocaleString()}`
  return 'Changed the setlist'
}

export function SharedSetlistHistory({ token, disabled, onRestored }: {
  token: string
  disabled: boolean
  onRestored: () => void | Promise<unknown>
}) {
  const [changes, setChanges] = useState<Change[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error: failure } = await sharedStorageClient(token).rpc('sm_shared_setlist_history', { share_token: token })
    if (failure) { setError(failure.message); return }
    setError('')
    setChanges(data as Change[])
  }, [token])
  useEffect(() => { void load() }, [load])

  const restore = async (change: Change) => {
    if (busy || !window.confirm('Roll the setlist back to how it was before this change? This also undoes all later changes. The rollback is recorded and can be undone too.')) return
    setBusy(true)
    const { error: failure } = await sharedStorageClient(token).rpc('sm_shared_setlist_restore', { share_token: token, history_id: change.id })
    setBusy(false)
    if (failure) { setError(failure.message); return }
    await onRestored()
  }

  return (
    <div className="shared-history">
      {error && <div className="error" role="alert">{error}</div>}
      {!changes && !error && <p role="status">Loading history…</p>}
      {changes && !changes.length && <p>No changes yet.</p>}
      {changes && changes.length > 0 && (
        <ul>
          {changes.map((change) => (
            <li key={change.id}>
              <time dateTime={change.created_at}>{new Date(change.created_at).toLocaleString()}</time>
              <span>{describe(change)}</span>
              <button type="button" className="link" disabled={disabled || busy}
                onClick={() => void restore(change)}>Roll back to before this</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
