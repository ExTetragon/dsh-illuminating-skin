// dsh-illuminating-skin — HOST entry point & zero-dependency `/api/illuminating-usage/*` RPC.
// Registers authenticated DSH Connection HTTP RPC routes (`connection.fetch.register`),
// manages atomic `$DSH_HOME/state/illuminating-skin/usage-config.json` persistence,
// and coordinates Host-only balance/quota polling with zero external npm dependencies.
import { ubAsRecord, ubNormalizeUsageConfig, ubOriginOf } from '../shared/usage-core.js'
import { createHomeStatsCollector } from './home-stats.js'
import { readAntigravityUsage, resolveAgyExecutable } from './source-antigravity.js'
import {
  executeCcSwitchUsageScript,
  loadCcSwitchProviders,
  resolveCcSwitchSelection,
  toCcSwitchProviderSummaries,
} from './source-ccswitch.js'
import {
  defaultUsageConfigPath,
  patchUsageConfig,
  readUsageConfigFile,
  writeUsageConfigFile,
} from './usage-config-store.js'
import {
  HOST_ALL_SOURCES,
  collectProviderCatalog,
  createProviderLoginLookup,
  describeCredentials,
  describeDeepSeekAccount,
  findHostSource,
  providerCredentialRefs,
  providerEndpointHints,
  readDeepSeekAccountBalance,
  resolveApiKey,
  resolveDeepSeekAccountCredential,
  resolveUsageTargets,
  toHostSourceCatalog,
  withCredentialFallback,
} from './usage-credentials.js'
import { createTargetReader } from './usage-sources.js'
import { UsageStateStore } from './usage-store.js'

export const name = 'illuminating-skin'
/** Never stall profile boot; services like `connection`, `llm`, `credentials` are resolved lazily. */
export const inject = []

export const USAGE_RPC_NAMESPACE = 'illuminating-usage'
export const USAGE_RPC_ENDPOINTS = Object.freeze(['getState', 'saveConfig', 'describeCredentials', 'getHomeStats'])

const URPC_VOLATILE_WRITE = Symbol.for('cosmokit.volatile.write')

function urpcPlainConfig(value) {
  if (value !== null && typeof value === 'object' && URPC_VOLATILE_WRITE in value && typeof value.get === 'function') {
    return urpcPlainConfig(value.get())
  }
  if (Array.isArray(value)) return value.map((item) => urpcPlainConfig(item))
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, urpcPlainConfig(v)]))
  }
  return value
}

function urpcReadNamespace(ctx, namespace) {
  const editor = ctx && typeof ctx.get === 'function' ? ctx.get('configEditor') : undefined
  if (typeof editor?.entries !== 'function') return undefined
  try {
    const entry = editor.entries().find((c) => c?.options?.id === namespace)
    return entry?.fiber?.config === undefined ? undefined : urpcPlainConfig(entry.fiber.config)
  } catch {
    return undefined
  }
}

function urpcCreateCredentialLookup(ctx, fallback = {}) {
  const platform = {
    async resolve(ref) {
      try {
        const provider = ctx && typeof ctx.get === 'function' ? ctx.get('credentials') : undefined
        if (provider === undefined || typeof provider.resolve !== 'function') return undefined
        return await provider.resolve(ref)
      } catch {
        return undefined
      }
    },
    async describe(ref) {
      try {
        const provider = ctx && typeof ctx.get === 'function' ? ctx.get('credentials') : undefined
        if (provider === undefined || typeof provider.describe !== 'function') return { configured: false }
        return await provider.describe(ref)
      } catch {
        return { configured: false }
      }
    },
  }
  return fallback === false ? platform : withCredentialFallback(platform, fallback)
}

function urpcParseRequestEnvelope(body, expectedMethod) {
  const rec = ubAsRecord(body)
  if (rec === undefined) return undefined
  if (rec.type !== 'client-request') return undefined
  if (typeof rec.rpcId !== 'string' || rec.rpcId.length === 0) return undefined
  if (rec.method !== expectedMethod) return undefined
  return { rpcId: rec.rpcId, payload: rec.payload }
}

/** Register exact `/api/illuminating-usage/*` POST endpoints on DSH's authenticated Connection bridge. */
export function registerUsageTransport(connection, handler) {
  if (typeof connection?.fetch?.register !== 'function') return () => {}
  const disposers = []
  try {
    for (const endpoint of USAGE_RPC_ENDPOINTS) {
      const method = USAGE_RPC_NAMESPACE + '/' + endpoint
      disposers.push(connection.fetch.register({
        path: '/api/' + method,
        methods: ['POST'],
        requestBody: 'buffered',
        async fetch(request) {
          const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
          if (contentType !== 'application/json') {
            return new Response('content type must be application/json', { status: 415 })
          }
          let body
          try {
            body = await request.json()
          } catch {
            return new Response('invalid JSON', { status: 400 })
          }
          const envelope = urpcParseRequestEnvelope(body, method)
          if (envelope === undefined) return new Response('invalid RPC envelope', { status: 400 })

          let result
          try {
            if (request.signal?.aborted) {
              result = { ok: false, error: { code: 'aborted', message: 'Request aborted', details: {} } }
            } else {
              result = await handler(endpoint, envelope.payload, request.signal)
            }
          } catch {
            result = { ok: false, error: { code: 'internal', message: 'Usage request failed', details: {} } }
          }
          return Response.json({
            type: 'server-response',
            rpcId: envelope.rpcId,
            result,
          })
        },
      }))
    }
  } catch (error) {
    for (const dispose of disposers.reverse()) {
      try { dispose() } catch {}
    }
    throw error
  }
  return () => {
    for (const dispose of disposers.reverse()) {
      try { dispose() } catch {}
    }
  }
}

function urpcCreateClock(now) {
  return {
    now,
    after(ms, fn) {
      const id = setTimeout(fn, ms)
      if (typeof id?.unref === 'function') id.unref()
      return () => clearTimeout(id)
    },
    every(ms, fn) {
      const id = setInterval(fn, ms)
      if (typeof id?.unref === 'function') id.unref()
      return () => clearInterval(id)
    },
  }
}

/** Wire the complete Host usage subsystem; exported for direct unit testing with mock contexts. */
export function createIlluminatingHostUsage(ctx, deps = {}) {
  const now = deps.now ?? (() => Date.now())
  const fetchImpl = deps.fetch ?? globalThis.fetch
  const catalog = toHostSourceCatalog(HOST_ALL_SOURCES)
  const lookup = urpcCreateCredentialLookup(ctx, deps.credentialFallback ?? {})
  const loginLookup = createProviderLoginLookup(() => (ctx && typeof ctx.get === 'function' ? ctx.get('credentials') : undefined), now)
  const configPath = deps.configPath ?? defaultUsageConfigPath()
  const persistConfig = deps.persist !== false

  let config = deps.initialConfig !== undefined
    ? ubNormalizeUsageConfig(deps.initialConfig)
    : (persistConfig ? readUsageConfigFile(configPath) : ubNormalizeUsageConfig({}))

  const providerCatalog = () => {
    try {
      const llm = ctx && typeof ctx.get === 'function' ? ctx.get('llm') : undefined
      return collectProviderCatalog(typeof llm?.listConfigurableProviders === 'function' ? llm.listConfigurableProviders() : undefined)
    } catch {
      return collectProviderCatalog()
    }
  }

  const providerFacts = () => {
    let ids
    try {
      const llm = ctx && typeof ctx.get === 'function' ? ctx.get('llm') : undefined
      if (typeof llm?.listProviders === 'function') {
        ids = []
        for (const p of llm.listProviders()) {
          if (typeof p?.id === 'string' && p.id !== '') ids.push(p.id)
        }
      }
    } catch {
      ids = undefined
    }
    return { ids, hints: providerEndpointHints(urpcReadNamespace(ctx, 'llm-pi-ai'), providerCatalog(), ids) }
  }

  const targets = () => {
    const { ids, hints } = providerFacts()
    const piAiSettings = urpcReadNamespace(ctx, 'llm-pi-ai')
    const providerRoutes = providerCatalog()
    return resolveUsageTargets(config, { providers: ids, endpointHints: hints }).map((target) => ({
      ...target,
      preferredRefs: providerCredentialRefs({
        sourceId: target.sourceId,
        provider: target.provider,
        baseUrl: target.baseUrl,
        mode: target.mode,
        config,
        deepseekSettings: urpcReadNamespace(ctx, 'llm-deepseek') ?? urpcReadNamespace(ctx, 'llm-deepseek-api-key'),
        piAiSettings,
        catalog: providerRoutes,
      }),
    }))
  }

  const hasExplicitCredentialRef = (target) => {
    if (target.apiKeyRef !== undefined) return true
    if (target.provider === undefined) return false
    const profile = ubAsRecord(ubAsRecord(urpcReadNamespace(ctx, 'llm-pi-ai'))?.providers)?.[target.provider]
    const declared = ubAsRecord(profile)?.apiKeyEnv
    return typeof declared === 'string' && declared.trim() !== ''
  }

  const optionsFor = (target) => {
    const overrideRef = target.apiKeyRef
    const source = findHostSource(target.sourceId)
    const origin = ubOriginOf(target.baseUrl)
    const defaultOrigins = source === undefined ? [] : [
      ubOriginOf(source.defaultBaseUrl(target.mode)),
      ...(source.fallbackRequests ? source.fallbackRequests({ mode: target.mode, apiKey: '' }) : []).map((r) => ubOriginOf(r.url)),
      ...(source.id === 'minimax' ? ['https://api.minimaxi.com'] : []),
    ]
    const officialOrigin = target.baseUrl === undefined || (origin !== undefined && defaultOrigins.includes(origin))
    return {
      ...(overrideRef === undefined ? {} : { overrideRef }),
      preferredRefs: target.preferredRefs ?? [],
      allowDefaultRefs: (target.preferredRefs?.length ?? 0) === 0 && officialOrigin,
      ...(target.mode !== 'account' && target.provider !== undefined && officialOrigin && !hasExplicitCredentialRef(target)
        ? { loginProvider: target.provider, loginLookup }
        : {}),
    }
  }

  const account = () => (ctx && typeof ctx.get === 'function' ? ctx.get('deepseekAccount') : undefined)

  const ccswitchOptions = () => {
    if (deps.ccswitch === false) return undefined
    if (deps.ccswitch === undefined && deps.credentialFallback === false) return undefined
    const configuredDbPath = config.sources.ccswitch?.dbPath
    return {
      ...(deps.ccswitch ?? {}),
      ...(configuredDbPath === undefined ? {} : { dbPath: configuredDbPath }),
    }
  }

  const antigravityOptions = () => {
    if (deps.antigravity === false) return undefined
    if (deps.antigravity === undefined && deps.credentialFallback === false) return undefined
    const configuredAgyPath = config.sources.antigravity?.agyPath
    return {
      ...(deps.antigravity ?? {}),
      ...(configuredAgyPath === undefined ? {} : { agyPath: configuredAgyPath }),
    }
  }

  const resolveTargetDshApiKey = async (target) => {
    const source = findHostSource(target.sourceId)
    if (source === undefined) return undefined
    const resolved = await resolveApiKey(source, target.mode, optionsFor(target), lookup)
    return resolved?.apiKey
  }

  const httpReader = createTargetReader({ fetch: fetchImpl, now })

  const homeStats = createHomeStatsCollector(ctx, deps.homeStats)
  const store = new UsageStateStore({
    clock: urpcCreateClock(now),
    isEnabled: () => config.enabled,
    policy: () => config.refresh,
    targets,
    findSource: findHostSource,
    credentials: {
      async resolve(target) {
        if (target.sourceId === 'deepseek' && target.mode === 'account') {
          return resolveDeepSeekAccountCredential(account())
        }
        if (target.sourceId === 'antigravity') {
          const readerOpts = antigravityOptions()
          if (readerOpts === undefined) return undefined
          const executable = resolveAgyExecutable(readerOpts)
          if (executable === undefined) return undefined
          return { apiKey: '', ref: 'agy', origin: 'antigravity-cli', identity: executable }
        }
        if (target.sourceId === 'ccswitch') {
          const readerOpts = ccswitchOptions()
          if (readerOpts === undefined) return undefined
          const fallbackApiKey = await resolveTargetDshApiKey(target)
          const selection = await resolveCcSwitchSelection({
            providerId: target.provider,
            ccswitchProviderId: target.ccswitchProviderId,
            baseUrl: target.baseUrl,
            apiKey: fallbackApiKey,
            readerOptions: readerOpts,
          })
          if (selection === undefined) return undefined
          return {
            apiKey: fallbackApiKey ?? '',
            ref: 'ccswitch:' + selection.record.id,
            origin: 'ccswitch',
            identity: selection.identity,
            ...(target.baseUrl === undefined ? {} : { baseUrl: target.baseUrl }),
            ...(target.baseUrlPinned === true ? { baseUrlPinned: true } : {}),
          }
        }
        const source = findHostSource(target.sourceId)
        if (source === undefined) return undefined
        const resolved = await resolveApiKey(source, target.mode, optionsFor(target), lookup)
        if (resolved === undefined) return undefined
        if (target.baseUrl === undefined) return resolved
        return {
          ...resolved,
          baseUrl: target.baseUrl,
          ...(target.baseUrlPinned === true ? { baseUrlPinned: true } : {}),
        }
      },
    },
    async read(target, credential, source, signal) {
      if (target.sourceId === 'deepseek' && target.mode === 'account') {
        return readDeepSeekAccountBalance(account(), credential, () => store.clear(target.key))
      }
      if (target.sourceId === 'antigravity') {
        const readerOpts = antigravityOptions()
        if (readerOpts === undefined) throw new Error('Antigravity CLI lookup is disabled')
        return readAntigravityUsage({ ...readerOpts, ...(signal === undefined ? {} : { signal }) })
      }
      if (target.sourceId === 'ccswitch') {
        const readerOpts = ccswitchOptions()
        if (readerOpts === undefined) throw new Error('CCSwitch database lookup is disabled')
        const selection = await resolveCcSwitchSelection({
          providerId: target.provider,
          ccswitchProviderId: target.ccswitchProviderId,
          baseUrl: target.baseUrl,
          apiKey: credential.apiKey === '' ? undefined : credential.apiKey,
          readerOptions: readerOpts,
        })
        if (selection === undefined) {
          store.clear(target.key)
          throw new Error('CCSwitch provider is no longer available')
        }
        if (credential.ref !== 'ccswitch:' + selection.record.id) {
          store.clear(target.key)
          throw new Error('CCSwitch active provider changed; refreshing')
        }
        return executeCcSwitchUsageScript({
          record: selection.record,
          fallbackBaseUrl: target.baseUrl,
          fallbackApiKey: credential.apiKey === '' ? undefined : credential.apiKey,
          fetch: fetchImpl,
          signal,
        })
      }
      return httpReader(target, credential, source, signal)
    },
  })

  const sanitizedEndpointHints = () => Object.fromEntries(
    Object.entries(providerFacts().hints).flatMap(([provider, endpoint]) => {
      const origin = ubOriginOf(endpoint)
      return origin === undefined ? [] : [[provider, origin]]
    }),
  )

  const readCcSwitchSummaries = async () => {
    const readerOpts = ccswitchOptions()
    if (readerOpts === undefined) return undefined
    const loaded = await loadCcSwitchProviders(readerOpts).catch(() => undefined)
    if (!loaded || loaded.providers.length === 0) return undefined
    return toCcSwitchProviderSummaries(loaded.providers)
  }

  const describeTarget = async (target) => {
    if (target.sourceId === 'deepseek' && target.mode === 'account') return describeDeepSeekAccount(account())
    if (target.sourceId === 'antigravity') {
      const readerOpts = antigravityOptions()
      if (readerOpts === undefined) return { candidates: [], configured: false, source: 'agy-cli' }
      const executable = resolveAgyExecutable(readerOpts)
      return {
        candidates: [],
        configured: executable !== undefined,
        ...(executable === undefined ? {} : { ref: 'agy' }),
        source: 'agy-cli',
      }
    }
    if (target.sourceId === 'ccswitch') {
      const readerOpts = ccswitchOptions()
      if (readerOpts === undefined) return { candidates: [], configured: false, source: 'ccswitch' }
      const fallbackApiKey = await resolveTargetDshApiKey(target)
      const selection = await resolveCcSwitchSelection({
        providerId: target.provider,
        ccswitchProviderId: target.ccswitchProviderId,
        baseUrl: target.baseUrl,
        apiKey: fallbackApiKey,
        readerOptions: readerOpts,
      }).catch(() => undefined)
      return {
        candidates: [],
        configured: selection?.record.usageScript?.enabled === true,
        ...(selection === undefined ? {} : { ref: selection.record.name }),
        source: 'ccswitch',
      }
    }
    const source = findHostSource(target.sourceId)
    if (source === undefined) return { candidates: [], configured: false }
    return describeCredentials(source, target.mode, optionsFor(target), lookup)
  }

  const buildView = async (force) => {
    const { ids } = providerFacts()
    if (!config.enabled) {
      return {
        enabled: false,
        config,
        sources: catalog,
        providers: ids ?? [],
        snapshots: {},
        endpointHints: sanitizedEndpointHints(),
        checkedAt: now(),
      }
    }
    const refreshOpts = force === true ? { force: true } : { onlyIfMissing: true }
    await Promise.allSettled(targets().map((target) => store.refresh(target.key, refreshOpts)))
    const ccswitchProviders = await readCcSwitchSummaries()
    return {
      enabled: true,
      config,
      sources: catalog,
      providers: ids ?? [],
      snapshots: store.snapshots(),
      endpointHints: sanitizedEndpointHints(),
      ...(ccswitchProviders === undefined ? {} : { ccswitchProviders }),
      checkedAt: now(),
    }
  }

  const rpcHandler = async (endpoint, payload) => {
    const input = ubAsRecord(payload) ?? {}
    if (endpoint === 'getState') {
      return { ok: true, value: await buildView(input.force === true) }
    }
    if (endpoint === 'saveConfig') {
      const next = input.config !== undefined
        ? ubNormalizeUsageConfig(input.config)
        : patchUsageConfig(config, input.patch)
      try {
        config = persistConfig ? writeUsageConfigFile(configPath, next) : next
      } catch (error) {
        return {
          ok: false,
          error: {
            code: 'persist-failed',
            message: error instanceof Error ? error.message : 'Failed to save usage configuration',
            details: {},
          },
        }
      }
      store.reconfigure()
      const { ids } = providerFacts()
      return {
        ok: true,
        value: {
          enabled: config.enabled,
          config,
          sources: catalog,
          providers: ids ?? [],
          snapshots: store.snapshots(),
          endpointHints: sanitizedEndpointHints(),
          checkedAt: now(),
        },
      }
    }
    if (endpoint === 'describeCredentials') {
      const credentials = {}
      if (config.enabled) {
        for (const target of targets()) {
          credentials[target.key] = await describeTarget(target)
        }
      }
      const ccswitchProviders = await readCcSwitchSummaries()
      return {
        ok: true,
        value: {
          credentials,
          ...(ccswitchProviders === undefined ? {} : { ccswitchProviders }),
        },
      }
    }
    if (endpoint === 'getHomeStats') {
      const scope = typeof input.scope === 'string' ? input.scope : 'active'
      const workspaceId = typeof input.workspaceId === 'string' ? input.workspaceId : ''
      const value = await homeStats.getStats(scope, workspaceId, { force: input.force === true })
      return { ok: true, value }
    }
    return { ok: false, error: { code: 'not-found', message: 'Unknown usage endpoint: ' + endpoint, details: {} } }
  }

  if (ctx && typeof ctx.on === 'function') {
    ctx.on('deepseek-account/signed-out', () => store.clear('deepseek:account'))
    ctx.on('session/event', (...args) => {
      if (args[1] && typeof args[1] === 'object' && args[1].type === 'turn/end') {
        store.onTurnEnd()
        homeStats.invalidate()
      }
    })
  }
  if (ctx && typeof ctx.effect === 'function') {
    ctx.effect(() => {
      const stopUsage = store.start()
      return () => {
        stopUsage()
        homeStats.dispose()
      }
    }, 'illuminating-skin: usage refresh scheduling')
  } else {
    store.start()
  }

  if (ctx && typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (connCtx) => {
      const conn = connCtx?.connection ?? (typeof connCtx?.get === 'function' ? connCtx.get('connection') : undefined)
      if (typeof connCtx?.effect === 'function') {
        connCtx.effect(() => registerUsageTransport(conn, rpcHandler), 'illuminating-skin: usage RPC transport')
        return
      }
      return registerUsageTransport(conn, rpcHandler)
    })
  }

  return {
    store,
    homeStats,
    rpcHandler,
    getConfig: () => config,
    dispose: () => {
      store.stop()
      homeStats.dispose()
    },
  }
}

export function apply(ctx) {
  createIlluminatingHostUsage(ctx)
}
