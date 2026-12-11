import { useState } from 'react'
import { ShareQr } from './ShareQr'
import { supabase } from '../supabase'

export function SetlistSharing({ setlistId }: { setlistId: string }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const create = async () => {
    setBusy(true)
    setError('')
    const { data, error: failure } = await supabase.rpc('sm_setlist_share_create', { list_id: setlistId })
    if (failure || typeof data !== 'string') setError(failure?.message ?? 'Could not create the share link.')
    else {
      const link = new URL(window.location.href)
      link.search = ''
      link.hash = `share=${data}`
      setUrl(link.toString())
      setCopied(false)
    }
    setBusy(false)
  }
  const revoke = async () => {
    if (!window.confirm('Revoke this link? Everyone using it will lose access.')) return
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('sm_setlist_share_revoke', { list_id: setlistId })
    if (failure) setError(failure.message)
    else { setUrl(''); setCopied(false) }
    setBusy(false)
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true) }
    catch { setError('Could not copy the link. Select and copy it manually instead.') }
  }

  return (
    <div className={`setlist-sharing${url ? ' is-open' : ''}`}>
      <button type="button" className="link" disabled={busy} onClick={() => void create()}>
        {url ? 'Show share link' : 'Share setlist'}
      </button>
      {url && <>
        <p>Anyone with this link can view and edit this setlist, see its tunes' composers, open their links, download its selected scores, and see and roll back its history, including earlier comments, names and schedules. Your other library data is not shared.</p>
        <label>Share link<input aria-label="Share link" readOnly value={url} onFocus={(event) => event.currentTarget.select()} /></label>
        <ShareQr url={url} />
        <button type="button" className="btn" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy link'}</button>{' '}
        <button type="button" className="link" disabled={busy} onClick={() => void revoke()}>Revoke link</button>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
