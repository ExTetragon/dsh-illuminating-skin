// Host-side source registry, provider catalog/ref discovery, credential lookup
// (platform credentials + llm-pi-ai logins + DeepSeek account + env/file fallback),
// and deduplicated target resolution. Secrets NEVER leave the Host process.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  USAGE_DEFAULT_CONFIG,
  ubAsRecord,
  ubNormalizeUsageConfig,
  ubOriginOf,
  ubResolveProvider,
  ubTargetKey,
} from '../shared/usage-core.js'
import { sourceAntigravity } from './source-antigravity.js'
import { sourceCcSwitch } from './source-ccswitch.js'
import {
  SourceError,
  parseDeepSeekAccountBalance,
  sourceDeepSeek,
  sourceKimi,
  sourceMiniMax,
  sourceOpenAI,
  sourceOpenCode,
  sourceRouterHub,
  sourceSub2Api,
  sourceZai,
} from './usage-sources.js'

export const HOST_ALL_SOURCES = Object.freeze([
  sourceDeepSeek,
  sourceZai,
  sourceKimi,
  sourceMiniMax,
  sourceRouterHub,
  sourceOpenCode,
  sourceSub2Api,
  sourceOpenAI,
  sourceCcSwitch,
  sourceAntigravity,
])

export function findHostSource(id) {
  return HOST_ALL_SOURCES.find((source) => source.id === id)
}

export function toHostSourceCatalog(sources = HOST_ALL_SOURCES) {
  return sources.map((source) => ({
    id: source.id,
    displayName: source.displayName,
    modes: [...source.modes],
    requiresBaseUrl: source.requiresBaseUrl === true,
    ...(source.perProviderKey === true ? { perProviderKey: true } : {}),
    defaultBaseUrl: Object.fromEntries(
      source.modes.flatMap((mode) => {
        const url = source.defaultBaseUrl(mode)
        return url === undefined ? [] : [[mode, url]]
      }),
    ),
    credentialRefs: Object.fromEntries(source.modes.map((mode) => [mode, [...source.credentialRefs(mode)]])),
    ...(source.unavailable === undefined ? {} : { unavailable: source.unavailable }),
  }))
}

const UCRED_HOST_CATALOG = toHostSourceCatalog(HOST_ALL_SOURCES)

// Built-in pi-ai route defaults (when DSH Models settings only wrote `{ apiKeyEnv }`).
const UCRED_KNOWN_PI_AI_ROUTES = Object.freeze({
  'kimi-coding': { baseUrl: 'https://api.kimi.com/coding/v1', env: ['KIMI_API_KEY'] },
  moonshotai: { baseUrl: 'https://api.moonshot.ai/v1', env: ['MOONSHOT_API_KEY'] },
  'moonshotai-cn': { baseUrl: 'https://api.moonshot.cn/v1', env: ['MOONSHOT_API_KEY'] },
  minimax: { baseUrl: 'https://api.minimax.io/anthropic', env: ['MINIMAX_API_KEY'] },
  'minimax-cn': { baseUrl: 'https://api.minimaxi.com/anthropic', env: ['MINIMAX_CN_API_KEY'] },
  zai: { baseUrl: 'https://api.z.ai/api/coding/paas/v4', env: ['ZAI_API_KEY'] },
  'zai-coding-cn': { baseUrl: 'https://open.bigmodel.cn/api/coding/paas/v4', env: ['ZAI_CODING_CN_API_KEY'] },
})

export function collectProviderCatalog(configurable) {
  const catalog = { ...UCRED_KNOWN_PI_AI_ROUTES }
  if (!Array.isArray(configurable)) return catalog
  for (const raw of configurable) {
    const entry = ubAsRecord(raw)
    if (entry === undefined) continue
    const provider = typeof entry.provider === 'string' ? entry.provider.trim() : ''
    if (!provider) continue
    const previous = catalog[provider]
    const baseUrl = typeof entry.defaultBaseURL === 'string' && entry.defaultBaseURL.trim() !== ''
      ? entry.defaultBaseURL.trim()
      : previous?.baseUrl
    const nativeAuth = ubAsRecord(entry.nativeAuth)
    const env = Array.isArray(nativeAuth?.env)
      ? [...new Set(nativeAuth.env.filter((r) => typeof r === 'string' && r.trim() !== '').map((r) => r.trim()))]
      : [...(previous?.env ?? [])]
    catalog[provider] = {
      ...(baseUrl === undefined ? {} : { baseUrl }),
      ...(env.length === 0 ? {} : { env }),
    }
  }
  return catalog
}

export function deriveProviderKeyRef(provider) {
  return String(provider || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_') + '_API_KEY'
}

function ucredIsOfficialSourceOrigin(sourceId, baseUrl) {
  const origin = ubOriginOf(baseUrl)
  if (origin === undefined) return false
  const source = UCRED_HOST_CATALOG.find((c) => c.id === sourceId)
  if (source === undefined) return false
  try {
    const url = new URL(origin)
    if (url.protocol !== 'https:') return false
    if (Object.values(source.defaultBaseUrl).some((c) => ubOriginOf(c) === origin)) return true
    const host = url.hostname
    if (sourceId === 'kimi') return /(^|\.)(api\.kimi\.(com|ai)|api\.moonshot\.(cn|ai))$/.test(host)
    if (sourceId === 'minimax') return /(^|\.)(api\.minimax\.(cn|io)|api\.minimaxi\.com)$/.test(host)
    if (sourceId === 'zai') return host === 'api.z.ai' || host === 'open.bigmodel.cn'
  } catch {
    return false
  }
  return false
}

function ucredAllowsCatalogFallback(sourceId, declaredBaseUrl, catalogEntry) {
  if (declaredBaseUrl === undefined) return true
  const declaredOrigin = ubOriginOf(declaredBaseUrl)
  if (declaredOrigin === undefined) return false
  const catalogOrigin = ubOriginOf(catalogEntry.baseUrl)
  if (catalogOrigin !== undefined && declaredOrigin === catalogOrigin) return true
  if (catalogEntry.baseUrl !== undefined && !ucredIsOfficialSourceOrigin(sourceId, catalogEntry.baseUrl)) return false
  return ucredIsOfficialSourceOrigin(sourceId, declaredBaseUrl)
}

function ucredUniqueRefs(refs) {
  const out = []
  for (const ref of refs) {
    const trimmed = typeof ref === 'string' ? ref.trim() : ''
    if (trimmed !== '' && !out.includes(trimmed)) out.push(trimmed)
  }
  return out
}

export function providerCredentialRefs(input) {
  if (input.mode === 'account' || input.mode === 'oauth' || input.provider === undefined) return []
  const config = input.config ?? USAGE_DEFAULT_CONFIG
  const providers = ubAsRecord(ubAsRecord(input.piAiSettings)?.providers)
  const profile = ubAsRecord(providers?.[input.provider])
  const catalogEntry = input.catalog?.[input.provider]

  if (profile === undefined) {
    if (input.sourceId === 'deepseek' && (input.provider === 'deepseek' || input.provider === 'deepseek-official')) {
      if (input.baseUrl !== undefined && ubOriginOf(input.baseUrl) !== 'https://api.deepseek.com') return []
      const ref = ubAsRecord(input.deepseekSettings)?.apiKeyEnv
      return typeof ref === 'string' && ref.trim() !== '' ? [ref.trim()] : []
    }
    if (catalogEntry === undefined) return []
    const resolution = ubResolveProvider({ provider: input.provider, endpointHint: catalogEntry.baseUrl, config, catalog: UCRED_HOST_CATALOG })
    if (resolution.sourceId !== input.sourceId || resolution.mode === null) return []
    if (input.mode !== undefined && resolution.mode !== input.mode) return []
    if (input.baseUrl !== undefined) {
      if (catalogEntry.baseUrl === undefined) {
        if (!ucredIsOfficialSourceOrigin(input.sourceId, input.baseUrl)) return []
      } else if (ubOriginOf(input.baseUrl) !== ubOriginOf(catalogEntry.baseUrl)) {
        return []
      }
    }
    return ucredUniqueRefs([deriveProviderKeyRef(input.provider), ...(catalogEntry.env ?? [])])
  }

  const declaredBaseUrl = typeof profile.baseURL === 'string' && profile.baseURL.trim() !== '' ? profile.baseURL.trim() : undefined
  const effectiveBaseUrl = declaredBaseUrl ?? catalogEntry?.baseUrl
  const resolution = ubResolveProvider({ provider: input.provider, endpointHint: effectiveBaseUrl, config, catalog: UCRED_HOST_CATALOG })
  if (resolution.sourceId !== input.sourceId || resolution.mode === null) return []
  if (input.mode !== undefined && resolution.mode !== input.mode) return []
  if (input.baseUrl !== undefined) {
    if (effectiveBaseUrl === undefined) {
      if (!ucredIsOfficialSourceOrigin(input.sourceId, input.baseUrl)) return []
    } else if (ubOriginOf(input.baseUrl) !== ubOriginOf(effectiveBaseUrl)) {
      return []
    }
  }

  if (typeof profile.apiKeyEnv === 'string' && profile.apiKeyEnv.trim() !== '') return [profile.apiKeyEnv.trim()]
  if (catalogEntry !== undefined && ucredAllowsCatalogFallback(input.sourceId, declaredBaseUrl, catalogEntry)) {
    return ucredUniqueRefs([deriveProviderKeyRef(input.provider), ...(catalogEntry.env ?? [])])
  }
  return []
}

export function providerEndpointHints(piAiSettings, catalog, activeProviders) {
  const providers = ubAsRecord(ubAsRecord(piAiSettings)?.providers)
  const hints = {}
  if (catalog !== undefined) {
    const ids = new Set([...Object.keys(providers ?? {}), ...(activeProviders ?? [])])
    for (const providerId of ids) {
      const baseUrl = catalog[providerId]?.baseUrl
      if (typeof baseUrl === 'string' && baseUrl.trim() !== '') hints[providerId] = baseUrl.trim()
    }
  }
  if (providers === undefined) return hints
  for (const [providerId, raw] of Object.entries(providers)) {
    const profile = ubAsRecord(raw)
    if (typeof profile?.baseURL === 'string' && profile.baseURL.trim() !== '') {
      hints[providerId] = profile.baseURL.trim()
    }
  }
  return hints
}

// --- DeepSeek Account Service ---

function ucredClientMetadata() {
  let version = ''
  try {
    version = createRequire(import.meta.url)('@deepseek-ai/dsh-llm/package.json').version
  } catch {}
  return {
    version,
    locale: Intl.DateTimeFormat().resolvedOptions().locale,
    timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
  }
}

export async function resolveDeepSeekAccountCredential(account) {
  if (typeof account?.getPlatformSession !== 'function' || typeof account.getBalance !== 'function') return undefined
  try {
    const session = await account.getPlatformSession()
    if (session === null || typeof session?.token !== 'string' || session.token.trim() === '') return undefined
    return {
      apiKey: '',
      ref: 'deepseek-account',
      origin: 'account',
      identity: createHash('sha256').update(JSON.stringify([session.origin, session.token])).digest('hex'),
    }
  } catch {
    return undefined
  }
}

export async function describeDeepSeekAccount(account) {
  return {
    candidates: [],
    configured: (await resolveDeepSeekAccountCredential(account)) !== undefined,
    ref: 'deepseek-account',
    source: 'account',
  }
}

export async function readDeepSeekAccountBalance(account, credential, invalidate) {
  const matches = async () => (await resolveDeepSeekAccountCredential(account))?.identity === credential.identity
  if (account === undefined || !(await matches())) {
    invalidate()
    throw new SourceError('config', 'DeepSeek account changed; sign in through Harness account settings')
  }
  let payload
  try {
    payload = await account.getBalance(ucredClientMetadata())
  } catch {
    if (!(await matches())) invalidate()
    throw new SourceError('http', 'Harness account balance is temporarily unavailable')
  }
  if (!(await matches())) {
    invalidate()
    throw new SourceError('config', 'DeepSeek account changed; sign in through Harness account settings')
  }
  if (payload === null) throw new SourceError('auth', 'DeepSeek account balance requires a valid Harness login')
  return parseDeepSeekAccountBalance(payload)
}

// --- DSH `llm-pi-ai/<provider>` Login Lookup ---

const UCRED_PROVIDER_ID_RE = /^[a-z][a-z0-9-]*$/

export function createProviderLoginLookup(getCredentials, now = () => Date.now()) {
  const readRecord = async (provider) => {
    if (!UCRED_PROVIDER_ID_RE.test(provider)) return undefined
    try {
      const store = getCredentials()
      if (typeof store?.readRecord !== 'function') return undefined
      return ubAsRecord(await store.readRecord('llm-pi-ai/' + provider))
    } catch {
      return undefined
    }
  }

  const accessToken = (record) => {
    if (record?.kind === 'api-key') {
      const token = typeof record.key === 'string' && record.key.trim() !== '' ? record.key.trim() : undefined
      return token === undefined ? undefined : { token, source: 'login' }
    }
    if (record?.kind === 'grant') {
      const payload = ubAsRecord(record.payload)
      if (payload?.type !== 'oauth') return undefined
      const token = typeof payload.access === 'string' && payload.access.trim() !== '' ? payload.access.trim() : undefined
      if (token === undefined) return undefined
      const expires = typeof payload.expires === 'number' && Number.isFinite(payload.expires) ? payload.expires : undefined
      if (expires !== undefined && expires <= now()) return undefined
      return { token, source: 'oauth' }
    }
    return undefined
  }

  return {
    async resolve(provider) {
      if (!UCRED_PROVIDER_ID_RE.test(provider)) return undefined
      const hit = accessToken(await readRecord(provider))
      return hit === undefined ? undefined : { apiKey: hit.token, ref: 'llm-pi-ai/' + provider, origin: hit.source }
    },
    async describe(provider) {
      if (!UCRED_PROVIDER_ID_RE.test(provider)) return undefined
      const record = await readRecord(provider)
      const hit = accessToken(record)
      if (hit !== undefined) return { ref: 'llm-pi-ai/' + provider, configured: true, source: hit.source }
      const payload = ubAsRecord(record?.payload)
      if (record?.kind === 'grant' && payload?.type === 'oauth' && typeof payload.access === 'string' && payload.access.trim() !== '') {
        return { ref: 'llm-pi-ai/' + provider, configured: false, source: 'oauth (expired)' }
      }
      return undefined
    },
  }
}

// --- Direct Env / `.credentials.yaml` Fallback ---

export function refFromCredentialsDocument(text, ref) {
  const lines = String(text || '').split(/\r?\n/)
  let inRefs = false
  for (const line of lines) {
    if (/^[A-Za-z_][A-Za-z0-9_]*:/.test(line)) {
      inRefs = line.startsWith('refs:')
      continue
    }
    if (!inRefs) continue
    const match = /^\s+([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/.exec(line)
    if (match === null || match[1] !== ref) continue
    const raw = (match[2] ?? '').trim()
    if (raw === '' || raw === 'null' || raw === '~') return undefined
    const unquoted = /^(['"])(.*)\1$/.exec(raw)
    return unquoted === null ? raw : (unquoted[2] ?? '')
  }
  return undefined
}

export function withCredentialFallback(platform, deps = {}) {
  const environment = deps.environment ?? process.env
  const home = process.env.DSH_HOME && process.env.DSH_HOME.trim() !== '' ? process.env.DSH_HOME.trim() : join(homedir(), '.dsh')
  const filePath = deps.credentialsPath ?? join(home, '.credentials.yaml')

  const fromEnv = (ref) => {
    const val = environment[ref]
    return typeof val === 'string' && val.trim() !== '' ? { value: val, source: 'env (direct)' } : undefined
  }
  const fromFile = (ref) => {
    try {
      const val = refFromCredentialsDocument(readFileSync(filePath, 'utf8'), ref)
      return val === undefined ? undefined : { value: val, source: 'file (direct)' }
    } catch {
      return undefined
    }
  }

  return {
    async resolve(ref) {
      const hit = await platform.resolve(ref)
      if (hit !== undefined) return hit
      return fromEnv(ref) ?? fromFile(ref)
    },
    async describe(ref) {
      const described = await platform.describe(ref)
      if (described.configured) return described
      const fallback = fromEnv(ref) ?? fromFile(ref)
      if (fallback === undefined) return described
      return { configured: true, source: fallback.source }
    },
  }
}

// --- Credential Resolution & Description ---

function ucredCleanRef(ref) {
  if (typeof ref !== 'string') return undefined
  const trimmed = ref.trim()
  return trimmed === '' ? undefined : trimmed
}

export function orderedCredentialRefs(source, mode, options = {}) {
  const ordered = []
  const pool = [
    ucredCleanRef(options.overrideRef),
    ...(options.preferredRefs ?? []),
    ...(options.allowDefaultRefs === false ? [] : source.credentialRefs(mode)),
  ]
  for (const candidate of pool) {
    const ref = ucredCleanRef(candidate)
    if (ref !== undefined && !ordered.includes(ref)) ordered.push(ref)
  }
  return ordered
}

export async function resolveApiKey(source, mode, options, lookup) {
  const ownerRefs = orderedCredentialRefs(source, mode, { ...options, allowDefaultRefs: false })
  for (const ref of ownerRefs) {
    const resolved = await lookup.resolve(ref)
    if (resolved !== undefined && resolved.value.trim() !== '') {
      return { apiKey: resolved.value, ref, origin: resolved.source }
    }
  }
  if (options.loginProvider !== undefined && options.loginLookup !== undefined) {
    const login = await options.loginLookup.resolve(options.loginProvider)
    if (login !== undefined) return login
  }
  if (options.allowDefaultRefs !== false) {
    for (const ref of source.credentialRefs(mode)) {
      if (ownerRefs.includes(ref)) continue
      const resolved = await lookup.resolve(ref)
      if (resolved !== undefined && resolved.value.trim() !== '') {
        return { apiKey: resolved.value, ref, origin: resolved.source }
      }
    }
  }
  return undefined
}

export async function describeCredentials(source, mode, options, lookup) {
  const candidates = []
  let resolvedRef
  let resolvedSource

  const accept = (candidate) => {
    if (candidates.some((c) => c.ref === candidate.ref)) return
    candidates.push(candidate)
    if (candidate.configured && resolvedRef === undefined) {
      resolvedRef = candidate.ref
      resolvedSource = candidate.source
    }
  }

  const ownerRefs = orderedCredentialRefs(source, mode, { ...options, allowDefaultRefs: false })
  const defaultRefs = options.allowDefaultRefs === false
    ? []
    : source.credentialRefs(mode).filter((r) => !ownerRefs.includes(r))

  const describeRef = async (ref) => {
    const d = await lookup.describe(ref)
    accept({ ref, configured: Boolean(d.configured), ...(d.source === undefined ? {} : { source: d.source }) })
  }

  for (const ref of ownerRefs) await describeRef(ref)
  if (options.loginProvider !== undefined && options.loginLookup !== undefined) {
    const login = await options.loginLookup.describe(options.loginProvider)
    if (login !== undefined) accept(login)
  }
  for (const ref of defaultRefs) await describeRef(ref)

  return {
    candidates,
    configured: resolvedRef !== undefined,
    ...(resolvedRef === undefined ? {} : { ref: resolvedRef }),
    ...(resolvedSource === undefined ? {} : { source: resolvedSource }),
  }
}

// --- Deduplicated Target Resolution ---

export function resolveUsageTargets(rawConfig, options = {}) {
  const config = ubNormalizeUsageConfig(rawConfig)
  const sources = options.sources ?? HOST_ALL_SOURCES
  const catalog = toHostSourceCatalog(sources)
  const targets = []
  const seen = new Set()

  const live = options.providers === undefined ? undefined : new Set(options.providers)
  const pollable = (provider) => live === undefined || live.has(provider)

  const providers = new Set()
  for (const p of Object.keys(config.providers)) {
    if (pollable(p)) providers.add(p)
  }
  for (const p of options.providers ?? []) providers.add(p)

  for (const provider of providers) {
    const resolution = ubResolveProvider({
      provider,
      config,
      catalog,
      ...(options.endpointHints?.[provider] === undefined ? {} : { endpointHint: options.endpointHints[provider] }),
    })
    if (resolution.sourceId === null || resolution.mode === null) continue
    const source = sources.find((c) => c.id === resolution.sourceId)
    if (source === undefined || !source.modes.includes(resolution.mode)) continue
    // OpenAI OAuth reads run through dsh-codex-subscription's client RPC channel, not Host polling.
    if (resolution.sourceId === 'openai' && resolution.mode === 'oauth') continue
    const key = ubTargetKey(resolution.sourceId, resolution.mode, source.perProviderKey === true ? provider : undefined)
    if (seen.has(key)) continue
    seen.add(key)
    targets.push({
      key,
      sourceId: resolution.sourceId,
      provider,
      mode: resolution.mode,
      ...(resolution.baseUrl === undefined ? {} : { baseUrl: resolution.baseUrl }),
      ...(resolution.baseUrlPinned === true ? { baseUrlPinned: true } : {}),
      ...(resolution.apiKeyRef === undefined ? {} : { apiKeyRef: resolution.apiKeyRef }),
      ...(resolution.ccswitchProviderId === undefined ? {} : { ccswitchProviderId: resolution.ccswitchProviderId }),
    })
  }

  return targets
}
