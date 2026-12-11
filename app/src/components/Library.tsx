import { useState } from 'react'
import type { Library as LibraryState } from '../hooks/useLibrary'
import { todayISO } from '../lib/dates'
import { useUrlOptional } from '../hooks/useUrlState'
import { AddForms } from './AddForms'
import { BoardView } from './BoardView'
import { CompactPiece } from './CompactPiece'
import { GridView } from './GridView'
import { GroupedView } from './GroupedView'
import { PracticeCalendar } from './PracticeCalendar'
import { TableView } from './TableView'
import { Toolbar } from './Toolbar'
import { UploadStatus } from './UploadStatus'
import { SetlistPickerData, useSetlistPickerData } from './SetlistPickerData'

export function Library({ lib, isIOS = false }: { lib: LibraryState; isIOS?: boolean }) {
  return <SetlistPickerData><LibraryContent lib={lib} isIOS={isIOS} /></SetlistPickerData>
}

function LibraryContent({ lib: original, isIOS }: { lib: LibraryState; isIOS: boolean }) {
  const [showPractice, setShowPractice] = useState(false)
  const [setlistId, setSetlistId] = useUrlOptional('librarySetlist')
  const { state: setlists, retry } = useSetlistPickerData()
  const validSetlist = setlists.status === 'ready' && setlists.setlists.some((item) => item.id === setlistId)
  const ids = new Set(setlists.status === 'ready' && validSetlist
    ? setlists.entries.filter((entry) => entry.setlist_id === setlistId).map((entry) => entry.piece_id)
    : [])
  const selectPieces = (pieces: LibraryState['visible']) => setlistId ? pieces.filter((piece) => ids.has(piece.id)) : pieces
  const visible = selectPieces(original.visible)
  const flat = selectPieces(original.flat)
  const tableRows = selectPieces(original.tableRows)
  const filtering = original.filtering || Boolean(setlistId)
  const lib: LibraryState = {
    ...original, visible, flat, tableRows, filtering,
    noMatches: original.composers.length > 0 && visible.length === 0 && (!setlistId || validSetlist),
    clearFilters: () => { original.clearFilters(); setSetlistId(null) },
    startScoreBrowse: () => original.startScoreBrowse(original.view === 'table' ? tableRows : flat),
  }
  const { composers, pieces, logs, panel, setPanel, view, noMatches } = lib
  const instrumentCount = new Set(pieces.flatMap(p => p.instruments ?? [])).size
  const todayCount = new Set(logs.filter(log => log.practiced_on === todayISO()).map(log => log.piece_id)).size
  return (
    <>
      <div className="library-intro">
        <div>
          <h2>Library</h2>
          <p>{composers.length} {composers.length === 1 ? 'composer' : 'composers'} · {pieces.length} {pieces.length === 1 ? 'piece' : 'pieces'} · {instrumentCount} {instrumentCount === 1 ? 'instrument' : 'instruments'}</p>
        </div>
        <div className="intro-actions">
          {!isIOS && <button className={`btn${panel === 'composer' ? ' active' : ''}`} disabled={lib.pieceSaving} onClick={() => setPanel(panel === 'composer' ? null : 'composer')}>+ Composer</button>}
          <button className="btn primary" onClick={() => {
            if (!lib.pieceScoreAttempt && !lib.pieceSaveUncertain) lib.setPieceUploadStatus(null)
            setPanel(panel === 'piece' ? null : 'piece')
          }} disabled={!composers.length || lib.pieceSaving} title={composers.length ? '' : 'Add a composer first'}>+ Piece</button>
        </div>
      </div>

      {lib.pieceUploadStatus && <UploadStatus key={`${lib.pieceUploadStatus.state}-${lib.pieceUploadStatus.stage.message}`} {...lib.pieceUploadStatus}>
        {!lib.pieceSaving && !lib.pieceScoreAttempt && !lib.pieceSaveUncertain && <button type="button" className="link" onClick={() => lib.setPieceUploadStatus(null)}>Dismiss</button>}
        {!lib.pieceSaving && (lib.pieceScoreAttempt || lib.pieceSaveUncertain) && panel !== 'piece' && <button type="button" className="btn" onClick={() => setPanel('piece')}>Return to upload</button>}
        {!lib.pieceSaving && panel === 'piece' && lib.pieceScoreAttempt && <button type="submit" form="piece-add-form" className="btn primary">Retry upload</button>}
        {!lib.pieceSaving && panel === 'piece' && (lib.pieceScoreAttempt || lib.pieceSaveUncertain) && <button type="button" className="link" onClick={lib.discardPieceUpload}>Start over</button>}
      </UploadStatus>}
      {(!isIOS || panel === 'piece') && <AddForms lib={lib} />}
      <section className="practice-summary" aria-label="Practice activity">
        <button type="button" className="practice-summary-toggle" aria-expanded={showPractice} aria-controls="practice-activity" onClick={() => setShowPractice(!showPractice)}>
          <span className="practice-summary-icon" aria-hidden="true">✦</span>
          <span className="practice-summary-copy"><strong>Your practice</strong><span>{todayCount} {todayCount === 1 ? 'piece' : 'pieces'} practiced today</span></span>
          <span className="practice-summary-action">{showPractice ? 'Hide activity' : 'View activity'} <span aria-hidden="true">{showPractice ? '↑' : '↓'}</span></span>
        </button>
        {showPractice && <div id="practice-activity"><PracticeCalendar logs={logs} pieces={pieces} composers={composers} /></div>}
      </section>
      <Toolbar lib={lib} setlistId={setlistId} setSetlistId={setSetlistId} setlists={setlists} retrySetlists={retry} />
      {setlistId && setlists.status === 'loading' && <p role="status">Loading setlists…</p>}
      {setlistId && setlists.status === 'ready' && !validSetlist && <p role="alert">This setlist is unavailable. Clear the setlist filter to show all pieces.</p>}

      {!composers.length && <div className="empty"><h3>No music yet</h3><p>{isIOS ? 'Add your first composer in the Composers tab to start building your library.' : 'Add your first composer to start building your library.'}</p></div>}
      {(view !== 'grouped' || lib.filtering) && noMatches && <div className="empty"><h3>{lib.filtering ? 'No pieces found' : 'No pieces yet'}</h3><p>{lib.filtering ? 'Try clearing the filters or add a piece.' : 'Add a piece to start your collection.'}</p></div>}

      {visible.length > 0 && <div className="library-results-heading"><span>Your pieces</span><span>{visible.length} {visible.length === 1 ? 'piece' : 'pieces'}</span></div>}
      {view === 'list' && flat.length > 0 && <div className="focus-list">{flat.map(p => <CompactPiece key={p.id} lib={lib} p={p} />)}</div>}
      {view === 'table' && visible.length > 0 && <TableView lib={lib} />}
      {view === 'grid' && flat.length > 0 && <GridView lib={lib} />}
      {view === 'board' && visible.length > 0 && <BoardView lib={lib} />}
      {view === 'grouped' && <GroupedView lib={lib} />}
    </>
  )
}
