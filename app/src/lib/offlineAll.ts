import { PDF_STORAGE_BUCKET } from '../config'
import { supabase } from '../supabase'
import { saveSetlistOffline } from './offlineFiles'
import type { OfflinePin } from './offlineFiles'
import { isOffline } from './connectivity'
import { OFFLINE_REFRESH_HEADER } from './offlineFetch'

export const ALL_OFFLINE_PIN = '__all__'
const PAGE_SIZE = 1000

type Fetched<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }> & {
  setHeader: (name: string, value: string) => unknown
  abortSignal: (signal: AbortSignal) => unknown
}

async function mustFetch<T>(query: Fetched<T>): Promise<T[]> {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data ?? []
}

/**
 * Re-runs the queries the app's pages make, so each response lands in the offline cache.
 * The query shapes must match the pages exactly because responses are cached per URL.
 */
async function refreshDataCache(userId: string, signal?: AbortSignal): Promise<string[]> {
  const db = supabase
  const check = () => {
    if (signal?.aborted) throw new DOMException('Offline update cancelled.', 'AbortError')
    if (!navigator.onLine) throw new Error('Offline update paused: no network connection.')
  }
  const must = async <T>(query: Fetched<T>): Promise<T[]> => {
    check()
    query.setHeader(OFFLINE_REFRESH_HEADER, '1')
    if (signal) query.abortSignal(signal)
    const result = await mustFetch(query)
    check()
    return result
  }
  check()
  await must(db.from('sm_composers').select('*').order('name'))
  await must(db.from('sm_pieces').select('*').order('title'))
  await must(db.from('sm_pieces').select('*'))
  await must(db.from('sm_piece_composers').select('piece_id, composer_id, position').order('position'))
  const scores = await must<{ pdf_path: string }>(db.from('sm_piece_scores')
    .select('id, piece_id, pdf_path, pdf_pages, musical_key, instrument, lead_sheet, tags, position').order('position'))
  await must(db.from('sm_practice_log').select('id, piece_id, practiced_on').order('practiced_on', { ascending: false }).limit(5000))
  await must(db.from('sm_user_settings')
    .select('theme, library_view, library_sort, library_filter, library_instrument, video_order')
    .eq('user_id', userId).maybeSingle() as unknown as Fetched<unknown>)

  const setlists = await must<{ id: string }>(db.from('sm_setlists')
    .select('id, name, position, archived_at, event_date, event_time').order('position').order('created_at'))
  for (const setlist of setlists) {
    check()
    await must(db.from('sm_setlist_pieces').select('id, piece_id, position, placeholder, comment, score_id')
      .eq('setlist_id', setlist.id).order('position').order('id'))
  }
  for (let offset = 0; ; offset += PAGE_SIZE) {
    check()
    const rows = await must(db.from('sm_setlists').select('id, name')
      .is('archived_at', null).order('position').order('created_at').order('id').range(offset, offset + PAGE_SIZE - 1))
    if (rows.length < PAGE_SIZE) break
  }
  for (let offset = 0; ; offset += PAGE_SIZE) {
    check()
    const rows = await must(db.from('sm_setlist_pieces').select('setlist_id, piece_id').order('id').range(offset, offset + PAGE_SIZE - 1))
    if (rows.length < PAGE_SIZE) break
  }

  await must(db.from('sm_lessons').select('id, lesson_date, title, notes, group_id').order('lesson_date', { ascending: false }))
  await must(db.from('sm_lessons').select('id, lesson_date, title').order('lesson_date', { ascending: false }))
  await must(db.from('sm_lesson_pieces').select('lesson_id, piece_id'))
  await must(db.from('sm_lesson_materials').select('lesson_id, material_id'))
  await must(db.from('sm_lesson_groups').select('id, teacher_name, instrument').order('teacher_name'))
  await must(db.from('sm_material_groups').select('material_id, group_id'))
  await must(db.from('sm_teaching_materials').select('id, title, pdf_path, tags').order('title'))
  const materials = await must<{ pdf_path: string }>(db.from('sm_teaching_materials')
    .select('id, title, pdf_path, tags, last_opened_at').order('title'))

  check()
  if (isOffline()) throw new Error('Offline update paused: no network connection.')
  return [...scores, ...materials].map((item) => item.pdf_path).filter(Boolean)
}

/** Caches all library data and downloads every score and teaching material for offline use. */
export async function saveEverythingOffline(
  userId: string,
  onProgress: (done: number, total: number) => void,
  options?: { signal?: AbortSignal; onDownloadProgress?: (done: number, total: number) => void },
): Promise<{ pin: OfflinePin; failed: number; total: number }> {
  const paths = [...new Set(await refreshDataCache(userId, options?.signal))]
  const pin = await saveSetlistOffline(ALL_OFFLINE_PIN, paths, async (path) => {
    if (isOffline()) throw new Error('Offline update paused: no network connection.')
    const { data, error } = await supabase.storage.from(PDF_STORAGE_BUCKET).download(path, {}, { signal: options?.signal })
    return error ? null : data
  }, onProgress, options)
  return { pin, failed: paths.length - pin.paths.length, total: paths.length }
}
