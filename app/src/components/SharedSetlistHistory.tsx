import { useCallback, useEffect, useState } from 'react'
import { sharedStorageClient, supabase } from '../supabase'

type Detail = { title?: string; other?: string; position?: number; from?: string | number | null; to?: string | number | null }
type Change = { id: number; created_at: string; action: string; detail: Detail }

type Part = { text: string; changed: boolean }

// Word-level diff (LCS) returning the old and new text split into changed/unchanged parts.
function wordDiff(from: string, to: string): { before: Part[]; after: Part[] } {
  const a = from.match(/\s+|\S+/g) ?? []
  const b = to.match(/\s+|\S+/g) ?? []
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const before: Part[] = []
  const after: Part[] = []
  const push = (list: Part[], text: string, changed: boolean) => {
    const last = list[list.length - 1]
    if (last && last.changed === changed) last.text += text
    else list.push({ text, changed })
  }
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { push(before, a[i], false); push(after, b[j], false); i++; j++ }
    else if (j < b.length && (i === a.length || lcs[i][j + 1] >= lcs[i + 1][j])) push(after, b[j++], true)
    else push(before, a[i++], true)
  }
  return { before, after }
}

function DiffLine({ sign, parts }: { sign: '-' | '+'; parts: Part[] }) {
  return (
    <div className={`diff-line ${sign === '-' ? 'diff-del' : 'diff-add'}`}>
      <span className="diff-sign" aria-hidden="true">{sign}</span>
      <span className="diff-text">
        {parts.length ? parts.map((part, index) => part.changed
          ? (sign === '-' ? <del key={index}>{part.text}</del> : <ins key={index}>{part.text}</ins>)
          : <span key={index}>{part.text}</span>) : <em>(empty)</em>}
      </span>
    </div>
  )
}

function Summary({ text, title }: { text: string; title?: string }) {
  return <p className="history-title"><strong>{text}</strong>{title ? <> · {title}</> : null}</p>
}

function Description({ action, detail }: Change) {
  if (action === 'comment') {
    const { before, after } = wordDiff(String(detail.from ?? ''), String(detail.to ?? ''))
    return (
      <>
        <Summary text="Comment edited" title={detail.title} />
        <div className="diff" role="group" aria-label="Changes">
          <DiffLine sign="-" parts={before} />
          <DiffLine sign="+" parts={after} />
        </div>
      </>
    )
  }
  if (action === 'rename' || action === 'setlist_rename' || action === 'schedule' || action === 'score' || action === 'reorder') {
    const { before, after } = wordDiff(String(detail.from ?? ''), String(detail.to ?? ''))
    return (
      <>
        <Summary text={action === 'rename' ? 'Placeholder renamed' : action === 'setlist_rename' ? 'Setlist renamed'
          : action === 'schedule' ? 'Schedule changed' : action === 'score' ? 'Score changed' : 'Order changed'} title={detail.title} />
        <div className="diff" role="group" aria-label="Changes">
          <DiffLine sign="-" parts={before} />
          <DiffLine sign="+" parts={after} />
        </div>
      </>
    )
  }
  if (action === 'placeholder') return <Summary text="Placeholder added" title={detail.title} />
  if (action === 'add') return <Summary text="Tune added" title={detail.title} />
  if (action === 'bulk_add') return <Summary text="Entries added" />
  if (action === 'bulk_remove') return <Summary text="Entries removed" />
  if (action === 'archive') return <Summary text="Setlist archived" />
  if (action === 'unarchive') return <Summary text="Setlist restored from archive" />
  if (action === 'remove') {
    return (
      <>
        <Summary text="Entry removed" />
        <div className="diff" role="group" aria-label="Changes">
          <DiffLine sign="-" parts={[{ text: `${detail.position}. ${detail.title}`, changed: false }]} />
        </div>
      </>
    )
  }
  if (action === 'move') {
    return (
      <>
        <Summary text="Order changed" />
        <div className="diff" role="group" aria-label="Changes">
          <DiffLine sign="-" parts={[{ text: `${detail.from}. ${detail.title}`, changed: false }]} />
          <DiffLine sign="+" parts={[{ text: `${detail.to}. ${detail.title}`, changed: false }]} />
        </div>
      </>
    )
  }
  if (action === 'swap') {
    return (
      <>
        <Summary text="Order changed" />
        <div className="diff" role="group" aria-label="Changes">
          <DiffLine sign="-" parts={[{ text: `${detail.from}. ${detail.title}`, changed: false }]} />
          <DiffLine sign="+" parts={[{ text: `${detail.to}. ${detail.title}  (swapped with ${detail.other})`, changed: false }]} />
        </div>
      </>
    )
  }
  if (action === 'restore') return <Summary text="Rolled back" title={`to before ${new Date(String(detail.to)).toLocaleString()}`} />
  return <Summary text="Setlist changed" />
}

type HistoryProps = ({ token: string; setlistId?: never } | { setlistId: string; token?: never }) & {
  disabled: boolean
  onRestored: () => void | Promise<unknown>
}

export function SharedSetlistHistory({ token, setlistId, disabled, onRestored }: HistoryProps) {
  const [changes, setChanges] = useState<Change[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error: failure } = token
      ? await sharedStorageClient(token).rpc('sm_shared_setlist_history', { share_token: token })
      : await supabase.rpc('sm_setlist_history_for_owner', { list_id: setlistId })
    if (failure) { setError(failure.message); return }
    setError('')
    setChanges(data as Change[])
  }, [token, setlistId])
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void load()
    }, 15000)
    return () => window.clearInterval(timer)
  }, [load])

  const restore = async (change: Change) => {
    if (busy || !window.confirm('Roll the setlist back to how it was before this change? This also undoes all later changes and may restore the setlist name, schedule and archive state. The rollback is recorded and can be undone too.')) return
    setBusy(true)
    const { error: failure } = token
      ? await sharedStorageClient(token).rpc('sm_shared_setlist_restore', { share_token: token, history_id: change.id })
      : await supabase.rpc('sm_setlist_restore_for_owner', { list_id: setlistId, history_id: change.id })
    setBusy(false)
    if (failure) { setError(failure.message); return }
    await onRestored()
    await load()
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
              <Description {...change} />
              <button type="button" className="link" disabled={disabled || busy}
                onClick={() => void restore(change)}>Roll back to before this</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
