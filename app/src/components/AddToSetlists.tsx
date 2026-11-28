import { useRef, useState } from 'react'
import type { Piece } from '../supabase'
import { SearchPicker } from './SearchPicker'
import { useSetlistPickerData } from './SetlistPickerData'

function errorMessage(reason: unknown, fallback: string): string {
  return typeof reason === 'object' && reason !== null && 'message' in reason && typeof reason.message === 'string'
    ? reason.message : fallback
}

export function AddToSetlists({ piece }: { piece: Piece }) {
  const [open, setOpen] = useState(false)
  const { state, retry, add: addToSetlist } = useSetlistPickerData()
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const busyRef = useRef(false)

  const setlists = state.status === 'ready' ? state.setlists : []
  const existing = state.status === 'ready'
    ? state.entries.filter((entry) => entry.piece_id === piece.id && setlists.some((list) => list.id === entry.setlist_id)).map((entry) => entry.setlist_id)
    : []

  const add = async (ids: string[]) => {
    const id = ids.find((item) => !existing.includes(item))
    if (!id || busyRef.current) return
    busyRef.current = true
    setError('')
    setMessage('')
    try {
      await addToSetlist(piece.id, id)
      setMessage(`Added to ${setlists.find((list) => list.id === id)?.name ?? 'setlist'}.`)
    } catch (reason) {
      const name = setlists.find((list) => list.id === id)?.name ?? 'setlist'
      setError(`Could not add to ${name}: ${errorMessage(reason, 'Unknown error')}`)
    } finally {
      busyRef.current = false
    }
  }

  return (
    <div className="piece-setlists">
      <button type="button" className="btn setlist-add-trigger" aria-expanded={open} aria-label={`Add ${piece.title} to setlists`}
        onClick={() => { if (!busyRef.current) setOpen((current) => !current) }}>+ Setlist</button>
      {open && <div className="piece-setlists-picker">
        {state.status === 'loading' ? <span>Loading setlists…</span> : state.status === 'error'
          ? <span role="alert">{state.message} <button type="button" className="link" onClick={retry}>Retry</button></span>
          : setlists.length === 0
          ? <span>No active setlists. Create one on the Setlists page first.</span>
          : <>
            <SearchPicker items={setlists} selectedIds={existing} label={`Setlists for ${piece.title}`}
              singular="setlist" plural="setlists" allowRemove={false} onChange={add} />
            {existing.length > 0 && <span>Manage existing entries on the Setlists page.</span>}
          </>}
        {error && <span role="alert" className="setlist-picker-error">{error}</span>}
        {message && <span role="status">{message}</span>}
      </div>}
    </div>
  )
}
