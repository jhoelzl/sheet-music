import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Piece, PieceScore } from '../supabase'
import { ScoreCount } from './PieceParts'

vi.mock('../supabase', () => ({ supabase: {} }))

afterEach(cleanup)

it('distinguishes partially saved pieces from pieces without offline scores', () => {
  const scores = [{ pdf_path: 'one' }, { pdf_path: 'two' }] as PieceScore[]
  const piece = { id: 'piece' } as Piece
  const lib = { scoresOf: () => scores, offlineFiles: new Set(['one']) }
  const { rerender } = render(<ScoreCount lib={lib} p={piece} />)
  expect(screen.getByRole('img', { name: '1 of 2 scores available offline' })).toBeTruthy()
  rerender(<ScoreCount lib={{ ...lib, offlineFiles: new Set() }} p={piece} />)
  expect(screen.queryByRole('img')).toBeNull()
})
