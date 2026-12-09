import { beforeEach, expect, it, vi } from 'vitest'
import { exportFile } from './exportFile'

const mocks = vi.hoisted(() => ({ platform: vi.fn(), available: vi.fn(), share: vi.fn(), download: vi.fn() }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: mocks.platform, isPluginAvailable: mocks.available },
  registerPlugin: () => ({ share: mocks.share }),
}))
vi.mock('./backup', () => ({ downloadBlob: mocks.download }))

beforeEach(() => {
  vi.resetAllMocks()
  mocks.platform.mockReturnValue('ios')
  mocks.available.mockReturnValue(true)
  mocks.share.mockResolvedValue(undefined)
})

it('shares the file and its name on iOS', async () => {
  await exportFile(new Blob(['hello'], { type: 'text/markdown' }), 'setlist.md')
  expect(mocks.share).toHaveBeenCalledWith({ filename: 'setlist.md', data: 'aGVsbG8=' })
  expect(mocks.download).not.toHaveBeenCalled()
})

it('keeps browser downloads unchanged', async () => {
  mocks.platform.mockReturnValue('web')
  const blob = new Blob(['hello'])
  await exportFile(blob, 'setlist.pdf')
  expect(mocks.download).toHaveBeenCalledWith(blob, 'setlist.pdf')
  expect(mocks.share).not.toHaveBeenCalled()
})

it('reports when the installed iOS app lacks the plugin', async () => {
  mocks.available.mockReturnValue(false)
  await expect(exportFile(new Blob(['hello']), 'setlist.md')).rejects.toThrow('Update the iOS app')
  expect(mocks.share).not.toHaveBeenCalled()
  expect(mocks.download).not.toHaveBeenCalled()
})

it('propagates native sharing errors', async () => {
  mocks.share.mockRejectedValue(new Error('Share failed'))
  await expect(exportFile(new Blob(['hello']), 'setlist.pdf')).rejects.toThrow('Share failed')
})
