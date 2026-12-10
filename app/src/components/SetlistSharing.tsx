import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { supabase } from '../supabase'

export function SetlistSharing({ setlistId }: { setlistId: string }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [qr, setQr] = useState('')
  useEffect(() => {
    let current = true
    if (!url) { setQr(''); return }
    QRCode.toDataURL(url, { margin: 2, width: 240 }).then((data) => { if (current) setQr(data) }, () => { if (current) setQr('') })
    return () => { current = false }
  }, [url])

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
        <p>Anyone with this link can view and edit this setlist and download its selected scores without signing in. Your other library data is not shared.</p>
        <label>Share link<input aria-label="Share link" readOnly value={url} onFocus={(event) => event.currentTarget.select()} /></label>
        {qr && <p><img className="share-qr" src={qr} alt="QR code for the share link" width={240} height={240} /></p>}
        <button type="button" className="btn" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy link'}</button>{' '}
        <button type="button" className="link" disabled={busy} onClick={() => void revoke()}>Revoke link</button>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
