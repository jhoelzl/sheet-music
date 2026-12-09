import { strokeIcon } from './icons'

const downloadIcon = strokeIcon('M12 3v12M8 11l4 4 4-4M5 19h14')

export function OfflineBadge({ label = 'Available offline' }: { label?: string }) {
  return <span className="offline-badge" role="img" aria-label={label} title={label}>{downloadIcon}</span>
}
