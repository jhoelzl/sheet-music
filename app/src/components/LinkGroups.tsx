import { Fragment } from 'react'
import type { ReactNode } from 'react'
import type { PieceLink } from '../supabase'
import { groupPieceLinks, LINK_TYPES, safeUrl } from '../lib/links'

export function LinkGroups({ links, title, className = '', renderLink }: {
  links: PieceLink[]
  title: string
  className?: string
  renderLink: (link: PieceLink, links: PieceLink[]) => ReactNode
}) {
  const visible = links.filter((link) => safeUrl(link.url) && LINK_TYPES[link.type])
  const groups = groupPieceLinks(visible)
  if (!visible.length) return null
  return (
    <div className={`link-groups ${className}`} aria-label={`Links for ${title}`}>
      {groups.listen.length > 0 && (
        <div className={`link-group${groups.backing.length ? '' : ' link-group-plain'}`} role="group" aria-label={`Listen for ${title}`}>
          {groups.backing.length > 0 && <span className="link-group-label">Listen</span>}
          <div className="links">{groups.listen.map((link, index) => <Fragment key={`${link.url}-${index}`}>{renderLink(link, links)}</Fragment>)}</div>
        </div>
      )}
      {groups.backing.length > 0 && (
        <div className="link-group" role="group" aria-label={`Backing tracks for ${title}`}>
          <span className="link-group-label">Backing tracks</span>
          <div className="links">{groups.backing.map((link, index) => <Fragment key={`${link.url}-${index}`}>{renderLink(link, links)}</Fragment>)}</div>
        </div>
      )}
    </div>
  )
}
