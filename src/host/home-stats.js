// Host-side incremental session usage collector for the New Session guide dashboard.
// Zero external dependencies; reads DSH session logs via native `sessionQuery` (falling back
// cleanly if unavailable), excludes subagent/side sessions, and caches folded daily/model/hour
// buckets atomically under `$DSH_HOME/state/illuminating-skin/home-stats-cache.json`.
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import {
  HS_BUCKET_KEYS,
  hsAddBuckets,
  hsAdvanceFold,
  hsCloneDays,
  hsCreateFoldCursor,
  hsEmptyBuckets,
  hsIsIsoDate,
  hsMergeLedgerAndFold,
  hsSummarizeDays,
} from '../shared/home-stats-core.js'

const HS_CACHE_VERSION = 1
const HS_CACHE_FILE = 'home-stats-cache.json'
const HS_SESSION_LOG_RE = /^session(?:\.v([1-9][0-9]*))?\.jsonl(?:\.zstd)?$/i
const HS_HEX_ESCAPE_RE = /^[0-9A-F]{4}$/
const HS_CELL_KEYS = [...HS_BUCKET_KEYS, 'calls']
const HS_LIST_BATCH = 24
const HS_TTL_MS = 30_000
const HS_MAX_SLOTS = 24
const HS_MAX_LIVE_CURSORS = 48

export function hsEncodeSessionDir(id) {
  if (id === '.') return '~002E'
  if (id === '..') return '~002E~002E'
  let out = ''
  for (let i = 0; i < id.length; i += 1) {
    const ch = id.charAt(i)
    out += ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)
      ? ch
      : `~${id.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')}`
  }
  return out
}

export function hsDecodeSessionDir(name) {
  let out = ''
  for (let i = 0; i < name.length; i += 1) {
    const hex = name.charAt(i) === '~' ? name.slice(i + 1, i + 5) : ''
    if (HS_HEX_ESCAPE_RE.test(hex)) {
      out += String.fromCharCode(Number.parseInt(hex, 16))
      i += 4
      continue
    }
    out += name.charAt(i)
  }
  return out
}

export function hsReadOsUsername() {
  try {
    const name = userInfo()?.username
    return typeof name === 'string' ? name.trim() : ''
  } catch {
    return ''
  }
}

function hsResolveDshHome(ctx, options = {}) {
  if (typeof options.dshHome === 'string' && options.dshHome.trim() !== '') return options.dshHome.trim()
  try {
    const fn = ctx && typeof ctx.get === 'function' ? ctx.get('dshHomePath') : undefined
    if (typeof fn === 'function') {
      const p = fn()
      if (typeof p === 'string' && p.trim() !== '') return p.trim()
    } else if (typeof fn === 'string' && fn.trim() !== '') {
      return fn.trim()
    }
  } catch { /* ignore */ }
  const envHome = typeof process?.env?.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : ''
  if (envHome !== '') return envHome
  return join(homedir(), '.dsh')
}

function hsCachePathFor(homeDir) {
  return join(homeDir, 'state', 'illuminating-skin', HS_CACHE_FILE)
}

function hsBucketsFromCell(cell) {
  if (!Array.isArray(cell)) return null
  const buckets = hsEmptyBuckets()
  for (let i = 0; i < HS_CELL_KEYS.length; i += 1) {
    const val = cell[i]
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) buckets[HS_CELL_KEYS[i]] = val
  }
  return buckets
}

function hsCellFromBuckets(buckets) {
  return HS_CELL_KEYS.map((k) => buckets[k])
}

function hsHoursFromSlots(raw) {
  if (!raw || typeof raw !== 'object') return null
  const hours = new Array(24).fill(0)
  let any = false
  for (const [slot, count] of Object.entries(raw)) {
    const h = Number(slot)
    if (!Number.isInteger(h) || h < 0 || h > 23 || typeof count !== 'number' || !Number.isFinite(count) || count <= 0) continue
    hours[h] += count
    any = true
  }
  return any ? hours : null
}

function hsSlotsFromHours(hours) {
  if (!Array.isArray(hours)) return null
  const slots = {}
  let any = false
  for (let h = 0; h < 24; h += 1) {
    const c = Number(hours[h]) || 0
    if (c <= 0) continue
    slots[String(h)] = c
    any = true
  }
  return any ? slots : null
}

function hsDaysFromStored(raw) {
  const days = new Map()
  if (!raw || typeof raw !== 'object') return days
  for (const [day, val] of Object.entries(raw)) {
    if (!hsIsIsoDate(day) || !val || typeof val !== 'object') continue
    const buckets = hsEmptyBuckets()
    const models = new Map()
    if (val.m && typeof val.m === 'object') {
      for (const [route, cell] of Object.entries(val.m)) {
        const counts = hsBucketsFromCell(cell)
        if (counts === null) continue
        hsAddBuckets(buckets, counts, 1)
        if (route !== '') models.set(route, counts)
      }
    }
    const hours = hsHoursFromSlots(val.h)
    const empty = hours === null && HS_BUCKET_KEYS.every((k) => buckets[k] === 0) && buckets.calls === 0
    if (empty) continue
    if (models.size > 0) buckets.models = models
    if (hours !== null) buckets.hours = hours
    days.set(day, buckets)
  }
  return days
}

function hsDayToStored(buckets) {
  const rest = hsEmptyBuckets()
  hsAddBuckets(rest, buckets, 1)
  const routes = Object.create(null)
  if (buckets.models instanceof Map) {
    for (const [model, cell] of buckets.models) {
      routes[model] = hsCellFromBuckets(cell)
      hsAddBuckets(rest, cell, -1)
    }
  }
  if (HS_CELL_KEYS.some((k) => rest[k] !== 0)) routes[''] = hsCellFromBuckets(rest)
  const stored = { m: routes }
  const slots = hsSlotsFromHours(buckets.hours)
  if (slots !== null) stored.h = slots
  return stored
}

export function hsReadCacheFile(filePath) {
  if (!existsSync(filePath)) return { sessions: new Map(), mustWrite: true, writable: true }
  let parsed = null
  try {
    parsed = JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    try { renameSync(filePath, `${filePath}.corrupt-${Date.now()}`) } catch { /* ignore */ }
    return { sessions: new Map(), mustWrite: true, writable: true }
  }
  if (!parsed || typeof parsed !== 'object') return { sessions: new Map(), mustWrite: true, writable: true }
  if (parsed.version !== HS_CACHE_VERSION) return { sessions: new Map(), mustWrite: false, writable: false }
  const sessions = new Map()
  if (parsed.sessions && typeof parsed.sessions === 'object') {
    for (const [id, val] of Object.entries(parsed.sessions)) {
      if (!val || typeof val !== 'object') continue
      const days = hsDaysFromStored(val.days)
      if (Number.isFinite(val.size) && Number.isFinite(val.mtimeMs)) {
        sessions.set(id, { fingerprint: { size: Number(val.size), mtimeMs: Number(val.mtimeMs) }, days })
      } else if (days.size > 0) {
        sessions.set(id, { days })
      }
    }
  }
  return { sessions, mustWrite: false, writable: true }
}

export function hsWriteCacheFile(filePath, sessions) {
  const doc = { version: HS_CACHE_VERSION, computedAt: Date.now(), sessions: Object.create(null) }
  for (const [id, entry] of sessions) {
    const rec = {}
    if (entry.fingerprint) {
      rec.size = entry.fingerprint.size
      rec.mtimeMs = entry.fingerprint.mtimeMs
    }
    if (entry.days instanceof Map && entry.days.size > 0) {
      const days = Object.create(null)
      for (const [day, buckets] of entry.days) days[day] = hsDayToStored(buckets)
      rec.days = days
    }
    doc.sessions[id] = rec
  }
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmpPath = filePath + '.' + process.pid + '.' + randomBytes(4).toString('hex') + '.tmp'
  const payload = JSON.stringify(doc)
  try {
    writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 })
    try {
      renameSync(tmpPath, filePath)
    } catch {
      writeFileSync(filePath, payload, { encoding: 'utf8', mode: 0o600 })
      try { unlinkSync(tmpPath) } catch { /* ignore */ }
    }
  } catch {
    try { unlinkSync(tmpPath) } catch { /* ignore */ }
  }
}

function hsReadOptionalLedger(homeDir) {
  const file = join(homeDir, 'storages', 'cost-meter', 'ledger.json')
  if (!existsSync(file)) return null
  let parsed = null
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return null
  const rawDays = parsed.days
  if (!rawDays || typeof rawDays !== 'object' || Array.isArray(rawDays)) return null
  const days = new Map()
  for (const [day, bucket] of Object.entries(rawDays)) {
    if (!hsIsIsoDate(day) || !bucket || typeof bucket !== 'object') continue
    const clean = hsEmptyBuckets()
    hsAddBuckets(clean, bucket, 1)
    clean.sessionIds = Array.isArray(bucket.sessions)
      ? bucket.sessions
          .map((e) => (e && typeof e === 'object' && typeof e.id === 'string' ? hsEncodeSessionDir(e.id) : null))
          .filter((x) => x !== null)
      : []
    clean.sessions = clean.sessionIds.length
    if (bucket.byProviderModel && typeof bucket.byProviderModel === 'object' && !Array.isArray(bucket.byProviderModel)) {
      for (const [key, entry] of Object.entries(bucket.byProviderModel)) {
        if (!entry || typeof entry !== 'object') continue
        const model = key.slice(key.indexOf(':') + 1)
        if (model === '') continue
        if (clean.models === undefined) clean.models = new Map()
        let cell = clean.models.get(model)
        if (cell === undefined) {
          cell = hsEmptyBuckets()
          clean.models.set(model, cell)
        }
        hsAddBuckets(cell, entry, 1)
      }
    }
    days.set(day, clean)
  }
  return days.size > 0 ? days : null
}

async function hsNewestSessionLog(dir) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
  let best = null
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const m = HS_SESSION_LOG_RE.exec(entry.name)
    if (m === null) continue
    const version = Number(m[1] ?? 0)
    const compressed = /\.zstd$/i.test(entry.name)
    if (best === null || version > best.version || (version === best.version && Number(compressed) > Number(best.compressed))) {
      best = { name: entry.name, version, compressed }
    }
  }
  if (best === null) return null
  const full = join(dir, best.name)
  try {
    const info = await stat(full)
    return { path: full, size: info.size, mtimeMs: info.mtimeMs }
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
}

async function hsListSessionLogs(sessionsRoot) {
  const out = []
  if (!existsSync(sessionsRoot)) return out
  let projects
  try {
    projects = (await readdir(sessionsRoot, { withFileTypes: true })).filter((e) => e.isDirectory())
  } catch {
    return out
  }
  const candidates = []
  await Promise.all(projects.map(async (project) => {
    const projectDir = join(sessionsRoot, project.name)
    let dirs
    try {
      dirs = await readdir(projectDir, { withFileTypes: true })
    } catch {
      return
    }
    for (const d of dirs) {
      if (d.isDirectory()) candidates.push({ dir: join(projectDir, d.name), storedName: d.name })
    }
  }))
  for (let i = 0; i < candidates.length; i += HS_LIST_BATCH) {
    const batch = candidates.slice(i, i + HS_LIST_BATCH)
    const found = await Promise.all(batch.map(async ({ dir, storedName }) => {
      const log = await hsNewestSessionLog(dir)
      return log === null ? null : { id: hsDecodeSessionDir(storedName), storedName, ...log }
    }))
    for (const item of found) if (item !== null) out.push(item)
  }
  return out
}

function hsSafeService(ctx, key) {
  if (!ctx || typeof ctx.get !== 'function') return undefined
  try {
    return ctx.get(key)
  } catch {
    return undefined
  }
}

function hsLiveSessionOf(ctx, sessionId) {
  const sessions = hsSafeService(ctx, 'sessions')
  const live = sessions?.get?.(sessionId)
  return live && typeof live === 'object' ? live : null
}

async function hsReadSessionEvents(ctx, sessionId) {
  const query = hsSafeService(ctx, 'sessionQuery')
  if (!query || typeof query.observeSession !== 'function') return null
  try {
    const obs = await query.observeSession(sessionId, { projectionMode: 'none' })
    try {
      return Array.isArray(obs?.events) ? obs.events : null
    } finally {
      try {
        if (typeof obs?.dispose === 'function') obs.dispose()
        else if (obs && typeof obs[Symbol.dispose] === 'function') obs[Symbol.dispose]()
      } catch { /* ignore */ }
    }
  } catch (error) {
    const code = error?.code
    if (code === 'SESSION_QUERY_CORRUPT_SESSION' || code === 'SESSION_QUERY_SESSION_NOT_FOUND') return null
    throw error
  }
}

function hsHoursOfDays(days) {
  const hours = new Array(24).fill(0)
  for (const buckets of days.values()) {
    if (!Array.isArray(buckets.hours)) continue
    for (let h = 0; h < 24; h += 1) hours[h] += Number(buckets.hours[h]) || 0
  }
  return hours
}

function hsFilterSessionIds(days, excluded) {
  if (excluded.size === 0) return days
  return new Map([...days].map(([date, buckets]) => {
    if (!Array.isArray(buckets.sessionIds)) return [date, buckets]
    const sessionIds = buckets.sessionIds.filter((id) => !excluded.has(id))
    return [date, { ...buckets, sessions: sessionIds.length, sessionIds }]
  }))
}

function hsYieldTurn() {
  return new Promise((done) => setImmediate(done))
}

export function createHomeStatsCollector(ctx, options = {}) {
  const now = options.now ?? (() => Date.now())
  const readUsername = options.readUsername ?? hsReadOsUsername
  const slots = new Map()
  const liveCursors = new Map()
  let disposed = false
  let touched = false

  function normalizeScope(scope) {
    return scope === 'active' || scope === 'workspace' || scope === 'all' ? scope : 'active'
  }

  function slotFor(scope, workspaceId) {
    const key = scope === 'workspace' ? `${scope}:${workspaceId}` : scope
    let slot = slots.get(key)
    if (slot !== undefined) {
      slots.delete(key)
      slots.set(key, slot)
      return slot
    }
    while (slots.size >= HS_MAX_SLOTS) {
      const oldest = slots.keys().next().value
      if (oldest === undefined) break
      slots.delete(oldest)
    }
    slot = { state: null, pending: null, nextAt: 0 }
    slots.set(key, slot)
    return slot
  }

  async function computeLocal(homeDir, logs, ledgerDays, allowed, excluded, scope) {
    const cachePath = hsCachePathFor(homeDir)
    const record = options.persistCache === false ? { sessions: new Map(), mustWrite: false, writable: false } : hsReadCacheFile(cachePath)
    const sessions = new Map()
    let readCount = 0
    let failedCount = 0

    for (const log of logs) {
      if (disposed) break
      const stored = record.sessions.get(log.storedName)
      const fp = stored?.fingerprint
      if (stored !== undefined && fp !== undefined && fp.size === log.size && fp.mtimeMs === log.mtimeMs) {
        sessions.set(log.storedName, stored)
        continue
      }

      const live = hsLiveSessionOf(ctx, log.id)
      const liveSeq = typeof live?.seq === 'number' && Number.isFinite(live.seq) ? live.seq : null
      const cached = liveCursors.get(log.id)
      if (
        live !== null &&
        liveSeq !== null &&
        cached !== undefined &&
        cached.storedName === log.storedName &&
        cached.cursor.nextSeq !== null &&
        liveSeq >= cached.cursor.nextSeq &&
        typeof live.snapshotEvents === 'function'
      ) {
        if (liveSeq > cached.cursor.nextSeq) {
          hsAdvanceFold(cached.cursor, live.snapshotEvents(cached.cursor.nextSeq))
          cached.cursor.nextSeq = liveSeq
        }
        liveCursors.delete(log.id)
        liveCursors.set(log.id, cached)
        sessions.set(log.storedName, {
          fingerprint: { size: log.size, mtimeMs: log.mtimeMs },
          days: hsCloneDays(cached.cursor.days),
        })
        readCount += 1
        continue
      }

      let events = null
      try {
        events = await hsReadSessionEvents(ctx, log.id)
      } catch {
        failedCount += 1
        if (stored !== undefined) sessions.set(log.storedName, stored)
        continue
      }
      if (events === null) {
        failedCount += 1
        if (stored !== undefined) sessions.set(log.storedName, stored)
        continue
      }

      const cursor = hsCreateFoldCursor()
      hsAdvanceFold(cursor, events)
      if (live !== null && liveSeq !== null && cursor.nextSeq !== null) {
        liveCursors.delete(log.id)
        while (liveCursors.size >= HS_MAX_LIVE_CURSORS) {
          const oldKey = liveCursors.keys().next().value
          if (oldKey === undefined) break
          liveCursors.delete(oldKey)
        }
        liveCursors.set(log.id, { storedName: log.storedName, cursor })
      } else {
        liveCursors.delete(log.id)
      }

      sessions.set(log.storedName, {
        fingerprint: { size: log.size, mtimeMs: log.mtimeMs },
        days: hsCloneDays(cursor.days),
      })
      readCount += 1
      await hsYieldTurn()
    }

    for (const id of liveCursors.keys()) {
      if (hsLiveSessionOf(ctx, id) === null) liveCursors.delete(id)
    }
    for (const [id, stored] of record.sessions) {
      if (!sessions.has(id) && stored.days.size > 0) sessions.set(id, { days: stored.days })
    }

    if (!disposed && record.writable && (record.mustWrite || readCount > 0 || record.sessions.size !== sessions.size)) {
      hsWriteCacheFile(cachePath, sessions)
    }

    const scopedSessions = allowed === null ? sessions : new Map([...sessions].filter(([id]) => allowed.has(id)))
    const scopedLedger = scope === 'all' ? ledgerDays : null
    const merged = hsMergeLedgerAndFold(scopedLedger, scopedSessions)
    const source = scopedLedger === null ? 'local' : merged.folded ? 'cost-meter+local' : 'cost-meter'
    const scopedIds = new Set([...merged.sessionIds].filter((id) => !excluded.has(id)))
    const scopedDays = hsFilterSessionIds(merged.days, excluded)
    const summary = hsSummarizeDays(
      scopedDays,
      scopedIds.size,
      source,
      scopedDays.size === 0 ? undefined : hsHoursOfDays(scopedDays),
      { sessionIds: scopedIds },
    )
    const finalSessions = allowed === null ? summary.totals.sessions : Math.max(summary.totals.sessions, allowed.size)
    const shaped = { ...summary, totals: { ...summary.totals, sessions: finalSessions } }
    if (sessions.size === 0 && failedCount > 0 && logs.length > 0) {
      return { ...shaped, scope, unavailable: true, reason: 'session-query-unavailable' }
    }
    return { ...shaped, scope, read: readCount, failed: failedCount }
  }

  async function compute(publish, scope, workspaceId) {
    const homeDir = hsResolveDshHome(ctx, options)
    const logs = await hsListSessionLogs(resolve(join(homeDir, 'sessions')))
    const ledgerDays = hsReadOptionalLedger(homeDir)

    const persistence = hsSafeService(ctx, 'sessionPersistence')
    let persisted = []
    if (persistence && typeof persistence.list === 'function') {
      try {
        const list = await persistence.list()
        if (Array.isArray(list)) persisted = list
      } catch { /* ignore */ }
    }
    const originById = new Map()
    const excluded = new Set()
    const isSecondary = (origin) => origin === 'subagent' || origin === 'side'
    for (const entry of persisted) {
      const id = entry?.header?.id
      const origin = entry?.header?.origin
      if (typeof id === 'string') {
        originById.set(id, origin)
        if (isSecondary(origin)) excluded.add(id)
      }
    }
    const mainLogs = logs.filter((log) => {
      if (!isSecondary(originById.get(log.id))) return true
      excluded.add(log.storedName)
      return false
    })

    let allowed = null
    if (scope !== 'all') {
      const registry = hsSafeService(ctx, 'workspaceRegistry')
      const archived = new Set(Array.isArray(registry?.archivedSessionIds) ? registry.archivedSessionIds : [])
      let selected = mainLogs.filter((log) => log.storedName !== '' && !archived.has(log.id))
      if (scope === 'workspace') {
        const list = typeof registry?.list === 'function' ? registry.list() : []
        const ws = Array.isArray(list) ? list.find((item) => item?.id === workspaceId || item?.workspaceId === workspaceId) : undefined
        const members = new Set(Array.isArray(ws?.sessionIds) ? ws.sessionIds : [])
        selected = selected.filter((log) => members.has(log.id))
      }
      allowed = new Set(selected.map((log) => log.storedName))
    }

    if (scope === 'all' && ledgerDays !== null && ledgerDays.size > 0) {
      const ids = new Set()
      for (const buckets of ledgerDays.values()) {
        for (const id of buckets.sessionIds ?? []) if (!excluded.has(id)) ids.add(id)
      }
      publish({ ...hsSummarizeDays(hsFilterSessionIds(ledgerDays, excluded), ids.size, 'cost-meter'), scope })
    }

    return await computeLocal(homeDir, mainLogs, ledgerDays, allowed, excluded, scope)
  }

  function trigger(scope, workspaceId, force = false) {
    if (disposed) return null
    touched = true
    const slot = slotFor(scope, workspaceId)
    if (slot.pending !== null) return slot.pending
    if (!force && slot.state !== null && now() < slot.nextAt) return null
    slot.state = slot.state === null ? { value: null, computing: true, error: null } : { ...slot.state, computing: true }
    const started = now()
    const finish = () => {
      slot.pending = null
      const ended = now()
      slot.nextAt = ended + Math.max(HS_TTL_MS, (ended - started) * 2)
    }
    slot.pending = compute((partial) => {
      if (!disposed) slot.state = { value: partial, computing: true, error: null }
    }, scope, workspaceId).then(
      (value) => {
        finish()
        if (!disposed) slot.state = { value, computing: false, error: null }
        return value
      },
      (error) => {
        finish()
        if (!disposed) {
          slot.state = {
            value: slot.state?.value ?? null,
            computing: false,
            error: error instanceof Error ? error.message : String(error),
          }
        }
        return null
      },
    )
    return slot.pending
  }

  async function getStats(rawScope = 'active', rawWorkspaceId = '', optionsArg = {}) {
    const scope = normalizeScope(rawScope)
    const workspaceId = typeof rawWorkspaceId === 'string' ? rawWorkspaceId.trim() : ''
    const force = optionsArg?.force === true
    const waitMs = typeof optionsArg?.waitMs === 'number' ? optionsArg.waitMs : 2500
    const pending = trigger(scope, workspaceId, force)
    const slot = slotFor(scope, workspaceId)
    if (pending !== null && (slot.state?.value === null || force) && waitMs > 0) {
      let timer = null
      try {
        await Promise.race([
          pending,
          new Promise((done) => {
            timer = setTimeout(done, waitMs)
            if (typeof timer?.unref === 'function') timer.unref()
          }),
        ])
      } finally {
        if (timer !== null) clearTimeout(timer)
      }
    }
    const state = slot.state
    return {
      username: readUsername(),
      scope,
      workspaceId,
      computing: state?.computing === true,
      value: state?.value ?? null,
      error: state?.error ?? null,
    }
  }

  function invalidate() {
    if (!touched) return
    for (const slot of slots.values()) slot.nextAt = 0
  }

  function dispose() {
    disposed = true
    liveCursors.clear()
    slots.clear()
  }

  return { getStats, invalidate, dispose }
}
