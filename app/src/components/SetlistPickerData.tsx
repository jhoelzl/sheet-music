import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { supabase } from '../supabase'

type Setlist = { id: string; name: string; archived_at: string | null }
type Entry = { setlist_id: string; piece_id: string | null }
export type SetlistPickerState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; setlists: Setlist[]; entries: Entry[] }
type Data = { state: SetlistPickerState; retry: () => void; add: (pieceId: string, setlistId: string) => Promise<void> }

const SetlistPickerContext = createContext<Data | null>(null)
const PAGE_SIZE = 1000

function errorMessage(reason: unknown): string {
  return typeof reason === 'object' && reason !== null && 'message' in reason && typeof reason.message === 'string'
    ? reason.message : 'Could not load setlists.'
}

export function SetlistPickerData({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SetlistPickerState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const adding = useRef(new Set<string>())

  useEffect(() => {
    let active = true
    setState({ status: 'loading' })
    void (async () => {
      try {
        const lists: Setlist[] = []
        const entries: Entry[] = []
        for (let offset = 0; ; offset += PAGE_SIZE) {
          const result = await supabase.from('sm_setlists').select('id, name, archived_at')
            .order('position').order('created_at').order('id').range(offset, offset + PAGE_SIZE - 1)
          if (!active) return
          if (result.error) throw result.error
          const rows = result.data ?? []
          lists.push(...rows)
          if (rows.length < PAGE_SIZE) break
        }
        for (let offset = 0; ; offset += PAGE_SIZE) {
          const result = await supabase.from('sm_setlist_pieces').select('setlist_id, piece_id')
            .order('id').range(offset, offset + PAGE_SIZE - 1)
          if (!active) return
          if (result.error) throw result.error
          const rows = result.data ?? []
          entries.push(...rows)
          if (rows.length < PAGE_SIZE) break
        }
        if (active) setState({ status: 'ready', setlists: lists, entries })
      } catch (reason) {
        if (active) setState({ status: 'error', message: errorMessage(reason) })
      }
    })()
    return () => { active = false }
  }, [attempt])

  const add = async (pieceId: string, setlistId: string) => {
    const key = `${setlistId}:${pieceId}`
    if (adding.current.has(key)) throw new Error('This piece is already being added to that setlist.')
    adding.current.add(key)
    try {
      const { data, error: loadError } = await supabase.from('sm_setlist_pieces')
        .select('position').eq('setlist_id', setlistId).order('position', { ascending: false }).limit(1)
      if (loadError) throw loadError
      const position = (data?.[0]?.position ?? -1) + 1
      const { error } = await supabase.from('sm_setlist_pieces')
        .insert({ setlist_id: setlistId, piece_id: pieceId, position, placeholder: null })
      if (error) throw error
      setState((current) => current.status === 'ready'
        ? { ...current, entries: [...current.entries, { setlist_id: setlistId, piece_id: pieceId }] }
        : current)
    } finally {
      adding.current.delete(key)
    }
  }

  return <SetlistPickerContext.Provider value={{ state, retry: () => setAttempt((n) => n + 1), add }}>{children}</SetlistPickerContext.Provider>
}

export function useSetlistPickerData(): Data {
  const data = useContext(SetlistPickerContext)
  if (!data) throw new Error('SetlistPickerData provider is missing.')
  return data
}
