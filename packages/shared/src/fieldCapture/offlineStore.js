/**
 * v1369 — Offline field capture: the phone's offline store (IndexedDB).
 *
 * One database per app and signed-in person (`nidus-field-capture:<app>:<authUserId>`), four stores:
 *   packs   one offline pack per project (key = project id)            — F2
 *   outbox  queued changes (key = client id)                           — F5, F7
 *   photos  shrunk photo blobs waiting to upload (key = photo id)      — F3
 *   meta    small values: last sign-in, device id, settings snapshot   — F6
 *
 * Keys are given explicitly (out-of-line), so values can be any structured-cloneable object.
 * A memory backend with the same interface is used where IndexedDB is missing (tests, private modes).
 */

export const STORES = ['packs', 'outbox', 'photos', 'meta']
const DB_VERSION = 1

export function offlineDbName(app, authUserId) {
  return `nidus-field-capture:${app || 'app'}:${authUserId || 'anonymous'}`
}

/** In-memory backend (tests, and browsers without IndexedDB). Same async interface as IndexedDB's. */
export function createMemoryBackend() {
  const data = new Map(STORES.map((s) => [s, new Map()]))
  const storeOf = (name) => {
    const s = data.get(name)
    if (!s) throw new Error(`Unknown offline store: ${name}`)
    return s
  }
  return {
    kind: 'memory',
    async get(name, key) { return storeOf(name).has(key) ? structuredCloneSafe(storeOf(name).get(key)) : undefined },
    async put(name, key, value) { storeOf(name).set(key, structuredCloneSafe(value)); return key },
    async del(name, key) { storeOf(name).delete(key) },
    async all(name) { return [...storeOf(name).values()].map(structuredCloneSafe) },
    async keys(name) { return [...storeOf(name).keys()] },
    async clear() { data.forEach((s) => s.clear()) },
    async close() {},
  }
}

function structuredCloneSafe(v) {
  if (v === undefined || v === null) return v
  // Blobs are kept as they are (structuredClone of a Blob is fine in browsers but not in every test runtime).
  if (typeof Blob !== 'undefined' && v instanceof Blob) return v
  if (typeof v === 'object' && v.blob && typeof Blob !== 'undefined' && v.blob instanceof Blob) {
    const { blob, ...rest } = v
    return { ...JSON.parse(JSON.stringify(rest)), blob }
  }
  return typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v))
}

function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** IndexedDB backend. Opens (and creates) the database on first use. */
export function createIdbBackend(dbName, idb = globalThis.indexedDB || null) {
  if (!idb) return createMemoryBackend()
  let dbPromise = null
  const open = () => {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = idb.open(dbName, DB_VERSION)
        req.onupgradeneeded = () => {
          const db = req.result
          STORES.forEach((s) => { if (!db.objectStoreNames.contains(s)) db.createObjectStore(s) })
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
    }
    return dbPromise
  }
  const tx = async (name, mode, fn) => {
    const db = await open()
    const t = db.transaction(name, mode)
    const result = await fn(t.objectStore(name))
    await new Promise((resolve, reject) => {
      t.oncomplete = () => resolve()
      t.onerror = () => reject(t.error)
      t.onabort = () => reject(t.error)
    })
    return result
  }
  return {
    kind: 'indexeddb',
    get: (name, key) => tx(name, 'readonly', (s) => promisify(s.get(key))),
    put: (name, key, value) => tx(name, 'readwrite', (s) => promisify(s.put(value, key))),
    del: (name, key) => tx(name, 'readwrite', (s) => promisify(s.delete(key))),
    all: (name) => tx(name, 'readonly', (s) => promisify(s.getAll())),
    keys: (name) => tx(name, 'readonly', (s) => promisify(s.getAllKeys())),
    async clear() {
      for (const name of STORES) await tx(name, 'readwrite', (s) => promisify(s.clear()))
    },
    async close() {
      if (dbPromise) (await dbPromise).close()
      dbPromise = null
    },
  }
}

/** Deletes the whole offline database (sign-out wipe, 30-day clear — F6). */
export async function deleteOfflineDatabase(dbName, idb = globalThis.indexedDB || null) {
  if (!idb) return
  await new Promise((resolve) => {
    const req = idb.deleteDatabase(dbName)
    req.onsuccess = () => resolve()
    req.onerror = () => resolve()
    req.onblocked = () => resolve()
  })
}

/**
 * The store used by the engine: thin typed helpers over a backend.
 * @param {{ app: string, authUserId: string, backend?: object }} opts
 */
export function openOfflineStore({ app, authUserId, backend } = {}) {
  const name = offlineDbName(app, authUserId)
  const b = backend || createIdbBackend(name)
  return {
    name,
    backend: b,
    getPack: (projectId) => b.get('packs', projectId),
    putPack: (pack) => b.put('packs', pack.project.id, pack),
    deletePack: (projectId) => b.del('packs', projectId),
    allPacks: () => b.all('packs'),
    getItem: (clientId) => b.get('outbox', clientId),
    putItem: (item) => b.put('outbox', item.client_id, item),
    deleteItem: (clientId) => b.del('outbox', clientId),
    allItems: () => b.all('outbox'),
    getPhoto: (photoId) => b.get('photos', photoId),
    putPhoto: (photo) => b.put('photos', photo.photo_id, photo),
    deletePhoto: (photoId) => b.del('photos', photoId),
    allPhotos: () => b.all('photos'),
    getMeta: (key) => b.get('meta', key),
    putMeta: (key, value) => b.put('meta', key, value),
    clear: () => b.clear(),
    close: () => b.close(),
  }
}
