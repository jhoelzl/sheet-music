import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('offline app shell', () => {
  it('registers even when the page has already loaded and waits for activation', async () => {
    vi.stubEnv('PROD', true)
    let activate!: (registration: ServiceWorkerRegistration) => void
    const ready = new Promise<ServiceWorkerRegistration>((resolve) => { activate = resolve })
    const worker = { register: vi.fn().mockResolvedValue({}), ready }
    vi.stubGlobal('navigator', { serviceWorker: worker })
    const { ensureOfflineShell } = await import('./serviceWorker')

    let finished = false
    const saving = ensureOfflineShell().then(() => { finished = true })
    await Promise.resolve()
    expect(worker.register).toHaveBeenCalledOnce()
    expect(finished).toBe(false)
    activate({} as ServiceWorkerRegistration)
    await saving
    expect(finished).toBe(true)
  })

  it('reports when offline startup is unavailable', async () => {
    vi.stubEnv('PROD', true)
    vi.stubGlobal('navigator', {})
    const { ensureOfflineShell } = await import('./serviceWorker')
    await expect(ensureOfflineShell()).rejects.toThrow('Offline app startup is not available')
  })
})
