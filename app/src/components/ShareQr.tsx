import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export function ShareQr({ url }: { url: string }) {
  const [qr, setQr] = useState<{ url: string; data: string } | null>(null)
  useEffect(() => {
    let current = true
    QRCode.toDataURL(url, { margin: 2, width: 240 }).then((data) => { if (current) setQr({ url, data }) }, () => { if (current) setQr(null) })
    return () => { current = false }
  }, [url])
  if (qr?.url !== url) return null
  return <p><img className="share-qr" src={qr.data} alt="QR code for the share link" width={240} height={240} /></p>
}
