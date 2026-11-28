import { useState } from 'react'
import type { Library } from '../hooks/useLibrary'
import { statusOf } from '../lib/status'
import type { Piece } from '../supabase'
import { PieceCard } from './PieceCard'
import { ScoreCount } from './PieceParts'
import { pieceSecondaryText } from '../lib/pieces'

export function CompactPiece({ lib, p }: { lib: Library; p: Piece }) {
  const [opened, setOpened] = useState(false)
  const keys = lib.keysOf(p)
  return (
    <details className="compact-piece" onToggle={(event) => { if (event.currentTarget.open) setOpened(true) }}>
      <summary className="compact-piece-summary">
        <span className="compact-piece-icon" aria-hidden="true">♪</span>
        <span className="compact-piece-info">
          <span className="compact-piece-title">
            <strong>{p.title}</strong>
            {pieceSecondaryText(p) && <span className="compact-piece-subtitle">{pieceSecondaryText(p)}</span>}
            <ScoreCount lib={lib} p={p} />
          </span>
          <span>{lib.composerNamesOf(p)}{p.instruments.length > 0 ? ` · ${p.instruments.join(', ')}` : ''}{keys.length > 0 ? ` · ${keys.join(', ')}` : ''}</span>
        </span>
        <span className="compact-piece-progress">{statusOf(p)}%</span>
        <span className="compact-piece-chevron" aria-hidden="true">⌄</span>
      </summary>
      {opened && <PieceCard lib={lib} p={p} />}
    </details>
  )
}
