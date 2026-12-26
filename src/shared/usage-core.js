// Shared pure-JS usage configuration, provider resolution, and formatting primitives.
// Included in BOTH Host (lib/index.js) and Client (lib/client.js) by scripts/build.mjs.
// Must remain 100% pure JS with zero Node or browser runtime imports.

export const USAGE_VALID_MODES = Object.freeze(['api', 'account', 'coding-plan', 'oauth'])
export const USAGE_PROVIDER_MODES = Object.freeze(['api', 'account', 'coding-plan', 'oauth', 'hidden', 'auto'])

export const UB_DEFAULT_DISPLAY = Object.freeze({
  thresholdWarnPercent: 80,
  thresholdCriticalPercent: 95,
  showRemaining: true,
})

export const USAGE_DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  providers: Object.freeze({}),
  sources: Object.freeze({}),
  refresh: Object.freeze({
    intervalMinutes: 5,
    turnEndDelayMs: 2000,
    minIntervalSeconds: 60,
  }),
  display: UB_DEFAULT_DISPLAY,
})

const UB_CURRENCY_SYMBOLS = Object.freeze({ CNY: '¥', USD: '$' })
const UB_AGY_3P_RE = /(?:^|[-_/\s])(?:claude|opus|sonnet|haiku|gpt|o[134])(?:$|[-_/\s\d.])/i
const UB_CREDENTIAL_REF_RE = /^[A-Za-z_][A-Za-z0-9_]*$/

const UB_PROVIDER_HINTS = [
  { sourceId: 'sub2api', pattern: /sub-?2-?api/ },
  { sourceId: 'routerhub', pattern: /routerhub/ },
  { sourceId: 'zai', pattern: /(zai|zhipu|bigmodel|glm)/ },
  { sourceId: 'kimi', pattern: /(kimi|moonshot)/ },
  { sourceId: 'minimax', pattern: /minimax/ },
  { sourceId: 'opencode', pattern: /opencode/ },
  { sourceId: 'deepseek', pattern: /deepseek/ },
]

const UB_HOST_HINTS = [
  { sourceId: 'deepseek', pattern: /(^|\.)api\.deepseek\.com$/ },
  { sourceId: 'zai', pattern: /(^|\.)(api\.z\.ai|open\.bigmodel\.cn|bigmodel\.cn)$/ },
  { sourceId: 'kimi', pattern: /(^|\.)(api\.kimi\.(com|ai)|api\.moonshot\.(cn|ai)|moonshot\.cn)$/ },
  { sourceId: 'minimax', pattern: /(^|\.)(minimax\.(cn|io)|minimaxi\.com)$/ },
  { sourceId: 'routerhub', pattern: /(^|\.)routerhub\.si$/ },
  { sourceId: 'opencode', pattern: /(^|\.)opencode\.ai$/ },
  { sourceId: 'sub2api', pattern: /(^|\.)(sub2api\.org|pincc\.ai)$/ },
]

export function ubAsRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}

export function ubCleanStr(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function ubClampInt(value, minimum, maximum, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(maximum, Math.max(minimum, Math.round(value)))
}

export function ubIsValidCredentialRef(ref) {
  return typeof ref === 'string' && UB_CREDENTIAL_REF_RE.test(ref.trim())
}

export function ubOriginOf(url) {
  if (typeof url !== 'string' || !url.trim()) return undefined
  try {
    const parsed = new URL(url.trim())
    return parsed.origin === 'null' ? undefined : parsed.origin
  } catch (error) {
    return undefined
  }
}

export function ubIsOfficialOpenAIEndpoint(baseUrl) {
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) return false
  try {
    const url = new URL(baseUrl.trim())
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname === 'api.openai.com'
  } catch (error) {
    return false
  }
}

export function ubIsOpenAICodexProvider(providerId) {
  return /^openai[-_]?codex$/i.test(ubCleanStr(providerId))
}

export function ubIsLocalClaudeCodeProvider(providerId) {
  return /^local-claude-code(?:@[a-z0-9][a-z0-9_-]{0,31})?$/i.test(ubCleanStr(providerId))
}

export function ubIsLocalAntigravityProvider(providerId) {
  return /^local-antigravity(?:@[a-z0-9][a-z0-9_-]{0,31})?$/i.test(ubCleanStr(providerId))
}

export function ubIsCcSwitchClaudeProvider(providerId) {
  return /^ccswitch[-_](?:claude|claude-desktop)[-_]/i.test(ubCleanStr(providerId))
}

export function ubKimiMode(provider, endpoint) {
  const origin = ubOriginOf(endpoint)
  if (origin !== undefined) {
    const host = new URL(origin).hostname
    if (host === 'api.kimi.com' || host === 'api.kimi.ai') return 'coding-plan'
    if (host === 'api.moonshot.cn' || host === 'api.moonshot.ai') return 'api'
  }
  return /(?:^|[^a-z])kimi[-_ ]?(?:for[-_ ]?coding|coding|code)(?:$|[^a-z])/i.test(String(provider || ''))
    ? 'coding-plan'
    : 'api'
}

export function ubSuggestSourceId(providerId, baseUrl) {
  if (ubIsOfficialOpenAIEndpoint(baseUrl)) return 'openai'
  const normalized = ubCleanStr(providerId).toLowerCase()
  if (!normalized) return undefined
  if (ubIsOpenAICodexProvider(normalized)) return 'openai'
  if (ubIsLocalClaudeCodeProvider(normalized) || ubIsCcSwitchClaudeProvider(normalized)) return 'ccswitch'
  if (ubIsLocalAntigravityProvider(normalized)) return 'antigravity'
  for (let i = 0; i < UB_PROVIDER_HINTS.length; i++) {
    if (UB_PROVIDER_HINTS[i].pattern.test(normalized)) return UB_PROVIDER_HINTS[i].sourceId
  }
  if (baseUrl === undefined) return normalized === 'openai' || normalized === 'openai-official' ? 'openai' : undefined
  let host = ''
  try {
    host = new URL(String(baseUrl).trim()).host.toLowerCase()
  } catch (error) {
    return undefined
  }
  for (let i = 0; i < UB_HOST_HINTS.length; i++) {
    if (UB_HOST_HINTS[i].pattern.test(host)) return UB_HOST_HINTS[i].sourceId
  }
  return undefined
}

export function ubNormalizeUsageConfig(raw) {
  const root = ubAsRecord(raw) || {}
  const enabled = typeof root.enabled === 'boolean' ? root.enabled : USAGE_DEFAULT_CONFIG.enabled

  const providers = {}
  const rawProviders = ubAsRecord(root.providers)
  if (rawProviders !== undefined) {
    for (const [id, item] of Object.entries(rawProviders)) {
      const cleanId = ubCleanStr(id)
      const entry = ubAsRecord(item)
      if (!cleanId || entry === undefined) continue
      const rawMode = ubCleanStr(entry.mode)
      const mode = USAGE_PROVIDER_MODES.includes(rawMode) ? rawMode : 'auto'
      const normalized = { mode }
      const sourceId = ubCleanStr(entry.sourceId)
      if (sourceId) normalized.sourceId = sourceId
      const baseUrl = ubCleanStr(entry.baseUrl)
      if (baseUrl) normalized.baseUrl = baseUrl
      const apiKeyRef = ubCleanStr(entry.apiKeyRef)
      if (apiKeyRef) normalized.apiKeyRef = apiKeyRef
      const ccswitchProviderId = ubCleanStr(entry.ccswitchProviderId)
      if (ccswitchProviderId) normalized.ccswitchProviderId = ccswitchProviderId
      if (
        normalized.mode !== 'auto' ||
        normalized.sourceId !== undefined ||
        normalized.baseUrl !== undefined ||
        normalized.apiKeyRef !== undefined ||
        normalized.ccswitchProviderId !== undefined
      ) {
        providers[cleanId] = normalized
      }
    }
  }

  const sources = {}
  const rawSources = ubAsRecord(root.sources)
  if (rawSources !== undefined) {
    for (const [id, item] of Object.entries(rawSources)) {
      const cleanId = ubCleanStr(id)
      const entry = ubAsRecord(item)
      if (!cleanId || entry === undefined) continue
      const cfg = {}
      const apiKeyRef = ubCleanStr(entry.apiKeyRef)
      if (apiKeyRef) cfg.apiKeyRef = apiKeyRef
      const baseUrl = ubCleanStr(entry.baseUrl)
      if (baseUrl) cfg.baseUrl = baseUrl
      const dbPath = ubCleanStr(entry.dbPath)
      if (dbPath) cfg.dbPath = dbPath
      const agyPath = ubCleanStr(entry.agyPath)
      if (agyPath) cfg.agyPath = agyPath
      if (Object.keys(cfg).length > 0) sources[cleanId] = cfg
    }
  }

  const rawRefresh = ubAsRecord(root.refresh) || {}
  const defRefresh = USAGE_DEFAULT_CONFIG.refresh
  const refresh = {
    // 0 = manual-only (disables background idle & turn-end auto refresh)
    intervalMinutes: ubClampInt(rawRefresh.intervalMinutes, 0, 1440, defRefresh.intervalMinutes),
    turnEndDelayMs: ubClampInt(rawRefresh.turnEndDelayMs, 0, 60000, defRefresh.turnEndDelayMs),
    minIntervalSeconds: ubClampInt(rawRefresh.minIntervalSeconds, 0, 3600, defRefresh.minIntervalSeconds),
  }

  const rawDisplay = ubAsRecord(root.display) || {}
  const showRemaining = typeof rawDisplay.showRemaining === 'boolean' ? rawDisplay.showRemaining : UB_DEFAULT_DISPLAY.showRemaining
  const warn = ubClampInt(rawDisplay.thresholdWarnPercent, 1, 99, UB_DEFAULT_DISPLAY.thresholdWarnPercent)
  const critical = ubClampInt(rawDisplay.thresholdCriticalPercent, 2, 100, UB_DEFAULT_DISPLAY.thresholdCriticalPercent)
  const display = warn >= critical
    ? {
        thresholdWarnPercent: UB_DEFAULT_DISPLAY.thresholdWarnPercent,
        thresholdCriticalPercent: UB_DEFAULT_DISPLAY.thresholdCriticalPercent,
        showRemaining,
      }
    : {
        thresholdWarnPercent: warn,
        thresholdCriticalPercent: critical,
        showRemaining,
      }

  return { enabled, providers, sources, refresh, display }
}

export function ubTargetKey(sourceId, mode, provider) {
  return provider === undefined ? sourceId + ':' + mode : sourceId + ':' + mode + ':' + provider
}

function ubWithTarget(resolution, perProviderKey) {
  if (!resolution.sourceId || !resolution.mode) return resolution
  const key = ubTargetKey(resolution.sourceId, resolution.mode, perProviderKey ? resolution.provider : undefined)
  return { ...resolution, key }
}

export function ubResolveProvider({ provider, config, catalog, endpointHint }) {
  const cfg = config || USAGE_DEFAULT_CONFIG
  const list = Array.isArray(catalog) ? catalog : []
  const entry = cfg.providers ? cfg.providers[provider] : undefined
  const modePref = entry && entry.mode ? entry.mode : 'auto'
  const accountMode = modePref === 'account' || (modePref === 'auto' && provider === 'deepseek-account')
  const oauthAuto = modePref === 'auto' && ubIsOpenAICodexProvider(provider)
  const oauthMode = modePref === 'oauth' || oauthAuto
  let sourceId = (entry && entry.sourceId) ||
    ubSuggestSourceId(provider, (accountMode || oauthMode) ? undefined : ((entry && entry.baseUrl) || endpointHint)) ||
    null
  const defaults = sourceId && cfg.sources ? cfg.sources[sourceId] : undefined
  const declared = ubOriginOf(endpointHint)
  const explicitBaseUrl = (entry && entry.baseUrl) || (defaults && defaults.baseUrl)
  const baseUrl = explicitBaseUrl || declared
  const apiKeyRef = (entry && entry.apiKeyRef) || (defaults && defaults.apiKeyRef)
  const ccswitchProviderId = entry && entry.ccswitchProviderId
  const base = {
    provider,
    ...(baseUrl !== undefined ? { baseUrl } : {}),
    ...(explicitBaseUrl !== undefined ? { baseUrlPinned: true } : {}),
    ...(apiKeyRef !== undefined ? { apiKeyRef } : {}),
    ...(ccswitchProviderId !== undefined ? { ccswitchProviderId } : {}),
  }

  if (modePref === 'hidden') return { ...base, sourceId: null, mode: null, reason: 'hidden' }
  if (!(accountMode && sourceId === 'deepseek') && !oauthMode && ubIsOfficialOpenAIEndpoint(baseUrl)) {
    sourceId = 'openai'
  }
  if (sourceId === null) return { ...base, sourceId: null, mode: null, reason: 'unknown-source' }

  const source = list.find((item) => item && item.id === sourceId)
  if (!source) return { ...base, sourceId, mode: null, reason: 'unknown-source' }

  const perProviderKey = source.perProviderKey === true
  const modes = Array.isArray(source.modes) ? source.modes : []

  if (oauthMode && sourceId === 'openai' && modes.includes('oauth')) {
    return ubWithTarget({
      provider,
      sourceId,
      mode: 'oauth',
      reason: modePref === 'oauth' ? 'configured' : 'auto',
    }, perProviderKey)
  }
  if (modePref === 'oauth') return { ...base, sourceId, mode: null, reason: 'unsupported' }
  if (source.unavailable !== undefined) return { ...base, sourceId, mode: null, reason: 'capability-unavailable' }

  if (modePref === 'api' || modePref === 'account' || modePref === 'coding-plan') {
    if (!modes.includes(modePref)) return { ...base, sourceId, mode: null, reason: 'unsupported' }
    return ubWithTarget({ ...base, sourceId, mode: modePref, reason: 'configured' }, perProviderKey)
  }

  if (source.requiresBaseUrl && !baseUrl) return { ...base, sourceId, mode: null, reason: 'needs-endpoint' }
  const autoMode = sourceId === 'deepseek' && provider === 'deepseek-account'
    ? 'account'
    : sourceId === 'kimi'
      ? ubKimiMode(provider, baseUrl)
      : modes.find((m) => m !== 'oauth')
  if (!autoMode || !modes.includes(autoMode)) return { ...base, sourceId, mode: null, reason: 'unsupported' }
  return ubWithTarget({ ...base, sourceId, mode: autoMode, reason: 'auto' }, perProviderKey)
}

export function ubFormatBalance(amount, currency) {
  const num = Number(amount)
  const fixed = Number.isFinite(num) ? num.toFixed(2) : '0.00'
  const code = ubCleanStr(currency).toUpperCase()
  if (!code) return fixed
  const sym = UB_CURRENCY_SYMBOLS[code]
  return sym !== undefined ? sym + fixed : code + ' ' + fixed
}

export function ubFormatPercent(percent) {
  const rounded = Math.round(percent * 10) / 10
  return Number.isInteger(rounded) ? rounded + '%' : rounded.toFixed(1) + '%'
}

export function ubFormatCountdown(resetsAt, nowMs) {
  if (typeof resetsAt !== 'number' || !Number.isFinite(resetsAt)) return undefined
  const seconds = Math.floor(Math.max(0, resetsAt - nowMs) / 1000)
  const days = Math.floor(seconds / 86400)
  if (days >= 1) {
    const hours = Math.floor((seconds % 86400) / 3600)
    return hours === 0 ? days + 'd' : days + 'd ' + hours + 'h'
  }
  const hours = Math.floor(seconds / 3600)
  if (hours >= 1) return hours + 'h ' + Math.floor((seconds % 3600) / 60) + 'm'
  const minutes = Math.floor(seconds / 60)
  return minutes >= 1 ? minutes + 'm' : seconds + 's'
}

export function ubFormatAge(since, nowMs) {
  if (typeof since !== 'number' || !Number.isFinite(since)) return ''
  return ubFormatCountdown(nowMs, since) || '0s'
}

export function ubSeverityOf(usedPercent, display) {
  const disp = display || UB_DEFAULT_DISPLAY
  if (usedPercent >= disp.thresholdCriticalPercent) return 'critical'
  if (usedPercent >= disp.thresholdWarnPercent) return 'warn'
  return 'normal'
}

export function ubFormatTokens(value) {
  const n = Math.max(0, Number(value) || 0)
  const scaled = (c) => (c >= 100 ? String(Math.round(c)) : String(Math.round(c * 10) / 10))
  if (n < 1e3) return String(Math.round(n))
  if (n < 1e6) return scaled(n / 1e3) + 'K'
  return scaled(n / 1e6) + 'M'
}

export function ubContextOccupancy(pressure) {
  if (!pressure || typeof pressure !== 'object') return null
  const usedTokens = pressure.projectedTokens !== undefined ? pressure.projectedTokens : pressure.pressureTokens
  if (typeof usedTokens !== 'number' || !Number.isFinite(usedTokens)) return null
  if (typeof pressure.contextWindow !== 'number' || !Number.isFinite(pressure.contextWindow) || pressure.contextWindow <= 0) {
    return null
  }
  return {
    percent: Math.min(100, Math.max(0, Math.round((usedTokens / pressure.contextWindow) * 100))),
    usedTokens,
    contextWindow: pressure.contextWindow,
  }
}

export function ubSplitAntigravityPools(windows, modelId) {
  const list = Array.isArray(windows) ? windows : []
  const gemini = []
  const thirdParty = []
  for (let i = 0; i < list.length; i++) {
    const w = list[i]
    if (!w || typeof w.id !== 'string') continue
    if (w.id.startsWith('gemini-')) gemini.push({ ...w, id: w.id.slice(7) })
    else if (w.id.startsWith('3p-')) thirdParty.push({ ...w, id: w.id.slice(3) })
  }
  if (gemini.length === 0 && thirdParty.length === 0) {
    return { isDualPool: false, primary: { id: 'default', label: '', windows: list }, secondary: null }
  }
  const wants3p = typeof modelId === 'string' && UB_AGY_3P_RE.test(modelId)
  const gemPool = { id: 'gemini', label: 'Gemini', windows: gemini }
  const tpPool = { id: '3p', label: 'Claude / GPT', windows: thirdParty }
  if (wants3p && thirdParty.length > 0) {
    return { isDualPool: gemini.length > 0, primary: tpPool, secondary: gemini.length > 0 ? gemPool : null }
  }
  if (gemini.length > 0) {
    return { isDualPool: thirdParty.length > 0, primary: gemPool, secondary: thirdParty.length > 0 ? tpPool : null }
  }
  return { isDualPool: false, primary: tpPool, secondary: null }
}
