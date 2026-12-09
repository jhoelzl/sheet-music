import { Capacitor, registerPlugin } from '@capacitor/core'
import { downloadBlob } from './backup'

const fileShare = registerPlugin<{ share(options: { filename: string; data: string }): Promise<void> }>('FileShare')

export async function exportFile(blob: Blob, filename: string): Promise<void> {
  if (Capacitor.getPlatform() !== 'ios') {
    downloadBlob(blob, filename)
    return
  }
  if (!Capacitor.isPluginAvailable('FileShare')) {
    throw new Error('Update the iOS app to export files.')
  }
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not prepare the file for sharing.'))
    reader.onabort = () => reject(new Error('Preparing the file was interrupted.'))
    reader.onload = () => {
      if (typeof reader.result !== 'string' || !reader.result.includes(',')) {
        reject(new Error('Could not prepare the file for sharing.'))
        return
      }
      resolve(reader.result.slice(reader.result.indexOf(',') + 1))
    }
    reader.readAsDataURL(blob)
  })
  await fileShare.share({ filename, data })
}
