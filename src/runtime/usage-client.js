// Independent browser-side usage client store.
// Communicates directly with our own Host `/api/illuminating-usage/*` endpoints
// via DSH's authenticated `connection.rpc.call('/api', ...)`, plus read-only
// client bridges for `dsh-codex-subscription` (OpenAI OAuth quota) and DS-Bot
// group chat suppression. Zero dependency on `dsh-usage-state`.
import { USAGE_DEFAULT_CONFIG, ubAsRecord, ubNormalizeUsageConfig } from '../shared/usage-core.js'

export const UC_RPC_PATH = '/api'
export const UC_RPC_NAMESPACE = 'illuminating-usage'

const UC_CODEX_STATUS_METHOD = 'codex-subscription/status'
const UC_CODEX_USAGE_METHOD = 'codex-subscription/usage'
const UC_DS_BOT_RPC_METHOD = 'dsBot/call'
const UC_CLIENT_FRESH_MS = 15000
const UC_ACTIVE_POLL_MS = 60000
const UC_OAUTH_FRESH_MS = 60000
const UC_ROSTER_MIN_MS = 15000

const UC_CODEX_WINDOW_RANK = Object.freeze({ '5h': 0, '1d': 1, '7d': 2, '30d': 3 })
const UC_CODEX_PLAN_LABELS = Object.freeze({
  free: 'ChatGPT Free',
  plus: 'ChatGPT Plus',
  pro: 'ChatGPT Pro',
  team: 'ChatGPT Team',
  enterprise: 'ChatGPT Enterprise',
  edu: 'ChatGPT Edu',
})

function ucClampPercent(value) {
  if (!Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10))
}

function ucWindowIdFromSeconds(seconds) {
  if (seconds === 18000) return '5h'
  if (seconds === 86400) return '1d'
  if (seconds === 604800) return '7d'
  if (seconds === 2592000) return '30d'
  if (seconds >= 86400 && seconds % 86400 === 0) return (seconds / 86400) + 'd'
  if (seconds >= 3600 && seconds % 3600 === 0) return (seconds / 3600) + 'h'
  if (seconds >= 3600) return Math.round(seconds / 3600) + 'h'
  return Math.max(1, Math.round(seconds / 60)) + 'm'
}

function ucNormalizeResetMs(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined
  return value > 0xe8d4a51000 ? Math.round(value) : Math.round(value * 1000)
}

export function ucNormalizeCodexUsage(payload, nowMs = Date.now()) {
  const root = ubAsRecord(payload)
  if (root === undefined) {
    return {
      sourceId: 'openai',
      mode: 'oauth',
      balances: [],
      windows: [],
      fetchedAt: nowMs,
      error: { kind: 'parse', detail: 'Invalid Codex subscription usage response' },
    }
  }
  const rateLimits = Array.isArray(root.rateLimits) ? root.rateLimits : []
  const primary =
    rateLimits.find((e) => ubAsRecord(e)?.id === 'codex') ??
    rateLimits.find((e) => Array.isArray(ubAsRecord(e)?.windows) && ubAsRecord(e).windows.length > 0)
  const primaryRec = ubAsRecord(primary)
  const windowsMap = new Map()
  const rawWindows = Array.isArray(primaryRec?.windows) ? primaryRec.windows : []
  for (const raw of rawWindows) {
    const item = ubAsRecord(raw)
    if (item === undefined) continue
    if (typeof item.usedPercent !== 'number' || !Number.isFinite(item.usedPercent)) continue
    if (typeof item.windowSeconds !== 'number' || !Number.isFinite(item.windowSeconds) || item.windowSeconds <= 0) continue
    const id = ucWindowIdFromSeconds(item.windowSeconds)
    if (windowsMap.has(id)) continue
    const resetsAt = ucNormalizeResetMs(item.resetsAt)
    windowsMap.set(id, {
      id,
      usedPercent: ucClampPercent(item.usedPercent),
      ...(resetsAt === undefined ? {} : { resetsAt }),
    })
  }
  const windows = [...windowsMap.values()].sort((a, b) => (UC_CODEX_WINDOW_RANK[a.id] ?? 99) - (UC_CODEX_WINDOW_RANK[b.id] ?? 99))

  const balances = []
  const credits = ubAsRecord(root.credits)
  if (credits !== undefined && credits.unlimited === false && credits.balance !== undefined) {
    const parsed = typeof credits.balance === 'number' ? credits.balance : Number(String(credits.balance).trim())
    if (Number.isFinite(parsed) && parsed >= 0) {
      balances.push({ amount: parsed, currency: 'USD', label: 'Credits' })
    }
  }

  const fetchedAt = typeof root.fetchedAt === 'number' && Number.isFinite(root.fetchedAt) && root.fetchedAt > 0
    ? root.fetchedAt
    : nowMs

  const rawPlan = typeof root.planType === 'string' && root.planType.trim() ? root.planType.trim().toLowerCase() : ''
  const accountLabel = rawPlan
    ? (UC_CODEX_PLAN_LABELS[rawPlan] ?? ('ChatGPT ' + rawPlan[0].toUpperCase() + rawPlan.slice(1)))
    : 'ChatGPT'

  if (windows.length === 0 && balances.length === 0) {
    return {
      sourceId: 'openai',
      mode: 'oauth',
      balances: [],
      windows: [],
      accountLabel,
      fetchedAt,
      error: { kind: 'parse', detail: 'Codex subscription response contains no usable quota window' },
    }
  }
  return { sourceId: 'openai', mode: 'oauth', balances, windows, accountLabel, fetchedAt }
}

function ucClassifyCodexError(message) {
  if (/not signed in/i.test(message)) return { kind: 'config', detail: message }
  if (/renewed|expired|unauthorized|sign-in/i.test(message)) return { kind: 'auth', detail: message }
  if (/404|not found|unknown method|unregistered/i.test(message)) {
    return { kind: 'config', detail: 'dsh-codex-subscription plugin is not active' }
  }
  return { kind: 'http', detail: message }
}

async function ucReadCodexOAuth(rpc, options = {}) {
  const now = options.now ?? (() => Date.now())
  const makeErr = (error, configured, ref, accountKey) => ({
    snapshot: { sourceId: 'openai', mode: 'oauth', balances: [], windows: [], fetchedAt: now(), error },
    credential: { candidates: [], configured, ...(ref ? { ref } : {}), source: 'codex-subscription' },
    ...(accountKey ? { accountKey } : {}),
  })
  if (!rpc || typeof rpc.call !== 'function') {
    return makeErr({ kind: 'config', detail: 'DSH connection RPC is unavailable' }, false)
  }

  let statusRes
  try {
    statusRes = await rpc.call(UC_RPC_PATH, UC_CODEX_STATUS_METHOD, {}, options.signal)
  } catch (error) {
    return makeErr(ucClassifyCodexError(error instanceof Error ? error.message : String(error)), false)
  }
  const statusEnv = ubAsRecord(statusRes)
  if (statusEnv?.ok !== true) {
    const msg = typeof ubAsRecord(statusEnv?.error)?.message === 'string' ? ubAsRecord(statusEnv.error).message : 'dsh-codex-subscription status unavailable'
    return makeErr(ucClassifyCodexError(msg), false)
  }
  const statusVal = ubAsRecord(statusEnv.value) ?? {}
  if (statusVal.authenticated !== true) {
    return makeErr({ kind: 'config', detail: 'ChatGPT subscription is not signed in' }, false)
  }

  const accounts = Array.isArray(statusVal.accounts) ? statusVal.accounts : []
  const active = accounts.map(ubAsRecord).find((a) => a?.active === true)
  const ref = (typeof active?.email === 'string' && active.email) ||
    (typeof active?.label === 'string' && active.label) ||
    (typeof statusVal.email === 'string' && statusVal.email) ||
    undefined
  const accountKey = (typeof active?.id === 'string' && active.id) || ref

  let usageRes
  try {
    usageRes = await rpc.call(UC_RPC_PATH, UC_CODEX_USAGE_METHOD, { force: options.force === true }, options.signal)
  } catch (error) {
    return makeErr(ucClassifyCodexError(error instanceof Error ? error.message : String(error)), true, ref, accountKey)
  }
  const usageEnv = ubAsRecord(usageRes)
  if (usageEnv?.ok !== true) {
    const msg = typeof ubAsRecord(usageEnv?.error)?.message === 'string' ? ubAsRecord(usageEnv.error).message : 'Could not read ChatGPT usage'
    return makeErr(ucClassifyCodexError(msg), true, ref, accountKey)
  }
  return {
    snapshot: ucNormalizeCodexUsage(usageEnv.value, now()),
    credential: { candidates: [], configured: true, ...(ref ? { ref } : {}), source: 'codex-subscription' },
    ...(accountKey ? { accountKey } : {}),
  }
}

export function ucExtractDsBotGroupIds(value) {
  const root = ubAsRecord(value) ?? {}
  const revision = typeof root.revision === 'number' && Number.isFinite(root.revision) ? root.revision : undefined
  const liveKey = typeof root.liveKey === 'string' && root.liveKey !== '' ? root.liveKey : undefined
  const unchanged = root.unchanged === true
  const groupSessionIds = new Set()
  const addId = (v) => { if (typeof v === 'string' && v !== '') groupSessionIds.add(v) }
  const addList = (arr) => { if (Array.isArray(arr)) { for (const x of arr) addId(x) } }
  if (Array.isArray(root.rooms)) {
    for (const rawRoom of root.rooms) {
      const room = ubAsRecord(rawRoom)
      if (room === undefined) continue
      addId(room.id)
      addId(room.sessionId)
      addList(room.ownParts)
      addList(room.parts)
    }
  }
  return { revision, liveKey, unchanged, groupSessionIds }
}

async function ucFetchDsBotRoster(fetchImpl, rpc, cursor, signal) {
  const payload = { avatars: 'ref' }
  if (cursor.since !== undefined) payload.since = cursor.since
  if (cursor.live !== undefined) payload.live = cursor.live

  const parseEnvelope = (envelope) => {
    const root = ubAsRecord(envelope)
    if (root?.ok !== true) return { kind: 'error' }
    const parsed = ucExtractDsBotGroupIds(root.value)
    if (parsed.unchanged) return { kind: 'unchanged', revision: parsed.revision, liveKey: parsed.liveKey }
    return { kind: 'ok', revision: parsed.revision, liveKey: parsed.liveKey, groupSessionIds: parsed.groupSessionIds }
  }

  const viaRpc = async () => {
    if (!rpc || typeof rpc.call !== 'function') return { kind: 'unavailable' }
    try {
      const env = await rpc.call(UC_RPC_PATH, UC_DS_BOT_RPC_METHOD, { endpoint: 'state', payload }, signal)
      const root = ubAsRecord(env)
      if (root?.ok === true) return parseEnvelope(env)
      const msg = typeof ubAsRecord(root?.error)?.message === 'string' ? ubAsRecord(root.error).message : ''
      if (/404|not found|unknown method|unregistered/i.test(msg)) return { kind: 'unavailable' }
      return { kind: 'error' }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      if (/404|not found|unknown method|unregistered/i.test(msg)) return { kind: 'unavailable' }
      return { kind: 'error' }
    }
  }

  if (typeof fetchImpl !== 'function') return viaRpc()
  const post = (route) => fetchImpl(route, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: 'state', payload }),
    ...(signal ? { signal } : {}),
  })

  let response
  try {
    response = await post('api/bot')
  } catch {
    return viaRpc()
  }
  if (response.status === 404 || response.status === 405) {
    const pathname = typeof window !== 'undefined' && window.location ? String(window.location.pathname || '/') : '/'
    if (pathname !== '/' && pathname.lastIndexOf('/') > 0) {
      try {
        const rootResp = await post('/api/bot')
        if (rootResp.ok) response = rootResp
      } catch {}
    }
  }
  if (response.status === 404 || response.status === 405) return viaRpc()
  if (!response.ok) return { kind: 'error' }
  try {
    return parseEnvelope(await response.json())
  } catch {
    return { kind: 'error' }
  }
}

function ucSetsEqual(a, b) {
  if (a.size !== b.size) return false
  for (const item of a) {
    if (!b.has(item)) return false
  }
  return true
}

function ucResolveRpc(ctx, overrideRpc, injectedRpc) {
  if (overrideRpc && typeof overrideRpc.call === 'function') return overrideRpc
  if (injectedRpc && typeof injectedRpc.call === 'function') return injectedRpc
  if (!ctx) return undefined
  try {
    const conn = typeof ctx.get === 'function' ? ctx.get('connection') : ctx.connection
    return typeof conn?.rpc?.call === 'function' ? conn.rpc : undefined
  } catch {
    return undefined
  }
}

export function createUsageClientStore(ctx, deps = {}) {
  const now = deps.now ?? (() => Date.now())
  const fetchImpl = deps.fetch ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined)
  const listeners = new Set()
  const enabledListeners = new Set()
  const lifetime = new AbortController()
  let pollTimer = null
  let disposed = false
  let injectedRpc
  let offConnectionInject = null
  let wantedLoadBeforeRpc = false
  let inflightState = null
  let inflightOAuth = null
  let inflightCreds = null
  let inflightRoster = null
  let lastStateFetchAt = 0
  let lastOAuthFetchAt = 0
  let lastOAuthAccountKey
  let oauthSnapshot
  let oauthCredential
  let rosterUnavailable = false
  let lastRosterFetchAt = 0
  let rosterCursor = {}

  let state = {
    status: 'idle',
    enabled: USAGE_DEFAULT_CONFIG.enabled,
    config: USAGE_DEFAULT_CONFIG,
    catalog: [],
    providers: [],
    snapshots: {},
    endpointHints: {},
    ccswitchProviders: [],
    credentials: {},
    groupSessionIds: new Set(),
    checkedAt: undefined,
    error: undefined,
    saving: false,
    saveError: undefined,
  }

  function emit(patch) {
    if (disposed) return
    const prevEnabled = state.enabled
    state = { ...state, ...patch }
    for (const fn of [...listeners]) {
      try { fn() } catch {}
    }
    if (state.enabled !== prevEnabled) {
      for (const fn of [...enabledListeners]) {
        try { fn() } catch {}
      }
    }
  }

  function mergeSnapshots(hostSnapshots) {
    const merged = { ...(hostSnapshots || {}) }
    if (state.enabled && oauthSnapshot !== undefined) merged['openai:oauth'] = oauthSnapshot
    return merged
  }

  function mergeCredentials(hostCreds) {
    const merged = { ...(hostCreds || {}) }
    if (state.enabled && oauthCredential !== undefined) merged['openai:oauth'] = oauthCredential
    return merged
  }

  function startActivePoll() {
    if (pollTimer !== null || disposed || listeners.size === 0) return
    pollTimer = setInterval(() => {
      if (disposed || listeners.size === 0 || !state.enabled) return
      void refresh(false)
    }, UC_ACTIVE_POLL_MS)
  }

  function stopActivePoll() {
    if (pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  async function callHost(endpoint, payload) {
    const rpc = ucResolveRpc(ctx, deps.rpc, injectedRpc)
    if (!rpc) {
      wantedLoadBeforeRpc = true
      return { ok: false, error: { message: 'DSH connection RPC is unavailable' } }
    }
    try {
      const res = await rpc.call(UC_RPC_PATH, UC_RPC_NAMESPACE + '/' + endpoint, payload ?? {}, lifetime.signal)
      const rec = ubAsRecord(res)
      if (rec?.ok === true) return { ok: true, value: rec.value }
      const msg = typeof ubAsRecord(rec?.error)?.message === 'string' ? ubAsRecord(rec.error).message : 'Usage RPC failed'
      return { ok: false, error: { message: msg } }
    } catch (error) {
      return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
    }
  }

  async function refreshOAuth(force = false) {
    if (disposed || !state.enabled) return
    if (!force && oauthSnapshot !== undefined && oauthSnapshot.error === undefined && now() - lastOAuthFetchAt < UC_OAUTH_FRESH_MS) {
      return
    }
    if (inflightOAuth) return inflightOAuth
    const rpc = ucResolveRpc(ctx, deps.rpc, injectedRpc)
    inflightOAuth = (async () => {
      const res = await ucReadCodexOAuth(rpc, { force, now, signal: lifetime.signal })
      if (disposed) return
      const accountChanged = res.accountKey !== undefined && lastOAuthAccountKey !== undefined && res.accountKey !== lastOAuthAccountKey
      if (res.accountKey !== undefined) lastOAuthAccountKey = res.accountKey
      else if (!res.credential.configured) lastOAuthAccountKey = undefined

      if (res.snapshot.error !== undefined && oauthSnapshot !== undefined && oauthSnapshot.error === undefined && !accountChanged && res.credential.configured) {
        oauthSnapshot = { ...oauthSnapshot, stale: true, error: res.snapshot.error }
      } else {
        oauthSnapshot = res.snapshot
      }
      oauthCredential = res.credential
      if (res.snapshot.error === undefined) lastOAuthFetchAt = now()
      emit({
        snapshots: mergeSnapshots(state.snapshots),
        credentials: mergeCredentials(state.credentials),
      })
    })().finally(() => {
      inflightOAuth = null
    })
    return inflightOAuth
  }

  async function refresh(force = false) {
    if (disposed) return
    if (!force && state.status === 'ready' && now() - lastStateFetchAt < UC_CLIENT_FRESH_MS) return
    if (inflightState) return inflightState
    if (state.status === 'idle') emit({ status: 'loading', error: undefined })

    inflightState = (async () => {
      const res = await callHost('getState', { force: force === true })
      if (disposed) return
      if (!res.ok) {
        emit({ status: 'error', error: res.error.message })
        return
      }
      const val = ubAsRecord(res.value) ?? {}
      const cfg = ubNormalizeUsageConfig(val.config)
      const enabled = typeof val.enabled === 'boolean' ? val.enabled : cfg.enabled
      lastStateFetchAt = now()
      if (!enabled) {
        oauthSnapshot = undefined
        oauthCredential = undefined
      }
      const nextSnapshots = enabled ? { ...(ubAsRecord(val.snapshots) ?? {}) } : {}
      if (enabled && oauthSnapshot !== undefined) nextSnapshots['openai:oauth'] = oauthSnapshot

      emit({
        status: 'ready',
        enabled,
        config: cfg,
        catalog: Array.isArray(val.sources) ? val.sources : state.catalog,
        providers: Array.isArray(val.providers) ? val.providers : state.providers,
        snapshots: nextSnapshots,
        endpointHints: ubAsRecord(val.endpointHints) ?? {},
        ccswitchProviders: Array.isArray(val.ccswitchProviders) ? val.ccswitchProviders : state.ccswitchProviders,
        checkedAt: typeof val.checkedAt === 'number' ? val.checkedAt : now(),
        error: undefined,
      })
      if (force && enabled && (oauthSnapshot !== undefined || (Array.isArray(val.providers) && val.providers.some((p) => /^openai[-_]?codex$/i.test(p))))) {
        await refreshOAuth(true)
      }
    })().finally(() => {
      inflightState = null
    })
    return inflightState
  }

  async function refreshCredentials() {
    if (disposed) return
    if (inflightCreds) return inflightCreds
    inflightCreds = (async () => {
      const res = await callHost('describeCredentials', {})
      if (disposed || !res.ok) return
      const val = ubAsRecord(res.value) ?? {}
      const hostCreds = ubAsRecord(val.credentials) ?? {}
      emit({
        credentials: mergeCredentials(hostCreds),
        ...(Array.isArray(val.ccswitchProviders) ? { ccswitchProviders: val.ccswitchProviders } : {}),
      })
      if (state.enabled && state.providers.some((p) => /^openai[-_]?codex$/i.test(p))) {
        await refreshOAuth(false)
      }
    })().finally(() => {
      inflightCreds = null
    })
    return inflightCreds
  }

  async function saveConfig(patchOrFull, options = {}) {
    if (disposed) return { ok: false, error: 'disposed' }
    emit({ saving: true, saveError: undefined })
    const payload = options.replace === true ? { config: patchOrFull } : { patch: patchOrFull }
    const res = await callHost('saveConfig', payload)
    if (disposed) return { ok: false, error: 'disposed' }
    if (!res.ok) {
      emit({ saving: false, saveError: res.error.message })
      return { ok: false, error: res.error.message }
    }
    const val = ubAsRecord(res.value) ?? {}
    const cfg = ubNormalizeUsageConfig(val.config)
    const enabled = typeof val.enabled === 'boolean' ? val.enabled : cfg.enabled
    if (!enabled) {
      oauthSnapshot = undefined
      oauthCredential = undefined
    }
    const nextSnapshots = enabled ? { ...(ubAsRecord(val.snapshots) ?? {}) } : {}
    if (enabled && oauthSnapshot !== undefined) nextSnapshots['openai:oauth'] = oauthSnapshot
    lastStateFetchAt = 0
    emit({
      status: 'ready',
      enabled,
      config: cfg,
      catalog: Array.isArray(val.sources) ? val.sources : state.catalog,
      providers: Array.isArray(val.providers) ? val.providers : state.providers,
      snapshots: nextSnapshots,
      endpointHints: ubAsRecord(val.endpointHints) ?? state.endpointHints,
      checkedAt: typeof val.checkedAt === 'number' ? val.checkedAt : now(),
      saving: false,
      saveError: undefined,
    })
    if (enabled) {
      void refresh(true)
      void refreshCredentials()
    }
    return { ok: true, config: cfg }
  }

  function ensureLoaded() {
    if (disposed) return
    if (state.status === 'idle' || now() - lastStateFetchAt >= UC_CLIENT_FRESH_MS) {
      void refresh(false)
    }
  }

  function ensureOAuth() {
    if (disposed || !state.enabled) return
    void refreshOAuth(false)
  }

  function ensureSessionContext(sessionId) {
    if (disposed || !sessionId || rosterUnavailable) return
    if (inflightRoster || now() - lastRosterFetchAt < UC_ROSTER_MIN_MS) return
    const rpc = ucResolveRpc(ctx, deps.rpc, injectedRpc)
    inflightRoster = (async () => {
      const res = await ucFetchDsBotRoster(fetchImpl, rpc, rosterCursor, lifetime.signal)
      if (disposed) return
      lastRosterFetchAt = now()
      if (res.kind === 'unavailable') {
        rosterUnavailable = true
        return
      }
      if (res.kind === 'unchanged') {
        rosterCursor = { since: res.revision ?? rosterCursor.since, live: res.liveKey ?? rosterCursor.live }
        return
      }
      if (res.kind === 'ok') {
        rosterCursor = { since: res.revision, live: res.liveKey }
        if (!ucSetsEqual(state.groupSessionIds, res.groupSessionIds)) {
          emit({ groupSessionIds: res.groupSessionIds })
        }
      }
    })().finally(() => {
      inflightRoster = null
    })
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {}
    listeners.add(fn)
    startActivePoll()
    return () => {
      listeners.delete(fn)
      if (listeners.size === 0) stopActivePoll()
    }
  }

  function subscribeEnabled(fn) {
    if (typeof fn !== 'function') return () => {}
    enabledListeners.add(fn)
    return () => {
      enabledListeners.delete(fn)
    }
  }

  if (!deps.rpc && ctx && typeof ctx.inject === 'function') {
    try {
      offConnectionInject = ctx.inject(['connection'], (scope) => {
        const conn = scope?.connection ?? (typeof scope?.get === 'function' ? scope.get('connection') : undefined)
        const rpc = conn && typeof conn.rpc?.call === 'function' ? conn.rpc : undefined
        injectedRpc = rpc
        if (rpc && !disposed && (wantedLoadBeforeRpc || state.status === 'error') && (listeners.size > 0 || enabledListeners.size > 0)) {
          wantedLoadBeforeRpc = false
          void refresh(false)
        }
        return () => {
          if (injectedRpc === rpc) injectedRpc = undefined
        }
      })
    } catch {}
  }

  function dispose() {
    disposed = true
    stopActivePoll()
    lifetime.abort()
    listeners.clear()
    enabledListeners.clear()
    if (offConnectionInject) {
      try {
        if (typeof offConnectionInject.dispose === 'function') offConnectionInject.dispose()
        else if (typeof offConnectionInject === 'function') offConnectionInject()
      } catch {}
      offConnectionInject = null
    }
    injectedRpc = undefined
  }

  return {
    getSnapshot: () => state,
    getEnabled: () => state.enabled,
    subscribe,
    subscribeEnabled,
    ensureLoaded,
    ensureOAuth,
    ensureSessionContext,
    refresh,
    refreshCredentials,
    saveConfig,
    dispose,
  }
}
