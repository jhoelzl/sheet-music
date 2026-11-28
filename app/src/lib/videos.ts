import type { Piece } from '../supabase'
import { detectLinkType, safeUrl } from './links'
import { youtubeId } from './youtube'
import { pieceSecondaryText } from './pieces'

type VideoDetails = { key: string; href: string; title: string; subtitle: string; composer: string }
export type Video = VideoDetails & (
  | { platform: 'youtube'; id: string }
  | { platform: 'instagram' }
)

export function videosForPiece(piece: Piece, composer: string): Video[] {
  return (piece.links ?? []).flatMap<Video>((link, index) => {
    const href = safeUrl(link.url)
    if (!href) return []
    const details = { key: `${piece.id}:${index}:${href}`, href, title: piece.title, subtitle: pieceSecondaryText(piece), composer }
    const id = youtubeId(href)
    if (id) return [{ ...details, platform: 'youtube' as const, id }]
    return detectLinkType(href) === 'instagram' ? [{ ...details, platform: 'instagram' as const }] : []
  })
}
