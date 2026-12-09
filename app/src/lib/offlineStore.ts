const DB_NAME = 'sheet-music-offline'
export type OfflineStoreName = 'api' | 'files' | 'meta'
const STORES: OfflineStoreName[] = ['api', 'files', 'meta']

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  const opening = dbPromise ?? new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('Offline storage is not available.')); return }
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => { for (const name of STORES) request.result.createObjectStore(name) }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open offline storage.'))
  }).catch((error: unknown) => { dbPromise = null; throw error })
  dbPromise = opening
  return opening
}

async function run<T>(store: OfflineStoreName, mode: IDBTransactionMode, action: (objectStore: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(store, mode)
    const request = action(transaction.objectStore(store))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onerror = () => reject(transaction.error ?? new Error('Offline storage failed.'))
    transaction.onabort = () => reject(transaction.error ?? new Error('Offline storage failed.'))
  })
}

export const offlineGet = <T>(store: OfflineStoreName, key: string): Promise<T | undefined> =>
  run<T | undefined>(store, 'readonly', (objectStore) => objectStore.get(key))

export const offlinePut = (store: OfflineStoreName, key: string, value: unknown): Promise<unknown> =>
  run(store, 'readwrite', (objectStore) => objectStore.put(value, key))

export const offlineDelete = (store: OfflineStoreName, key: string): Promise<undefined> =>
  run<undefined>(store, 'readwrite', (objectStore) => objectStore.delete(key))

export const offlineKeys = async (store: OfflineStoreName): Promise<string[]> =>
  (await run<IDBValidKey[]>(store, 'readonly', (objectStore) => objectStore.getAllKeys())).map(String)

export const offlineClearAll = async (): Promise<void> => {
  for (const store of STORES) await run(store, 'readwrite', (objectStore) => objectStore.clear())
}
