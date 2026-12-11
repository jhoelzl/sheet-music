import { createClient } from '@supabase/supabase-js'
import { offlineAwareFetch } from './lib/offlineFetch'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL ?? 'http://localhost:54321',
  import.meta.env.VITE_SUPABASE_ANON_KEY ?? 'missing-key',
  { global: { fetch: offlineAwareFetch } },
)

export function sharedStorageClient(token: string) {
  return createClient(
    import.meta.env.VITE_SUPABASE_URL ?? 'http://localhost:54321',
    import.meta.env.VITE_SUPABASE_ANON_KEY ?? 'missing-key',
    {
      global: { headers: { 'x-sm-share-token': token } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    },
  )
}

export type Composer = {
  id: string
  name: string
  born_year: number | null
  died_year: number | null
  notes: string | null
}

export type Instrument = 'piano' | 'guitar'

export type LinkType = 'youtube' | 'spotify' | 'instagram' | 'other'

export type PieceLink = { type: LinkType; url: string; added_at?: string; title?: string | null; kind?: 'backing' | 'recording' | null }

/** One PDF of a piece, with its musical key and independent tags. */
export type PieceScore = {
  id: string
  piece_id: string
  pdf_path: string
  pdf_pages: number | null
  musical_key: string | null
  tags: string[]
  /** Legacy fields kept in sync by the database for older clients. */
  instrument: Instrument | null
  lead_sheet: boolean
  position: number
}

export type Piece = {
  id: string
  composer_id: string
  composer_ids?: string[]
  title: string
  catalogue_number?: string | null
  subtitle?: string | null
  tags?: string[]
  /** The piece's PDFs. A piece can have several, e.g. a piano and a guitar score. */
  scores?: PieceScore[]
  // Read-only values derived from `scores` when the library loads.
  instruments: Instrument[]
  musical_key?: string | null
  pdf_path: string | null
  pdf_pages?: number | null
  play_progress: number
  difficulty: number | null
  rating: number | null
  notes: string | null
  links?: PieceLink[]
  created_at?: string
  last_practiced?: string | null
}

/** Piece columns the client writes directly. Derived fields (scores, instruments, key, pages) are not here. */
export type PiecePatch = Partial<Pick<Piece,
  'composer_id' | 'title' | 'catalogue_number' | 'subtitle' | 'tags' | 'play_progress' | 'difficulty' | 'rating' | 'notes' | 'links' | 'last_practiced'>>

export type PracticeLog = { id: string; piece_id: string; practiced_on: string }

export type LessonGroup = { id: string; teacher_name: string; instrument: Instrument }
export type Lesson = { id: string; lesson_date: string; title: string; notes: string; group_id: string | null }
export type TeachingMaterial = { id: string; title: string; pdf_path: string; tags: string[]; last_opened_at?: string | null }
/** Associates a teaching material with a lesson group, so it is shared with that group. */
export type MaterialGroup = { material_id: string; group_id: string }
