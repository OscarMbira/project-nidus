/**
 * v1369 — Offline field capture: app-wide state (F2, F6, F7, F9). Mounted once per app inside AppConfigProvider.
 *
 * Works for Platform and Planner (public schema) and the Simulator (sim schema) through useAppConfig().db.
 * Without a signed-in session, or with the module off, it stays idle: no offline store is opened and nothing
 * is queued. Components read it through useFieldCapture(), which returns an idle value without a provider.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useAppConfig } from '../context/AppConfigContext.jsx'
import { deleteOfflineDatabase, openOfflineStore } from './offlineStore.js'
import { makePhotoItem, newId, photoPath, summariseOutbox } from './outbox.js'
import { resolveClash as resolveClashPure } from './mergeFields.js'
import { budgetLevel, shouldClear, usedBytes } from './storageBudget.js'
import { shrinkPhoto } from './photoShrink.js'
import { runSync } from './syncRunner.js'
import * as api from './fieldCaptureService.js'

const PRACTISE_KEY = 'nidus:fc:practise-offline'
const WIFI_KEY = 'nidus:fc:wifi-only'
const POLL_MS = 60000
const RETRY_MS = [1500, 10000, 30000]

const IDLE = {
  ready: false,
  moduleOn: false,
  online: true,
  offlineMode: false,
  practiseOffline: false,
  canPractise: false,
  summary: { waiting: 0, attention: 0, sent: 0, photosWaiting: 0, unsynced: 0, oldest: null },
  items: [],
  packs: [],
  usage: { total: 0, packs: 0, items: 0, photos: 0 },
  level: 'ok',
  settings: null,
  offlineProjects: [],
  syncing: false,
  lastSync: null,
  lastResult: null,
  persisted: null,
  wifiOnly: false,
  canManage: false,
  deviceLabel: '',
  syncNow: async () => null,
  loadConfig: async () => null,
  setProjectOffline: async () => { throw new Error('Offline field capture is not available.') },
  queueChange: async () => { throw new Error('Offline field capture is not available.') },
  queuePhotos: async () => {},
  addPhoto: async () => { throw new Error('Offline field capture is not available.') },
  discardPhotos: async () => {},
  getPhotoBlob: async () => null,
  retryItem: async () => {},
  discardItem: async () => {},
  resolveClash: async () => null,
  wipeAll: async () => {},
  setPractiseOffline: () => {},
  setWifiOnly: () => {},
  getPack: () => null,
}

/** Queue the upload of photos kept on the device and mark them as belonging to a saved change. */
async function putPhotoItems(store, photoEntries, projectId, label) {
  for (const e of photoEntries) {
    const existing = await store.getItem(e.photo_id)
    if (!existing) {
      await store.putItem(makePhotoItem({ photoId: e.photo_id, path: e.path, projectId, bytes: e.bytes, recordLabel: label }))
    }
    const blob = await store.getPhoto(e.photo_id)
    if (blob) await store.putPhoto({ ...blob, pending: false })
  }
}

const FieldCaptureContext = createContext(null)

export function useFieldCapture() {
  return useContext(FieldCaptureContext) || IDLE
}

function readFlag(key) {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1' } catch { return false }
}
function writeFlag(key, on) {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(key, on ? '1' : '0') } catch { /* private mode */ }
}

function deviceLabel() {
  if (typeof navigator === 'undefined') return 'Device'
  const ua = navigator.userAgent || ''
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iPhone / iPad' : /Windows/i.test(ua) ? 'Windows'
    : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Device'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  return `${browser} on ${os}`
}

export function FieldCaptureProvider({ children, storeFactory = openOfflineStore }) {
  const { app, db } = useAppConfig()
  const [authUserId, setAuthUserId] = useState(null)
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine !== false)
  const [practiseOffline, setPractiseOfflineState] = useState(() => app === 'simulator' && readFlag(PRACTISE_KEY))
  const [wifiOnly, setWifiOnlyState] = useState(() => readFlag(WIFI_KEY))
  const [config, setConfig] = useState(null)
  const [items, setItems] = useState([])
  const [packs, setPacks] = useState([])
  const [usage, setUsage] = useState(IDLE.usage)
  const [syncing, setSyncing] = useState(false)
  const [lastSync, setLastSync] = useState(null)
  const [lastResult, setLastResult] = useState(null)
  const [persisted, setPersisted] = useState(null)
  const [ready, setReady] = useState(false)
  const storeRef = useRef(null)
  const deviceIdRef = useRef(null)
  const syncingRef = useRef(false)

  const offlineMode = !online || practiseOffline
  const moduleOn = Boolean(config?.module_on)

  // Who is signed in (read from the device; works without a connection).
  useEffect(() => {
    if (!db?.auth) return undefined
    let cancelled = false
    db.auth.getSession().then(({ data }) => { if (!cancelled) setAuthUserId(data?.session?.user?.id || null) }).catch(() => {})
    const { data: sub } = db.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        // Sign-out wipes offline data (F6); the sign-out guard asked first when anything was unsynced.
        const store = storeRef.current
        storeRef.current = null
        if (store) store.clear().then(() => store.close()).then(() => deleteOfflineDatabase(store.name)).catch(() => {})
        setAuthUserId(null)
        setReady(false)
        setItems([]); setPacks([]); setConfig(null)
        return
      }
      setAuthUserId(session?.user?.id || null)
    })
    return () => { cancelled = true; sub?.subscription?.unsubscribe?.() }
  }, [db])

  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  const reload = useCallback(async () => {
    const store = storeRef.current
    if (!store) return
    const [i, p, f] = await Promise.all([store.allItems(), store.allPacks(), store.allPhotos()])
    setItems(i)
    setPacks(p)
    setUsage(usedBytes({ packs: p, items: i, photos: f }))
  }, [])

  // Open the store for this person; clear it when unused for longer than the clear-after days (F6).
  useEffect(() => {
    if (!authUserId || !app) return undefined
    let cancelled = false
    ;(async () => {
      const store = storeFactory({ app, authUserId })
      const cached = await store.getMeta('config').catch(() => null)
      const last = await store.getMeta('last_sign_in').catch(() => null)
      if (shouldClear(last, cached?.settings?.clear_after_days)) {
        await store.clear()
      }
      let id = await store.getMeta('device_id').catch(() => null)
      if (!id) { id = newId(); await store.putMeta('device_id', id) }
      if (cancelled) return
      deviceIdRef.current = id
      storeRef.current = store
      setReady(true)
      if (cached) setConfig(cached)
      await reload()
    })().catch(() => {})
    return () => { cancelled = true }
  }, [authUserId, app, storeFactory, reload])

  const loadConfig = useCallback(async () => {
    const store = storeRef.current
    if (!store || !db) return null
    try {
      const c = await api.getConfig(db)
      setConfig(c)
      await store.putMeta('config', c)
      await store.putMeta('last_sign_in', new Date().toISOString())
      return c
    } catch {
      return null
    }
  }, [db])

  const syncNow = useCallback(async () => {
    const store = storeRef.current
    if (!store || !db || offlineMode || syncingRef.current) return null
    syncingRef.current = true
    setSyncing(true)
    try {
      const c = (await loadConfig()) || config
      if (!c?.module_on) return null
      const result = await runSync({
        db, store, app, deviceId: deviceIdRef.current, deviceLabel: deviceLabel(), wifiOnly,
        offlineProjectIds: (c.offline_projects || []).map((p) => p.id),
      })
      setLastResult(result)
      setLastSync(new Date().toISOString())
      return result
    } finally {
      syncingRef.current = false
      setSyncing(false)
      await reload()
    }
  }, [db, app, offlineMode, wifiOnly, config, loadConfig, reload])

  // Sync when the app opens and whenever the signal comes back (F7). The "online" event often fires a moment before
  // the connection works, so a sync that stops for lack of signal (or a busy server) tries again after 10 s and 30 s;
  // after that the 60 s poll below carries on while anything is waiting.
  const syncRef = useRef(syncNow)
  useEffect(() => { syncRef.current = syncNow }, [syncNow])
  useEffect(() => {
    if (!authUserId || offlineMode) return undefined
    let cancelled = false
    let t = null
    const attempt = (n) => {
      t = setTimeout(async () => {
        const r = await syncRef.current().catch(() => null)
        if (!cancelled && r?.stopped && n + 1 < RETRY_MS.length) attempt(n + 1)
      }, RETRY_MS[n])
    }
    attempt(0)
    return () => { cancelled = true; clearTimeout(t) }
  }, [authUserId, offlineMode])

  const unsynced = useMemo(() => summariseOutbox(items).unsynced, [items])
  useEffect(() => {
    if (offlineMode || unsynced === 0) return undefined
    const t = setInterval(() => { syncRef.current() }, POLL_MS)
    return () => clearInterval(t)
  }, [offlineMode, unsynced])

  // Ask the browser to keep offline data under storage pressure (PRD §g).
  useEffect(() => {
    if (!moduleOn || typeof navigator === 'undefined' || !navigator.storage?.persisted) return
    navigator.storage.persisted().then((p) => {
      if (p || !navigator.storage.persist) { setPersisted(p); return }
      navigator.storage.persist().then(setPersisted).catch(() => setPersisted(false))
    }).catch(() => {})
  }, [moduleOn])

  const settings = config?.settings || null
  const level = budgetLevel(usage.total, settings?.storage_cap_mb)

  const setProjectOffline = useCallback(async (projectRef, on) => {
    const store = storeRef.current
    const c = await api.setOfflineProject(db, projectRef, on)
    setConfig(c)
    if (store) {
      await store.putMeta('config', c)
      if (on) {
        const pack = await api.getPack(db, projectRef)
        if (pack?.project?.id) await store.putPack({ ...pack, refreshed_at: new Date().toISOString() })
      } else {
        const keep = new Set((c.offline_projects || []).map((p) => String(p.id)))
        for (const p of await store.allPacks()) if (!keep.has(String(p.project.id))) await store.deletePack(p.project.id)
      }
      await reload()
    }
    return c
  }, [db, reload])

  const queueChange = useCallback(async (item, photoEntries = []) => {
    const store = storeRef.current
    if (!store) throw new Error('Offline storage is not ready. Sign in again.')
    await store.putItem(item)
    await putPhotoItems(store, photoEntries, item.project_id, item.label)
    await reload()
    if (!offlineMode) syncRef.current()
    return item
  }, [offlineMode, reload])

  /** Photos of a record saved online (the normal register form): only the uploads are queued. */
  const queuePhotos = useCallback(async (photoEntries, projectId, label) => {
    const store = storeRef.current
    if (!store || !photoEntries?.length) return
    await putPhotoItems(store, photoEntries, projectId, label)
    await reload()
    if (!offlineMode) syncRef.current()
  }, [offlineMode, reload])

  /** Shrinks and keeps a photo on the device until its record is saved (F3). Blocked at 100 % of the cap (F6). */
  const addPhoto = useCallback(async ({ file, projectId, caption = '', location = null }) => {
    const store = storeRef.current
    if (!store) throw new Error('Offline storage is not ready. Sign in again.')
    if (budgetLevel(usage.total, settings?.storage_cap_mb) === 'full') {
      throw new Error('This device has reached its offline storage limit. Sync before adding more photos.')
    }
    const shrunk = await shrinkPhoto(file, { maxSide: settings?.photo_long_side_px || 1600 })
    const photoId = newId()
    const entry = {
      photo_id: photoId,
      path: photoPath(app, projectId, photoId),
      caption,
      taken_at: new Date().toISOString(),
      lat: location?.lat ?? null,
      lng: location?.lng ?? null,
      accuracy_m: location?.accuracy_m ?? null,
      width: shrunk.width,
      height: shrunk.height,
      bytes: shrunk.bytes,
    }
    await store.putPhoto({ photo_id: photoId, blob: shrunk.blob, bytes: shrunk.bytes, pending: true, created_at: entry.taken_at })
    await reload()
    return entry
  }, [app, settings, usage.total, reload])

  const discardPhotos = useCallback(async (entries = []) => {
    const store = storeRef.current
    if (!store) return
    for (const e of entries) {
      const p = await store.getPhoto(e.photo_id)
      if (p?.pending) await store.deletePhoto(e.photo_id)
    }
    await reload()
  }, [reload])

  const getPhotoBlob = useCallback(async (photoId) => {
    const p = await storeRef.current?.getPhoto(photoId)
    return p?.blob || null
  }, [])

  const retryItem = useCallback(async (clientId) => {
    const store = storeRef.current
    const item = await store?.getItem(clientId)
    if (!item) return
    await store.putItem({ ...item, state: 'waiting', reason: null, message: null })
    await reload()
    if (!offlineMode) syncRef.current()
  }, [offlineMode, reload])

  const discardItem = useCallback(async (clientId) => {
    const store = storeRef.current
    if (!store) return
    const item = await store.getItem(clientId)
    await store.deleteItem(clientId)
    if (item?.kind === 'photo') await store.deletePhoto(clientId)
    await reload()
  }, [reload])

  const resolveClash = useCallback(async (clientId, choices) => {
    const store = storeRef.current
    const item = await store?.getItem(clientId)
    if (!item) throw new Error('This change is no longer waiting.')
    const next = resolveClashPure(item, choices)
    await store.putItem(next)
    await reload()
    if (!offlineMode) return syncRef.current()
    return null
  }, [offlineMode, reload])

  const wipeAll = useCallback(async () => {
    const store = storeRef.current
    if (!store) return
    await store.clear()
    await reload()
  }, [reload])

  const setPractiseOffline = useCallback((on) => {
    if (app !== 'simulator') return
    writeFlag(PRACTISE_KEY, on)
    setPractiseOfflineState(Boolean(on))
  }, [app])

  const setWifiOnly = useCallback((on) => {
    writeFlag(WIFI_KEY, on)
    setWifiOnlyState(Boolean(on))
  }, [])

  const getPack = useCallback((projectId) => packs.find((p) => String(p.project?.id) === String(projectId)) || null, [packs])

  const value = useMemo(() => ({
    ready,
    app,
    moduleOn,
    online,
    offlineMode,
    practiseOffline,
    canPractise: app === 'simulator',
    summary: summariseOutbox(items),
    items,
    packs,
    usage,
    level,
    settings,
    canManage: Boolean(config?.can_manage),
    offlineProjects: config?.offline_projects || [],
    syncing,
    lastSync,
    lastResult,
    persisted,
    wifiOnly,
    deviceLabel: deviceLabel(),
    syncNow,
    loadConfig,
    setProjectOffline,
    queueChange,
    queuePhotos,
    addPhoto,
    discardPhotos,
    getPhotoBlob,
    retryItem,
    discardItem,
    resolveClash,
    wipeAll,
    setPractiseOffline,
    setWifiOnly,
    getPack,
  }), [ready, app, moduleOn, online, offlineMode, practiseOffline, items, packs, usage, level, settings, config, syncing, lastSync,
    lastResult, persisted, wifiOnly, syncNow, loadConfig, setProjectOffline, queueChange, queuePhotos, addPhoto, discardPhotos, getPhotoBlob,
    retryItem, discardItem, resolveClash, wipeAll, setPractiseOffline, setWifiOnly, getPack])

  return <FieldCaptureContext.Provider value={value}>{children}</FieldCaptureContext.Provider>
}
