import { describe, it, expect, vi } from 'vitest'
import fs from 'fs'
import path from 'path'
import { changedValues, resolveClash, sameValue, fieldLabel } from '../mergeFields.js'
import {
  makeRegisterCreate, makeRegisterEdit, makeTaskUpdate, makePhotoItem, summariseOutbox, applyResult, toApplyPayload,
  photoPath, isPrunable,
} from '../outbox.js'
import { budgetLevel, budgetPercent, shouldClear, inPackWindow, usedBytes, formatBytes } from '../storageBudget.js'
import { targetSize } from '../photoShrink.js'
import { captureLocation, mapLink, formatLocation } from '../captureLocation.js'
import { createMemoryBackend, openOfflineStore, offlineDbName } from '../offlineStore.js'
import { runSync, onWifi } from '../syncRunner.js'
import { registerRecords, packTasks, findRecord } from '../packView.js'

const REG = { id: 'reg-1', label: 'Site Inspections', is_system: true }

describe('mergeFields (F5)', () => {
  it('treats empty, null and "" as the same and compares objects by content', () => {
    expect(sameValue(null, '')).toBe(true)
    expect(sameValue(undefined, null)).toBe(true)
    expect(sameValue({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toBe(true)
    expect(sameValue('5', 5)).toBe(true)
    expect(sameValue('open', 'closed')).toBe(false)
  })

  it('keeps only the changed fields with their base values', () => {
    const original = { title: 'Crack in slab', status: 'open', field_values: { area: 'Level 2', notes: '' } }
    const edited = { title: 'Crack in slab', status: 'fixed', field_values: { area: 'Level 2', notes: 'Patched' } }
    const { base, values, changed } = changedValues(original, edited)
    expect(changed).toEqual(['status', 'field_values.notes'])
    expect(base).toEqual({ status: 'open', field_values: { notes: '' } })
    expect(values).toEqual({ status: 'fixed', field_values: { notes: 'Patched' } })
  })

  it('resolves a clash on the server values and keeps the value not chosen', () => {
    const item = {
      client_id: 'c1', state: 'attention', reason: 'clash',
      base: { field_values: { notes: 'old' } }, values: { field_values: { notes: 'mine' } },
      clashes: [{ field: 'field_values.notes', server: 'theirs', mine: 'mine' }],
    }
    const keepMine = resolveClash(item, { 'field_values.notes': 'mine' })
    expect(keepMine.state).toBe('waiting')
    expect(keepMine.base.field_values.notes).toBe('theirs')
    expect(keepMine.values.field_values.notes).toBe('mine')
    expect(keepMine.resolved[0]).toMatchObject({ chosen: 'mine', not_chosen: 'theirs' })

    const keepTheirs = resolveClash(item, { 'field_values.notes': 'theirs' })
    expect(keepTheirs.values.field_values.notes).toBe('theirs')
    expect(keepTheirs.resolved[0]).toMatchObject({ chosen: 'theirs', not_chosen: 'mine' })

    const typed = resolveClash(item, { 'field_values.notes': { value: 'both checked' } })
    expect(typed.values.field_values.notes).toBe('both checked')
  })

  it('labels fields from the register', () => {
    expect(fieldLabel('field_values.area', [{ field_key: 'area', field_label: 'Area' }])).toBe('Area')
    expect(fieldLabel('percentage_complete')).toBe('% complete')
  })
})

describe('outbox', () => {
  it('builds a new record with its own record id and photo paths per app', () => {
    const item = makeRegisterCreate({ register: REG, projectId: 'p1', values: { title: 'Daily walk', field_values: { a: 1 } } })
    expect(item.kind).toBe('register_create')
    expect(item.record_id).toMatch(/[0-9a-f-]{36}/)
    expect(item.state).toBe('waiting')
    expect(photoPath('simulator', 'p1', 'x')).toBe('simulator/p1/x.jpg')
    expect(photoPath('planner', 'p1', 'x')).toBe('platform/p1/x.jpg')
  })

  it('returns no edit when nothing changed', () => {
    const record = { id: 'r1', register_id: 'reg-1', title: 'A', field_values: { x: 1 } }
    expect(makeRegisterEdit({ record, projectId: 'p1', edited: { title: 'A', field_values: { x: 1 } } })).toBeNull()
    const edit = makeRegisterEdit({ record, projectId: 'p1', edited: { title: 'B', field_values: { x: 1 } } })
    expect(edit.values).toEqual({ title: 'B', field_values: {} })
  })

  it('builds a task update with status, % and a note, and nothing for no change', () => {
    const task = { id: 't1', status_id: 's1', percentage_complete: 20, task_name: 'Pour slab' }
    expect(makeTaskUpdate({ task, projectId: 'p1', statusId: 's1', percentComplete: 20 })).toBeNull()
    const u = makeTaskUpdate({ task, projectId: 'p1', statusId: 's2', percentComplete: 50, note: ' done half ' })
    expect(u.values).toEqual({ status_id: 's2', percentage_complete: 50 })
    expect(u.base).toEqual({ status_id: 's1', percentage_complete: 20 })
    expect(u.note).toBe('done half')
  })

  it('summarises waiting, attention and the oldest item', () => {
    const items = [
      { state: 'waiting', kind: 'register_create', created_at: '2026-12-30T10:00:00Z' },
      { state: 'attention', kind: 'register_edit', created_at: '2026-12-30T09:00:00Z' },
      { state: 'sent', kind: 'task_update', created_at: '2026-12-29T09:00:00Z' },
      makePhotoItem({ photoId: 'ph', path: 'platform/p/ph.jpg', projectId: 'p' }),
    ]
    items[3].created_at = '2026-12-30T11:00:00Z'
    const s = summariseOutbox(items)
    expect(s).toMatchObject({ waiting: 2, attention: 1, sent: 1, photosWaiting: 1, unsynced: 3, oldest: '2026-12-30T09:00:00Z' })
  })

  it('maps server answers to item states', () => {
    const base = { client_id: 'c', state: 'sending' }
    expect(applyResult(base, { result: 'saved', display_id: 'SI-001' })).toMatchObject({ state: 'sent', display_id: 'SI-001' })
    expect(applyResult(base, { result: 'merged' }).message).toMatch(/Merged/)
    expect(applyResult(base, { result: 'clash', clashes: [{ field: 'title' }] })).toMatchObject({ state: 'attention', reason: 'clash' })
    expect(applyResult(base, { result: 'error', message: 'No' })).toMatchObject({ state: 'attention', reason: 'error', message: 'No' })
    expect(applyResult(base, undefined).state).toBe('waiting')
  })

  it('sends the server only what it needs and prunes old sent items', () => {
    const p = toApplyPayload({ client_id: 'c', kind: 'register_edit', state: 'waiting', label: 'x', values: {} })
    expect(p).toEqual({ client_id: 'c', kind: 'register_edit', values: {} })
    expect(isPrunable({ state: 'sent', sent_at: '2026-01-01T00:00:00Z' }, Date.parse('2026-12-30T00:00:00Z'))).toBe(true)
    expect(isPrunable({ state: 'waiting' })).toBe(false)
  })
})

describe('storage budget (F6)', () => {
  it('warns at 80 % and is full at 100 %', () => {
    const mb = 1024 * 1024
    expect(budgetLevel(100 * mb, 500)).toBe('ok')
    expect(budgetLevel(400 * mb, 500)).toBe('warn')
    expect(budgetLevel(500 * mb, 500)).toBe('full')
    expect(budgetPercent(250 * mb, 500)).toBe(50)
    expect(formatBytes(1536)).toBe('2 KB')
  })

  it('clears data unused for longer than the clear-after days', () => {
    const now = Date.parse('2026-12-30T00:00:00Z')
    expect(shouldClear('2026-11-01T00:00:00Z', 30, now)).toBe(true)
    expect(shouldClear('2026-12-20T00:00:00Z', 30, now)).toBe(false)
    expect(shouldClear(null, 30, now)).toBe(false)
  })

  it('keeps open records and records changed within the window', () => {
    const now = Date.parse('2026-12-30T00:00:00Z')
    expect(inPackWindow({ status: 'open', updated_at: '2025-01-01' }, 90, now)).toBe(true)
    expect(inPackWindow({ status: 'closed', updated_at: '2026-12-01' }, 90, now)).toBe(true)
    expect(inPackWindow({ status: 'closed', updated_at: '2026-01-01' }, 90, now)).toBe(false)
  })

  it('counts photo bytes by blob size', () => {
    const used = usedBytes({ packs: [], items: [], photos: [{ bytes: 400000 }] })
    expect(used.photos).toBe(400000)
  })
})

describe('photo size (F3)', () => {
  it('shrinks the long side to the limit and never enlarges', () => {
    expect(targetSize(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 })
    expect(targetSize(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 })
    expect(targetSize(800, 600, 1600)).toEqual({ width: 800, height: 600 })
  })
})

describe('location (F4)', () => {
  it('returns the position rounded, or null when refused', async () => {
    const ok = { getCurrentPosition: (s) => s({ coords: { latitude: 51.5072178, longitude: -0.1275862, accuracy: 12.34 } }) }
    await expect(captureLocation({ geolocation: ok })).resolves.toEqual({ lat: 51.507218, lng: -0.127586, accuracy_m: 12.3 })
    const refused = { getCurrentPosition: (_s, e) => e({ code: 1 }) }
    await expect(captureLocation({ geolocation: refused })).resolves.toBeNull()
    await expect(captureLocation({ geolocation: null })).resolves.toBeNull()
  })

  it('links to a map and formats the place', () => {
    expect(mapLink(30.0444, 31.2357)).toContain('mlat=30.0444')
    expect(mapLink(null, 1)).toBeNull()
    expect(formatLocation({ lat: 25.2048, lng: 55.2708, accuracy_m: 8 })).toBe('25.20480, 55.27080 (±8 m)')
  })
})

describe('offline store', () => {
  it('names one database per app and person, and keeps packs, items, photos and meta', async () => {
    expect(offlineDbName('platform', 'u1')).toBe('nidus-field-capture:platform:u1')
    const store = openOfflineStore({ app: 'platform', authUserId: 'u1', backend: createMemoryBackend() })
    await store.putPack({ project: { id: 'p1' }, records: [] })
    await store.putItem({ client_id: 'c1', state: 'waiting' })
    await store.putMeta('device_id', 'd1')
    expect((await store.getPack('p1')).project.id).toBe('p1')
    expect(await store.allItems()).toHaveLength(1)
    expect(await store.getMeta('device_id')).toBe('d1')
    await store.clear()
    expect(await store.allItems()).toHaveLength(0)
    expect(await store.getPack('p1')).toBeUndefined()
  })
})

function fakeDb({ apply, pack, uploadError } = {}) {
  const calls = { apply: [], upload: [], report: [] }
  return {
    calls,
    rpc: vi.fn(async (fn, args) => {
      if (fn === 'field_capture_apply') {
        calls.apply.push(args.p_items)
        if (apply instanceof Error) return { data: null, error: { message: apply.message } }
        return { data: apply ? apply(args.p_items) : { results: args.p_items.map((i) => ({ client_id: i.client_id, result: 'saved' })) }, error: null }
      }
      if (fn === 'field_capture_pack') return { data: pack || { project: { id: args.p_project }, records: [] }, error: null }
      if (fn === 'field_capture_report_status') { calls.report.push(args); return { data: { ok: true }, error: null } }
      return { data: null, error: null }
    }),
    storage: {
      from: () => ({
        upload: async (p) => {
          calls.upload.push(p)
          return uploadError ? { error: uploadError } : { error: null }
        },
      }),
    },
  }
}

describe('sync runner (F7)', () => {
  const newStore = () => openOfflineStore({ app: 'platform', authUserId: 'u1', backend: createMemoryBackend() })

  it('sends records first, then photos, then refreshes packs and reports counts', async () => {
    const store = newStore()
    const rec = makeRegisterCreate({ register: REG, projectId: 'p1', values: { title: 'Walk' } })
    rec.created_at = '2026-12-30T10:00:00Z'
    const photo = makePhotoItem({ photoId: 'ph1', path: 'platform/p1/ph1.jpg', projectId: 'p1' })
    photo.created_at = '2026-12-30T09:00:00Z'
    await store.putItem(rec)
    await store.putItem(photo)
    await store.putPhoto({ photo_id: 'ph1', blob: new Blob(['x'], { type: 'image/jpeg' }), bytes: 1 })
    const db = fakeDb()
    const out = await runSync({ db, store, app: 'platform', deviceId: 'd1', offlineProjectIds: ['p1'] })
    expect(out).toMatchObject({ sent: 1, photosSent: 1, stopped: null })
    expect(db.calls.apply).toHaveLength(1)
    expect(db.calls.upload).toEqual(['platform/p1/ph1.jpg'])
    expect((await store.getItem(rec.client_id)).state).toBe('sent')
    expect(await store.getPhoto('ph1')).toBeUndefined()
    expect(await store.getPack('p1')).toBeTruthy()
    expect(db.calls.report[0]).toMatchObject({ p_device: 'd1', p_waiting: 0 })
  })

  it('keeps items waiting when the connection drops, and marks clashes for attention', async () => {
    const store = newStore()
    const a = makeRegisterCreate({ register: REG, projectId: 'p1', values: { title: 'A' } })
    await store.putItem(a)
    const offline = await runSync({ db: fakeDb({ apply: new Error('Failed to fetch') }), store, app: 'platform' })
    expect(offline.stopped).toBe('offline')
    expect((await store.getItem(a.client_id)).state).toBe('waiting')

    const clash = await runSync({
      db: fakeDb({ apply: (items) => ({ results: items.map((i) => ({ client_id: i.client_id, result: 'clash', clashes: [{ field: 'title', server: 'X', mine: 'A' }] })) }) }),
      store, app: 'platform', refreshPacks: false,
    })
    expect(clash.attention).toBe(1)
    expect((await store.getItem(a.client_id))).toMatchObject({ state: 'attention', reason: 'clash' })
  })

  it('gives up on a hung call after the time limit and keeps the items waiting', async () => {
    const store = newStore()
    const a = makeRegisterCreate({ register: REG, projectId: 'p1', values: { title: 'Hung' } })
    await store.putItem(a)
    const db = fakeDb()
    db.rpc = vi.fn(() => new Promise(() => {}))
    vi.useFakeTimers()
    const running = runSync({ db, store, app: 'platform', refreshPacks: false })
    await vi.advanceTimersByTimeAsync(46000)
    const out = await running
    vi.useRealTimers()
    expect(out.stopped).toBe('busy')
    expect((await store.getItem(a.client_id)).state).toBe('waiting')
  })

  it('keeps a photo waiting when the server times out, and counts "already exists" as sent', async () => {
    const store = newStore()
    await store.putItem(makePhotoItem({ photoId: 'ph3', path: 'platform/p1/ph3.jpg', projectId: 'p1' }))
    await store.putPhoto({ photo_id: 'ph3', blob: new Blob(['x']), bytes: 1 })
    const busy = await runSync({ db: fakeDb({ uploadError: { statusCode: '544', message: 'The connection to the database timed out' } }), store, app: 'platform', refreshPacks: false })
    expect(busy.stopped).toBe('busy')
    expect((await store.getItem('ph3')).state).toBe('waiting')

    const done = await runSync({ db: fakeDb({ uploadError: { statusCode: '409', message: 'The resource already exists' } }), store, app: 'platform', refreshPacks: false })
    expect(done.photosSent).toBe(1)
    expect((await store.getItem('ph3')).state).toBe('sent')
  })

  it('holds photos on mobile data when "photos on Wi-Fi only" is on', async () => {
    const store = newStore()
    await store.putItem(makePhotoItem({ photoId: 'ph2', path: 'platform/p1/ph2.jpg', projectId: 'p1' }))
    await store.putPhoto({ photo_id: 'ph2', blob: new Blob(['x']), bytes: 1 })
    vi.stubGlobal('navigator', { onLine: true, connection: { type: 'cellular' } })
    const db = fakeDb()
    const out = await runSync({ db, store, app: 'platform', wifiOnly: true, refreshPacks: false })
    vi.unstubAllGlobals()
    expect(out.photosHeld).toBe(true)
    expect(db.calls.upload).toHaveLength(0)
    expect((await store.getItem('ph2')).state).toBe('waiting')
  })

  it('tells Wi-Fi from mobile data only when the browser says so', () => {
    expect(onWifi({ connection: { type: 'wifi' } })).toBe(true)
    expect(onWifi({ connection: { type: 'cellular' } })).toBe(false)
    expect(onWifi({})).toBeNull()
  })
})

describe('pack view', () => {
  const pack = {
    project: { id: 'p1' },
    registers: [{ id: 'reg-1', label: 'Snags', status_workflow: [{ key: 'open', label: 'Open' }] }],
    records: [{ id: 'r1', register_id: 'reg-1', title: 'Door', status: 'open', field_values: { a: 1 } }],
    tasks: [{ id: 't1', status_id: 's1', percentage_complete: 0 }],
  }
  it('shows queued new records first and applies queued edits', () => {
    const items = [
      makeRegisterCreate({ register: { id: 'reg-1' }, projectId: 'p1', values: { title: 'Window' } }),
      { kind: 'register_edit', project_id: 'p1', record_id: 'r1', state: 'waiting', created_at: 'x', values: { status: 'fixed', field_values: { a: 2 } } },
    ]
    const rows = registerRecords(pack, items, 'reg-1')
    expect(rows.map((r) => r.title)).toEqual(['Window', 'Door'])
    expect(rows[1]).toMatchObject({ status: 'fixed', field_values: { a: 2 }, pending: 'waiting' })
    expect(findRecord(pack, items, 'r1').register.label).toBe('Snags')
  })
  it('applies queued task updates', () => {
    const tasks = packTasks(pack, [{ kind: 'task_update', project_id: 'p1', task_id: 't1', state: 'waiting', created_at: 'x', values: { percentage_complete: 40 } }])
    expect(tasks[0].percentage_complete).toBe(40)
  })
})

describe('service worker (F10)', () => {
  it('has no background-sync replay of API saves', () => {
    const file = path.resolve(globalThis.process.cwd(), '../../vite.base.config.js')
    const text = fs.readFileSync(file, 'utf8')
    expect(text).not.toMatch(/backgroundSync\s*:/)
    expect(text).not.toMatch(/sync-tasks|sync-issues|sync-risks|sync-defects/)
  })
})

describe('sign-out guard (F9)', () => {
  it('allows sign-out when no guard is registered, and follows the guard when one is', async () => {
    const { setSignOutGuard, confirmSignOut } = await import('../signOutGuard.js')
    expect(await confirmSignOut()).toBe(true)
    const off = setSignOutGuard(() => Promise.resolve(false))
    expect(await confirmSignOut()).toBe(false)
    off()
    expect(await confirmSignOut()).toBe(true)
  })

  it('never blocks sign-out when the guard itself fails', async () => {
    const { setSignOutGuard, confirmSignOut } = await import('../signOutGuard.js')
    const off = setSignOutGuard(() => Promise.reject(new Error('boom')))
    expect(await confirmSignOut()).toBe(true)
    off()
  })
})
