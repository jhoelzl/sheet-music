import type { Piece } from '../supabase'

export function pieceSecondaryText(piece: Pick<Piece, 'catalogue_number' | 'subtitle'>): string {
  return [piece.catalogue_number?.trim(), piece.subtitle?.trim()].filter(Boolean).join(' · ')
}
