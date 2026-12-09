import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Library } from '../hooks/useLibrary'
import { useUrlOptional, useUrlString } from '../hooks/useUrlState'
import { confirmDelete } from '../lib/confirmDelete'
import { saveUploadRecord, UploadCleanupError, uploadDocument, uploadStep } from '../lib/documentUpload'
import type { UploadStage } from '../lib/documentUpload'
import { supabase } from '../supabase'
import type { Lesson, LessonGroup, MaterialGroup, TeachingMaterial } from '../supabase'
import { TagInput } from './TagInput'
import { DeleteButton } from './DeleteButton'
import { DocumentInput } from './DocumentInput'
import { UploadStatus } from './UploadStatus'
import { EditIcon } from './icons'
import { useOfflinePins } from '../lib/offlineFiles'
import { OfflineBadge } from './OfflineBadge'

type LessonMaterial = { lesson_id: string; material_id: string }
type MaterialsLibrary = Pick<Library, 'openMaterialPdf' | 'cleanupFiles'>
type MaterialSort = 'title' | 'recent'

const MATERIAL_SORTS: { value: MaterialSort; label: string }[] = [
  { value: 'title', label: 'Title' },
  { value: 'recent', label: 'Recently opened' },
]

export function MaterialsPage({ lib }: { lib: MaterialsLibrary }) {
  const { stored: offlineFiles } = useOfflinePins()
  const [materials, setMaterials] = useState<TeachingMaterial[]>([])
  const [groups, setGroups] = useState<LessonGroup[]>([])
  const [lessons, setLessons] = useState<Lesson[]>([])
  const [lessonMaterials, setLessonMaterials] = useState<LessonMaterial[]>([])
  const [materialGroups, setMaterialGroups] = useState<MaterialGroup[]>([])
  const [groupFilter, setGroupFilter] = useUrlString('materialGroup', 'all')
  const [materialTagFilter, setMaterialTagFilter] = useUrlOptional('materialTag')
  const [search, setSearch] = useUrlString('materialSearch', '')
  const [sort, setSort] = useState<MaterialSort>('title')
  const [materialDraft, setMaterialDraft] = useState<{ id: string; title: string } | null>(null)
  const [materialError, setMaterialError] = useState('')
  const [showMaterialForm, setShowMaterialForm] = useState(false)
  const [materialTitle, setMaterialTitle] = useState('')
  const [newMaterialTags, setNewMaterialTags] = useState<string[]>([])
  const [file, setFile] = useState<File | null>(null)
  const [fileKey, setFileKey] = useState(0)
  const [processingPhotos, setProcessingPhotos] = useState(false)
  const [uploadingMaterial, setUploadingMaterial] = useState(false)
  const [materialUploadStage, setMaterialUploadStage] = useState<UploadStage | null>(null)
  const [materialAttemptId, setMaterialAttemptId] = useState<string | null>(null)
  const [uploadError, setUploadError] = useState('')
  const [uploadedMaterialId, setUploadedMaterialId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const uncertainMaterialUploads = useRef(new Set<string>())

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const [m, g, l, lm, mg] = await Promise.all([
          supabase.from('sm_teaching_materials').select('id, title, pdf_path, tags, last_opened_at').order('title'),
          supabase.from('sm_lesson_groups').select('id, teacher_name, instrument').order('teacher_name'),
          supabase.from('sm_lessons').select('id, lesson_date, title').order('lesson_date', { ascending: false }),
          supabase.from('sm_lesson_materials').select('lesson_id, material_id'),
          supabase.from('sm_material_groups').select('material_id, group_id'),
        ])
        const failure = [m, g, l, lm, mg].find((result) => result.error)
        if (failure?.error) throw failure.error
        if (!active) return
        const loadedGroups = (g.data ?? []) as LessonGroup[]
        setMaterials((m.data ?? []) as TeachingMaterial[])
        setGroups(loadedGroups)
        setLessons((l.data ?? []) as Lesson[])
        setLessonMaterials((lm.data ?? []) as LessonMaterial[])
        setMaterialGroups((mg.data ?? []) as MaterialGroup[])
        const requestedGroup = new URLSearchParams(window.location.search).get('materialGroup') ?? 'all'
        const validGroup = requestedGroup === 'all' || requestedGroup === 'unassigned' || loadedGroups.some((group) => group.id === requestedGroup)
        if (!validGroup) setGroupFilter('all')
      } catch (reason) {
        if (active) {
          setLoadFailed(true)
          setError(reason instanceof Error ? reason.message : String((reason as { message?: string })?.message ?? 'Could not load materials.'))
        }
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [setGroupFilter])

  const perform = async (action: () => Promise<void>, onError?: (message: string) => void) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try { await action() }
    catch (reason) {
      const message = reason instanceof Error ? reason.message : String((reason as { message?: string })?.message ?? 'Operation failed.')
      if (onError) onError(message)
      else setError(message)
    }
    finally { busyRef.current = false; setBusy(false) }
  }

  const openMaterial = (material: TeachingMaterial, selection: TeachingMaterial[]) => {
    setMaterials((current) => current.map((item) => item.id === material.id ? { ...item, last_opened_at: new Date().toISOString() } : item))
    return lib.openMaterialPdf(material, selection)
  }

  const toggleMaterialGroup = (material: TeachingMaterial, groupId: string, add: boolean) => {
    void perform(async () => {
      const link = { material_id: material.id, group_id: groupId }
      const result = add
        ? await supabase.from('sm_material_groups').insert(link)
        : await supabase.from('sm_material_groups').delete().eq('material_id', material.id).eq('group_id', groupId)
      if (result.error) throw result.error
      setMaterialGroups((current) => add ? [...current, link] : current.filter((item) => !(item.material_id === material.id && item.group_id === groupId)))
    })
  }

  const uploadMaterial = (event: FormEvent) => {
    event.preventDefault()
    if (processingPhotos || !file || !materialTitle.trim()) return
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setUploadedMaterialId(null)
      setUploadError('Choose a PDF file.')
      return
    }
    void perform(async () => {
      const id = materialAttemptId ?? crypto.randomUUID()
      setMaterialAttemptId(id)
      setUploadingMaterial(true)
      setUploadError('')
      setUploadedMaterialId(null)
      try {
        const path = await uploadDocument(file, id, 'materials', setMaterialUploadStage)
        setMaterialUploadStage({ phase: 'save', message: 'Saving teaching material…' })
        let material = await saveUploadRecord(supabase.from('sm_teaching_materials')
          .upsert({ id, title: materialTitle.trim(), pdf_path: path, tags: newMaterialTags }, { onConflict: 'id', ignoreDuplicates: true })
          .select('id, title, pdf_path, tags, last_opened_at').maybeSingle(), path, id, uncertainMaterialUploads.current, 'Saving the teaching material') as TeachingMaterial | null
        if (!material) {
          const existing = await uploadStep(supabase.from('sm_teaching_materials')
            .select('id, title, pdf_path, tags, last_opened_at').eq('id', id).single(), 'Checking the saved material')
          if (existing.error) throw existing.error
          material = existing.data as TeachingMaterial | null
        }
        if (!material) throw new Error('Could not confirm the saved material. Please retry.')
        uncertainMaterialUploads.current.delete(id)
        setMaterials((current) => [...current.filter((item) => item.id !== material.id), material].sort((a, b) => a.title.localeCompare(b.title)))
        setMaterialTitle('')
        setNewMaterialTags([])
        setFile(null)
        setFileKey((current) => current + 1)
        setUploadedMaterialId(material.id)
        setMaterialAttemptId(null)
        setShowMaterialForm(false)
      } catch (reason) {
        if (reason instanceof UploadCleanupError) setMaterialAttemptId(crypto.randomUUID())
        throw reason
      } finally {
        setUploadingMaterial(false)
      }
    }, setUploadError)
  }

  const cancelMaterialUpload = () => {
    if ((materialTitle.trim() || newMaterialTags.length || file) && !window.confirm('Discard this new teaching material?')) return
    setMaterialTitle(''); setNewMaterialTags([]); setFile(null); setFileKey((current) => current + 1)
    setUploadError(''); setShowMaterialForm(false)
  }

  const saveMaterialTags = (material: TeachingMaterial, tags: string[]) => {
    void perform(async () => {
      const { error: failure } = await supabase.from('sm_teaching_materials').update({ tags }).eq('id', material.id)
      if (failure) throw failure
      setMaterials((current) => current.map((item) => item.id === material.id ? { ...item, tags } : item))
    })
  }

  const saveMaterialTitle = (event: FormEvent) => {
    event.preventDefault()
    if (!materialDraft) return
    const savedMaterial = materials.find((material) => material.id === materialDraft.id)
    if (!savedMaterial) return
    const title = materialDraft.title.trim()
    if (!title) { setMaterialError('Enter a material title.'); return }
    if (title === savedMaterial.title) { setMaterialDraft(null); setMaterialError(''); return }
    setMaterialError('')
    void perform(async () => {
      const { data, error: failure } = await supabase.from('sm_teaching_materials')
        .update({ title }).eq('id', materialDraft.id).select('id').single()
      if (failure) throw failure
      if (!data) throw new Error('Could not rename material.')
      setMaterials((current) => current.map((item) => item.id === materialDraft.id ? { ...item, title } : item)
        .sort((a, b) => a.title.localeCompare(b.title)))
      setMaterialDraft(null)
    }, setMaterialError)
  }

  const deleteMaterial = (material: TeachingMaterial) => {
    if (!confirmDelete(`teaching material "${material.title}"`, 'Its PDF and links to all lessons and groups will also be deleted.')) return
    void perform(async () => {
      const { error: failure } = await supabase.from('sm_teaching_materials').delete().eq('id', material.id)
      if (failure) throw failure
      setMaterials((current) => current.filter((item) => item.id !== material.id))
      setLessonMaterials((current) => current.filter((item) => item.material_id !== material.id))
      setMaterialGroups((current) => current.filter((item) => item.material_id !== material.id))
      await lib.cleanupFiles([material.pdf_path])
    })
  }

  const materialTags = [...new Set(materials.flatMap((material) => material.tags))].sort((a, b) => a.localeCompare(b))
  const filterTags = materialTagFilter && !materialTags.includes(materialTagFilter) ? [...materialTags, materialTagFilter] : materialTags
  const groupIdsOf = (materialId: string) => new Set(materialGroups.filter((link) => link.material_id === materialId).map((link) => link.group_id))
  const searchTerm = search.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const matchesSearch = (material: TeachingMaterial) => !searchTerm ||
    material.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(searchTerm) ||
    material.tags.some((tag) => tag.toLowerCase().includes(searchTerm))
  const matchesGroup = (material: TeachingMaterial) => {
    if (groupFilter === 'all') return true
    const ids = groupIdsOf(material.id)
    if (groupFilter === 'unassigned') return ids.size === 0
    return ids.size === 0 || ids.has(groupFilter)
  }
  const matchesTag = (material: TeachingMaterial) => !materialTagFilter || material.tags.includes(materialTagFilter)
  const visibleMaterials = materials
    .filter((material) => matchesGroup(material) && matchesTag(material) && matchesSearch(material))
    .sort((a, b) => {
      if (sort === 'recent') {
        const opened = (b.last_opened_at ?? '').localeCompare(a.last_opened_at ?? '')
        if (opened !== 0) return opened
      }
      return a.title.localeCompare(b.title)
    })
  const uploadedMaterial = materials.find((material) => material.id === uploadedMaterialId)
  const groupLabel = (group: LessonGroup) => `${group.teacher_name} · ${group.instrument}`
  return (
    <div className="materials-page">
      <div className="library-intro">
        <div><h2>Materials</h2><p>Upload PDFs once and reuse them across lessons and groups.</p></div>
        {!showMaterialForm && <button type="button" className="btn primary" disabled={busy} onClick={() => { setUploadedMaterialId(null); setShowMaterialForm(true) }}>+ Add material</button>}
      </div>
      {error && <p className="lessons-error" role="alert">{error}</p>}
      {loading ? <p role="status">Loading materials…</p> : loadFailed ? <p>Reload the app to try again.</p> : (
        <>
          {uploadedMaterial && <UploadStatus state="success" title="Upload complete" detail={`Uploaded “${uploadedMaterial.title}”.${!matchesGroup(uploadedMaterial) || !matchesTag(uploadedMaterial) || !matchesSearch(uploadedMaterial) ? ' Hidden by the current filters.' : ''}`}>
            <button type="button" className="link" onClick={() => openMaterial(uploadedMaterial, materials)}>Open material</button>
          </UploadStatus>}
          {showMaterialForm ? <form className="document-add material-add" onSubmit={uploadMaterial} aria-labelledby="material-add-heading">
            <div className="document-add-heading">
              <span className="document-add-icon" aria-hidden="true">+</span>
              <div>
                <span className="document-add-kicker">New teaching material</span>
                <h4 id="material-add-heading">Add teaching material</h4>
                <p>Your saved materials will stay unchanged.</p>
              </div>
            </div>
            {uploadingMaterial && <UploadStatus key={materialUploadStage?.message} state="pending" stage={materialUploadStage} title="Uploading teaching material" />}
            {uploadError && <UploadStatus state="error" stage={materialAttemptId ? materialUploadStage : null} title="Upload failed" detail={`${uploadError}${materialAttemptId ? `${/[.!?]$/.test(uploadError) ? '' : '.'} Your document is still selected; retry without scanning again.` : ''}`}>
              {materialAttemptId && <>
                <button type="submit" className="btn primary" disabled={busy}>Retry upload</button>
                <button type="button" className="link" disabled={busy} onClick={() => {
                  if (!window.confirm('The previous request may still complete. Check the material list before starting over. Discard this upload?')) return
                  setMaterialAttemptId(null); setUploadError('')
                }}>Start over</button>
              </>}
            </UploadStatus>}
            {file && (uploadingMaterial || materialAttemptId !== null) && <div className="document-add-file">
              <span>{uploadingMaterial ? 'Uploading document' : 'Selected document'}</span><strong>“{file.name}”</strong>
            </div>}
            {materialAttemptId !== null && <div className="material-add-title"><span>Material title</span><strong>{materialTitle}</strong></div>}
            <div className="document-add-section" hidden={materialAttemptId !== null}>
              <span className="document-add-step">1 <span>Choose a document</span></span>
              <DocumentInput key={fileKey} label="PDF file" file={file} disabled={busy || materialAttemptId !== null}
                onChange={(next) => { setFile(next); setUploadError('') }} onProcessingChange={setProcessingPhotos} />
            </div>
            <div className="document-add-section" hidden={materialAttemptId !== null}>
              <span className="document-add-step">2 <span>Material details</span></span>
              <label>Material title<input required value={materialTitle} disabled={busy || materialAttemptId !== null} onChange={(event) => setMaterialTitle(event.target.value)} /></label>
              <div className="score-field"><span>Tags</span>
                <TagInput tags={newMaterialTags} suggestions={materialTags} label="Tags for new material" disabled={busy || materialAttemptId !== null} onChange={setNewMaterialTags} />
              </div>
            </div>
            {(!uploadError || !materialAttemptId) && <div className="document-add-actions">
              <button type="submit" className="btn primary" disabled={busy || processingPhotos || !file || !materialTitle.trim()}>{uploadingMaterial ? 'Uploading…' : 'Upload PDF'}</button>
              <button type="button" className="link" disabled={busy || processingPhotos} onClick={cancelMaterialUpload}>Cancel</button>
            </div>}
          </form> : null}
          <section className="teaching-materials" aria-label="Teaching materials">
            <div className="teaching-materials-content">
              <div className="teaching-materials-intro">
                <p className="muted">Upload PDFs once and reuse them across lessons.</p>
                <button type="button" className="btn" disabled={!visibleMaterials.length || busy}
                  onClick={() => openMaterial(visibleMaterials[0], visibleMaterials)}>Browse materials</button>
              </div>
              <div className="materials-toolbar">
                <label>Show materials for<select value={groupFilter} disabled={busy} onChange={(event) => setGroupFilter(event.target.value)}>
                  <option value="all">All groups</option><option value="unassigned">Unassigned materials</option>
                  {groups.map((group) => <option key={group.id} value={group.id}>{groupLabel(group)}</option>)}
                </select></label>
                <label>Sort by<select value={sort} disabled={busy} onChange={(event) => setSort(event.target.value as MaterialSort)}>
                  {MATERIAL_SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select></label>
                <label className="grow">Search materials<input type="search" aria-label="Search materials" placeholder="Search titles and tags" value={search} disabled={busy} onChange={(event) => setSearch(event.target.value)} /></label>
              </div>
              <div className="piece-scores-heading materials-saved-heading">
                <span className="piece-scores-label">Saved materials</span>
                <span className="piece-scores-count">{visibleMaterials.length}</span>
              </div>
              {filterTags.length > 0 && <div className="filter-bar" role="group" aria-label="Filter teaching materials by tag">
                <button type="button" className={`filter-pill${materialTagFilter === null ? ' active' : ''}`} aria-pressed={materialTagFilter === null} disabled={Boolean(materialDraft)} onClick={() => setMaterialTagFilter(null)}>All tags</button>
                {filterTags.map((tag) => <button key={tag} type="button" className={`filter-pill${materialTagFilter === tag ? ' active' : ''}`}
                  aria-pressed={materialTagFilter === tag} disabled={Boolean(materialDraft)} onClick={() => setMaterialTagFilter(materialTagFilter === tag ? null : tag)}>#{tag}</button>)}
              </div>}
              {!materials.length && <p className="muted">No teaching materials yet.</p>}
              {materials.length > 0 && visibleMaterials.length === 0 && <p className="muted">No materials match these filters.</p>}
              {visibleMaterials.map((material) => {
                const linkedIds = new Set(lessonMaterials.filter((link) => link.material_id === material.id).map((link) => link.lesson_id))
                const linkedLessons = lessons.filter((lesson) => linkedIds.has(lesson.id))
                  .sort((a, b) => b.lesson_date.localeCompare(a.lesson_date) || a.title.localeCompare(b.title))
                const groupIds = groupIdsOf(material.id)
                return <div className="material-row" key={material.id}>
                  <div className="material-content">
                    <div className="material-info">
                      {materialDraft?.id === material.id ? (
                        <form className="material-rename" onSubmit={saveMaterialTitle} onKeyDown={(event) => {
                          if (event.key === 'Escape' && !busy) { setMaterialDraft(null); setMaterialError('') }
                        }}>
                          <input aria-label={`New name for ${material.title}`} autoFocus required value={materialDraft.title} disabled={busy}
                            onChange={(event) => { setMaterialDraft({ ...materialDraft, title: event.target.value }); setMaterialError('') }} />
                          <button type="submit" className="btn" disabled={busy}>Save</button>
                          <button type="button" className="link" disabled={busy} onClick={() => { setMaterialDraft(null); setMaterialError('') }}>Cancel</button>
                          {materialError && <p className="material-rename-error" role="alert">{materialError}</p>}
                        </form>
                      ) : <button type="button" className="link" onClick={() => openMaterial(material, visibleMaterials)}>{material.title}</button>}
                      {offlineFiles.has(material.pdf_path) && <OfflineBadge />}
                      <TagInput tags={material.tags} suggestions={materialTags} label={`Tags for ${material.title}`} disabled={busy || Boolean(materialDraft)} onChange={(tags) => saveMaterialTags(material, tags)} />
                    </div>
                    {offlineFiles.has(material.pdf_path) && <details className="offline-storage-details"><summary>Offline storage details</summary><span>IndexedDB key: {material.pdf_path}</span></details>}
                    {groups.length > 0 && <div className="material-groups" role="group" aria-label={`Groups for ${material.title}`}>
                      <span className="material-groups-label">Shared with:</span>
                      {groups.map((group) => {
                        const on = groupIds.has(group.id)
                        return <button key={group.id} type="button" className={`filter-pill${on ? ' active' : ''}`} aria-pressed={on}
                          disabled={busy || Boolean(materialDraft)} onClick={() => toggleMaterialGroup(material, group.id, !on)}>{groupLabel(group)}</button>
                      })}
                    </div>}
                    {linkedLessons.length > 0 && <div className="material-lessons" aria-label={`Lessons using ${material.title}`}>
                      <span>Used in:</span>
                      <ul>{linkedLessons.map((lesson) => <li key={lesson.id}>{lesson.title} · {lesson.lesson_date}</li>)}</ul>
                    </div>}
                  </div>
                  <div className="material-actions">
                    <button type="button" className="icon-btn edit" aria-label={`Rename teaching material ${material.title}`} title="Rename"
                      disabled={busy || Boolean(materialDraft)} onClick={() => { setMaterialDraft({ id: material.id, title: material.title }); setMaterialError('') }}>{EditIcon}</button>
                    <DeleteButton label={`Delete teaching material ${material.title}`} disabled={busy || Boolean(materialDraft)} onClick={() => deleteMaterial(material)} />
                  </div>
                </div>
              })}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
