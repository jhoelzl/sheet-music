let registration: Promise<ServiceWorkerRegistration> | undefined

/** Register immediately, including when React mounts after the window load event. */
export function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
    return Promise.reject(new Error('Offline app startup is not available in this browser.'))
  }
  registration ??= navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
    .catch((error: unknown) => { registration = undefined; throw error })
  return registration
}

/** Wait for the worker to finish installing the app shell before claiming it is saved. */
export async function ensureOfflineShell(): Promise<void> {
  await registerServiceWorker()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Offline app startup is not ready. Check your connection and try again.')), 30000)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
