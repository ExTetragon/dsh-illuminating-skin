// dsh-illuminating-skin — HOST half.
// GENERATED FILE — built from src/shared/* + src/host/* via `npm run build` (`scripts/build.mjs`).
// Do not edit lib/index.js directly; edit src/ and rebuild.

import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir, tmpdir, userInfo } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import vm from 'node:vm'
// --- src/shared/usage-core.js ---
// Shared pure-JS usage configuration, provider resolution, and formatting primitives.
// Included in BOTH Host (lib/index.js) and Client (lib/client.js) by scripts/build.mjs.
// Must remain 100% pure JS with zero Node or browser runtime imports.

const USAGE_VALID_MODES = Object.freeze(['api', 'account', 'coding-plan', 'oauth'])
const USAGE_PROVIDER_MODES = Object.freeze(['api', 'account', 'coding-plan', 'oauth', 'hidden', 'auto'])

const UB_DEFAULT_DISPLAY = Object.freeze({
  thresholdWarnPercent: 80,
  thresholdCriticalPercent: 95,
  showRemaining: true,
})

const USAGE_DEFAULT_CONFIG = Object.freeze({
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

function ubAsRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}

function ubCleanStr(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function ubClampInt(value, minimum, maximum, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(maximum, Math.max(minimum, Math.round(value)))
}

function ubIsValidCredentialRef(ref) {
  return typeof ref === 'string' && UB_CREDENTIAL_REF_RE.test(ref.trim())
}

function ubOriginOf(url) {
  if (typeof url !== 'string' || !url.trim()) return undefined
  try {
    const parsed = new URL(url.trim())
    return parsed.origin === 'null' ? undefined : parsed.origin
  } catch (error) {
    return undefined
  }
}

function ubIsOfficialOpenAIEndpoint(baseUrl) {
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) return false
  try {
    const url = new URL(baseUrl.trim())
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname === 'api.openai.com'
  } catch (error) {
    return false
  }
}

function ubIsOpenAICodexProvider(providerId) {
  return /^openai[-_]?codex$/i.test(ubCleanStr(providerId))
}

function ubIsLocalClaudeCodeProvider(providerId) {
  return /^local-claude-code(?:@[a-z0-9][a-z0-9_-]{0,31})?$/i.test(ubCleanStr(providerId))
}

function ubIsLocalAntigravityProvider(providerId) {
  return /^local-antigravity(?:@[a-z0-9][a-z0-9_-]{0,31})?$/i.test(ubCleanStr(providerId))
}

function ubIsCcSwitchClaudeProvider(providerId) {
  return /^ccswitch[-_](?:claude|claude-desktop)[-_]/i.test(ubCleanStr(providerId))
}

function ubKimiMode(provider, endpoint) {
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

function ubSuggestSourceId(providerId, baseUrl) {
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

function ubNormalizeUsageConfig(raw) {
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

function ubTargetKey(sourceId, mode, provider) {
  return provider === undefined ? sourceId + ':' + mode : sourceId + ':' + mode + ':' + provider
}

function ubWithTarget(resolution, perProviderKey) {
  if (!resolution.sourceId || !resolution.mode) return resolution
  const key = ubTargetKey(resolution.sourceId, resolution.mode, perProviderKey ? resolution.provider : undefined)
  return { ...resolution, key }
}

function ubResolveProvider({ provider, config, catalog, endpointHint }) {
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

function ubFormatBalance(amount, currency) {
  const num = Number(amount)
  const fixed = Number.isFinite(num) ? num.toFixed(2) : '0.00'
  const code = ubCleanStr(currency).toUpperCase()
  if (!code) return fixed
  const sym = UB_CURRENCY_SYMBOLS[code]
  return sym !== undefined ? sym + fixed : code + ' ' + fixed
}

function ubFormatPercent(percent) {
  const rounded = Math.round(percent * 10) / 10
  return Number.isInteger(rounded) ? rounded + '%' : rounded.toFixed(1) + '%'
}

function ubFormatCountdown(resetsAt, nowMs) {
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

function ubFormatAge(since, nowMs) {
  if (typeof since !== 'number' || !Number.isFinite(since)) return ''
  return ubFormatCountdown(nowMs, since) || '0s'
}

function ubSeverityOf(usedPercent, display) {
  const disp = display || UB_DEFAULT_DISPLAY
  if (usedPercent >= disp.thresholdCriticalPercent) return 'critical'
  if (usedPercent >= disp.thresholdWarnPercent) return 'warn'
  return 'normal'
}

function ubFormatTokens(value) {
  const n = Math.max(0, Number(value) || 0)
  const scaled = (c) => (c >= 100 ? String(Math.round(c)) : String(Math.round(c * 10) / 10))
  if (n < 1e3) return String(Math.round(n))
  if (n < 1e6) return scaled(n / 1e3) + 'K'
  return scaled(n / 1e6) + 'M'
}

function ubContextOccupancy(pressure) {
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

function ubSplitAntigravityPools(windows, modelId) {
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

// --- src/shared/home-stats-core.js ---
// Pure home-guide usage folding, aggregation, window slicing & formatting helpers.
// Shared between Host incremental collector and Client view/fallback; zero Node or DOM deps.

const HOME_SCOPES = ['active', 'workspace', 'all']
const HOME_GREETING_MODES = ['time', 'fixed', 'native']
const HOME_RANGES = Object.freeze([
  { id: 'all', days: 0 },
  { id: '30d', days: 30 },
  { id: '7d', days: 7 },
])
const HS_BUCKET_KEYS = Object.freeze(['input', 'output', 'cacheRead', 'cacheWrite'])
const HS_HEATMAP_WEEKS = 26
const HS_HEATMAP_LEVELS = 4
const HS_CHART_MAX_DAYS = 30

// Curated classic book token equivalents (ascending by estimated token volume).
const HS_BOOKS = Object.freeze([
  { key: 'littlePrince', tokens: 22_000 },
  { key: 'metamorphosis', tokens: 29_000 },
  { key: 'jekyllAndHyde', tokens: 34_000 },
  { key: 'christmasCarol', tokens: 38_000 },
  { key: 'callOfTheWild', tokens: 43_000 },
  { key: 'timeMachine', tokens: 44_000 },
  { key: 'prince', tokens: 50_000 },
  { key: 'heartOfDarkness', tokens: 52_000 },
  { key: 'peterPan', tokens: 64_000 },
  { key: 'warOfTheWorlds', tokens: 80_000 },
  { key: 'meditations', tokens: 85_000 },
  { key: 'frankenstein', tokens: 100_000 },
  { key: 'dorianGray', tokens: 106_000 },
  { key: 'toLive', tokens: 120_000 },
  { key: 'sherlockHolmes', tokens: 140_000 },
  { key: 'huckleberryFinn', tokens: 153_000 },
  { key: 'threeBody', tokens: 195_000 },
  { key: 'dracula', tokens: 215_000 },
  { key: 'janeEyre', tokens: 250_000 },
  { key: 'darkForest', tokens: 325_000 },
  { key: 'deathsEnd', tokens: 420_000 },
  { key: 'threeKingdoms', tokens: 640_000 },
  { key: 'journeyWest', tokens: 720_000 },
  { key: 'waterMargin', tokens: 860_000 },
  { key: 'redChamber', tokens: 950_000 },
  { key: 'ordinaryWorld', tokens: 1_100_000 },
])

function hsIsIsoDate(value) {
  if (typeof value !== 'string') return false
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (match === null) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const at = new Date(Date.UTC(year, month - 1, day))
  return at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === day
}

function hsDayKey(time) {
  const date = time instanceof Date ? time : new Date(time)
  if (!Number.isFinite(date.getTime())) return null
  const m = date.getMonth() + 1
  const d = date.getDate()
  return `${date.getFullYear()}-${m < 10 ? '0' : ''}${m}-${d < 10 ? '0' : ''}${d}`
}

function hsRangeCutoff(days, nowMs = Date.now()) {
  if (!days || days <= 0) return null
  const date = new Date(nowMs)
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - (days - 1))
  return hsDayKey(date)
}

function hsEmptyBuckets() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 }
}

function hsAddBuckets(target, buckets, sign = 1) {
  if (!buckets || typeof buckets !== 'object') return
  for (const key of HS_BUCKET_KEYS) {
    const val = Number(buckets[key])
    if (Number.isFinite(val) && val > 0) target[key] = Math.max(0, target[key] + sign * val)
  }
  const calls = Number(buckets.calls)
  if (Number.isFinite(calls) && calls > 0) target.calls = Math.max(0, target.calls + sign * calls)
}

function hsBucketTotal(buckets) {
  if (!buckets || typeof buckets !== 'object') return 0
  if (typeof buckets.total === 'number' && Number.isFinite(buckets.total)) return Math.max(0, buckets.total)
  if (typeof buckets.tokens === 'number' && Number.isFinite(buckets.tokens)) return Math.max(0, buckets.tokens)
  let sum = 0
  for (const key of HS_BUCKET_KEYS) {
    const val = Number(buckets[key])
    if (Number.isFinite(val) && val > 0) sum += val
  }
  return sum
}

function hsBucketsEqual(left, right) {
  return HS_BUCKET_KEYS.every((key) => left[key] === right[key])
}

function hsUsageOf(event) {
  const data = event?.data
  if (!data || typeof data !== 'object') return undefined
  if (event.type === 'assistant/message' && data.usage !== undefined) return data.usage
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return undefined
  const stream = data.stream
  if (!Array.isArray(stream)) return undefined
  for (let i = stream.length - 1; i >= 0; i -= 1) {
    const rec = stream[i]
    if (rec && typeof rec === 'object' && rec.type === 'chunk' && rec.chunk && typeof rec.chunk === 'object' && rec.chunk.type === 'usage') {
      return rec.chunk.usage
    }
  }
  return undefined
}

function hsBucketsFromUsage(usage) {
  const pos = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
  return {
    input: pos(usage?.inputTokens),
    output: pos(usage?.outputTokens),
    cacheRead: pos(usage?.cacheReadTokens),
    cacheWrite: pos(usage?.cacheWriteTokens),
    calls: 1,
  }
}

function hsModelOf(event) {
  const model = event?.data?.message?.source?.model
  return typeof model === 'string' && model !== '' ? model : null
}

function hsCreateFoldCursor() {
  return {
    days: new Map(),
    hours: new Array(24).fill(0),
    last: null,
    nextSeq: 0,
  }
}

function hsCloneDays(days) {
  const out = new Map()
  for (const [day, bucket] of days) {
    const copy = {
      input: bucket.input,
      output: bucket.output,
      cacheRead: bucket.cacheRead,
      cacheWrite: bucket.cacheWrite,
      calls: bucket.calls,
    }
    if (Array.isArray(bucket.hours)) copy.hours = [...bucket.hours]
    if (bucket.models instanceof Map) {
      const models = new Map()
      for (const [model, cell] of bucket.models) models.set(model, { ...cell })
      copy.models = models
    }
    out.set(day, copy)
  }
  return out
}

function hsAdvanceFold(cursor, events) {
  if (!Array.isArray(events) || events.length === 0) return
  const { days, hours } = cursor

  const bump = (day, hour, buckets, sign, model) => {
    let target = days.get(day)
    if (target === undefined) {
      if (sign < 0) return
      target = hsEmptyBuckets()
      target.hours = new Array(24).fill(0)
      target.models = new Map()
      days.set(day, target)
    }
    hours[hour] = Math.max(0, hours[hour] + sign)
    const targetHours = target.hours ?? (target.hours = new Array(24).fill(0))
    targetHours[hour] = Math.max(0, targetHours[hour] + sign)
    hsAddBuckets(target, buckets, sign)
    if (model !== null) {
      const models = target.models ?? (target.models = new Map())
      let cell = models.get(model)
      if (cell === undefined && sign > 0) {
        cell = hsEmptyBuckets()
        models.set(model, cell)
      }
      if (cell !== undefined) {
        hsAddBuckets(cell, buckets, sign)
        if (sign < 0 && HS_BUCKET_KEYS.every((k) => cell[k] === 0) && cell.calls === 0) {
          models.delete(model)
        }
      }
    }
    if (sign < 0 && HS_BUCKET_KEYS.every((k) => target[k] === 0) && target.calls === 0) {
      days.delete(day)
    }
  }

  for (const event of events) {
    if (typeof event?.seq === 'number' && Number.isFinite(event.seq)) {
      if (cursor.nextSeq !== null) {
        if (event.seq < cursor.nextSeq) continue
        cursor.nextSeq = event.seq + 1
      }
    } else {
      cursor.nextSeq = null
    }
    const type = event?.type
    if (type === 'session/end-seed' && event.data?.inherited === true) {
      days.clear()
      hours.fill(0)
      cursor.last = null
      continue
    }
    if (type === 'llm/retry-started') {
      const data = event.data
      if (cursor.last !== null && cursor.last.turn === data?.turn && cursor.last.step === data?.step) {
        cursor.last = null
      }
      continue
    }
    if (type !== 'assistant/message' && type !== 'assistant/attempt') continue
    const usage = hsUsageOf(event)
    if (usage === undefined) continue
    if (typeof event.time !== 'number' || !Number.isFinite(event.time)) continue
    const date = new Date(event.time)
    if (!Number.isFinite(date.getTime())) continue
    const day = hsDayKey(date)
    if (day === null) continue
    const hour = date.getHours()
    const buckets = hsBucketsFromUsage(usage)
    const model = hsModelOf(event)
    const turn = event.data?.turn
    const step = event.data?.step
    const previous = cursor.last
    const hasPos = turn !== undefined && step !== undefined
    const replacing = hasPos && previous !== null && previous.turn === turn && previous.step === step
    if (replacing && hsBucketsEqual(previous.buckets, buckets) && previous.model === model && previous.day === day && previous.hour === hour) {
      continue
    }
    if (replacing) bump(previous.day, previous.hour, previous.buckets, -1, previous.model)
    bump(day, hour, buckets, 1, model)
    cursor.last = hasPos ? { turn, step, buckets, day, hour, model } : null
  }
}

function hsFoldSession(events) {
  const cursor = hsCreateFoldCursor()
  hsAdvanceFold(cursor, events)
  return { days: cursor.days, hours: cursor.hours }
}

function hsMergeSessionDays(sessions) {
  const days = new Map()
  for (const [id, entry] of sessions) {
    if (!entry || !(entry.days instanceof Map)) continue
    for (const [day, buckets] of entry.days) {
      let target = days.get(day)
      if (target === undefined) {
        target = hsEmptyBuckets()
        target.sessions = new Set()
        target.hours = new Array(24).fill(0)
        days.set(day, target)
      }
      hsAddBuckets(target, buckets, 1)
      target.sessions.add(id)
      const dayHours = target.hours
      if (Array.isArray(buckets.hours)) {
        for (let h = 0; h < 24; h += 1) dayHours[h] += Number(buckets.hours[h]) || 0
      }
      if (buckets.models instanceof Map) {
        if (target.models === undefined) target.models = new Map()
        for (const [model, cell] of buckets.models) {
          let into = target.models.get(model)
          if (into === undefined) {
            into = hsEmptyBuckets()
            target.models.set(model, into)
          }
          hsAddBuckets(into, cell, 1)
        }
      }
    }
  }
  for (const day of days.values()) {
    const ids = day.sessions instanceof Set ? [...day.sessions].sort() : []
    day.sessionIds = ids
    day.sessions = ids.length
  }
  return days
}

function hsMergeLedgerAndFold(ledgerDays, sessions) {
  const foldedDays = hsMergeSessionDays(sessions)
  const dates = new Set(ledgerDays instanceof Map ? ledgerDays.keys() : [])
  for (const date of foldedDays.keys()) dates.add(date)
  const days = new Map()
  const sessionIds = new Set()
  let folded = false
  for (const date of dates) {
    const ledger = ledgerDays instanceof Map ? ledgerDays.get(date) : undefined
    const fold = foldedDays.get(date)
    const useFold = ledger === undefined || (fold !== undefined && hsBucketTotal(fold) > hsBucketTotal(ledger))
    const chosen = useFold ? fold : ledger
    if (chosen === undefined) continue
    if (useFold) folded = true
    const held = hsEmptyBuckets()
    hsAddBuckets(held, chosen, 1)
    if (chosen.models instanceof Map) held.models = chosen.models
    const ids = new Set(ledger?.sessionIds ?? [])
    for (const id of fold?.sessionIds ?? []) ids.add(id)
    const sortedIds = [...ids].sort()
    held.sessionIds = sortedIds
    held.sessions = sortedIds.length
    for (const id of sortedIds) sessionIds.add(id)
    const hours = fold?.hours ?? chosen.hours
    if (Array.isArray(hours)) held.hours = hours
    days.set(date, held)
  }
  return { days, sessionIds, folded }
}

function hsSummarizeDays(days, sessionCount, source, hours, windowMeta) {
  const inWindow = (date) => windowMeta?.dates === undefined || windowMeta.dates.has(date)
  const list = [...days.entries()]
    .map(([date, buckets]) => ({
      date,
      input: buckets.input,
      output: buckets.output,
      cacheRead: buckets.cacheRead,
      cacheWrite: buckets.cacheWrite,
      calls: buckets.calls,
      sessions: Number.isFinite(buckets.sessions) ? buckets.sessions : 0,
      sessionIds: Array.isArray(buckets.sessionIds) ? buckets.sessionIds.filter((id) => typeof id === 'string').sort() : [],
      ...(buckets.models instanceof Map
        ? {
            models: Object.fromEntries(
              [...buckets.models].map(([id, cell]) => [
                id,
                { input: cell.input, output: cell.output, cacheRead: cell.cacheRead, cacheWrite: cell.cacheWrite, calls: cell.calls, tokens: hsBucketTotal(cell) },
              ]),
            ),
          }
        : {}),
      ...(Array.isArray(buckets.hours) ? { hours: buckets.hours } : {}),
    }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))

  const totals = hsEmptyBuckets()
  const byModel = new Map()
  for (const [date, buckets] of days) {
    if (!inWindow(date)) continue
    hsAddBuckets(totals, buckets, 1)
    if (!(buckets.models instanceof Map)) continue
    for (const [id, cell] of buckets.models) {
      let into = byModel.get(id)
      if (into === undefined) {
        into = hsEmptyBuckets()
        byModel.set(id, into)
      }
      hsAddBuckets(into, cell, 1)
    }
  }
  const models = [...byModel.entries()]
    .map(([id, cell]) => ({ id, ...cell, tokens: hsBucketTotal(cell) }))
    .sort((a, b) => b.tokens - a.tokens || a.id.localeCompare(b.id))

  const count = windowMeta?.sessionIds === undefined ? sessionCount : windowMeta.sessionIds.size
  return {
    source,
    computedAt: Date.now(),
    days: list,
    models,
    firstDay: list.length === 0 ? null : list[0].date,
    lastDay: list.length === 0 ? null : list[list.length - 1].date,
    ...(Array.isArray(hours) ? { hours } : {}),
    totals: {
      ...totals,
      sessions: count,
      activeDays: list.filter((d) => inWindow(d.date)).length,
    },
  }
}

function hsBuildHeatmap(daysList, nowMs = Date.now(), weeks = HS_HEATMAP_WEEKS) {
  const byDate = Object.create(null)
  if (Array.isArray(daysList)) {
    for (const item of daysList) {
      if (item && typeof item.date === 'string') byDate[item.date] = hsBucketTotal(item)
    }
  }
  const today = new Date(nowMs)
  today.setHours(0, 0, 0, 0)
  const start = new Date(today)
  start.setDate(start.getDate() - (weeks * 7 - 1))
  start.setDate(start.getDate() - start.getDay())
  const cells = []
  let peak = 0
  for (let cur = new Date(start); cur <= today; cur.setDate(cur.getDate() + 1)) {
    const date = hsDayKey(cur)
    const tokens = byDate[date] || 0
    if (tokens > peak) peak = tokens
    cells.push({ date, tokens, level: 0 })
  }
  if (peak > 0) {
    for (const cell of cells) {
      if (cell.tokens > 0) {
        cell.level = Math.max(1, Math.min(HS_HEATMAP_LEVELS, Math.ceil((cell.tokens / peak) * HS_HEATMAP_LEVELS)))
      }
    }
  }
  return { cells, peak }
}

function hsPickBook(tokens, seed = 0.5) {
  const total = Number(tokens) || 0
  if (total <= 0) return null
  const clampedSeed = Number.isFinite(seed) ? Math.max(0, Math.min(0.999999, seed)) : 0.5
  let idx = Math.min(HS_BOOKS.length - 1, Math.floor(clampedSeed * HS_BOOKS.length))
  while (idx >= 0 && total < HS_BOOKS[idx].tokens) idx -= 1
  if (idx < 0) return null
  const book = HS_BOOKS[idx]
  const count = Math.max(1, Math.round(total / book.tokens))
  return { key: book.key, count }
}

function hsNiceAxisMax(maxVal) {
  if (!(maxVal > 0)) return 0
  const exp = Math.pow(10, Math.floor(Math.log10(maxVal)))
  const norm = maxVal / exp
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10
  return step * exp
}

function hsFormatInt(value) {
  const n = Math.round(Number(value) || 0)
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function hsFormatCompact(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return '0'
  const fmt = (scaled, suffix) => {
    const decimals = scaled < 100 ? 1 : 0
    return scaled.toFixed(decimals).replace(/\.0$/, '') + suffix
  }
  if (n >= 1e12) return fmt(n / 1e12, 'T')
  if (n >= 1e9) return fmt(n / 1e9, 'B')
  if (n >= 1e6) return fmt(n / 1e6, 'M')
  if (n >= 1e3) return fmt(n / 1e3, 'K')
  return String(Math.round(n))
}

function hsComputeView(rawSummary, clientFallback, rangeId = 'all', nowMs = Date.now(), bookSeed = 0.5) {
  const rangeDef = HOME_RANGES.find((r) => r.id === rangeId) || HOME_RANGES[0]
  const cutoff = hsRangeCutoff(rangeDef.days, nowMs)
  const cutoffMs = cutoff === null ? null : new Date(`${cutoff}T00:00:00`).getTime()
  const inRange = (date) => cutoff === null || date >= cutoff

  const hasHost = rawSummary !== null && rawSummary !== undefined && rawSummary.totals !== undefined
  const fallback = !hasHost && clientFallback ? clientFallback : null
  const known = hasHost || fallback !== null

  let tokens = 0
  let calls = null
  let sessions = null
  let activeDays = null
  let hours = null
  let models = []
  let modelDays = []
  let topModel = null

  if (hasHost && cutoff === null) {
    tokens = hsBucketTotal(rawSummary.totals)
    calls = Number(rawSummary.totals.calls) || 0
    sessions = Number(rawSummary.totals.sessions) || 0
    activeDays = Number(rawSummary.totals.activeDays) || 0
    if (Array.isArray(rawSummary.hours)) hours = rawSummary.hours
    models = Array.isArray(rawSummary.models) ? rawSummary.models : []
  } else if (hasHost) {
    const seenSessions = new Set()
    let hasSessionIds = true
    let sumSessions = 0
    const byModel = new Map()
    calls = 0
    activeDays = 0
    const aggHours = new Array(24).fill(0)
    let hasHours = false

    for (const day of rawSummary.days || []) {
      if (!inRange(day.date)) continue
      tokens += hsBucketTotal(day)
      calls += Number(day.calls) || 0
      activeDays += 1
      if (Array.isArray(day.sessionIds)) {
        for (const id of day.sessionIds) seenSessions.add(id)
      } else {
        hasSessionIds = false
      }
      sumSessions += Number(day.sessions) || 0
      if (Array.isArray(day.hours)) {
        hasHours = true
        for (let h = 0; h < 24; h += 1) aggHours[h] += Number(day.hours[h]) || 0
      }
      if (day.models && typeof day.models === 'object') {
        for (const [id, rawCell] of Object.entries(day.models)) {
          let cell = byModel.get(id)
          if (cell === undefined) {
            cell = hsEmptyBuckets()
            byModel.set(id, cell)
          }
          if (typeof rawCell === 'number') {
            cell.input += rawCell
          } else if (rawCell && typeof rawCell === 'object') {
            hsAddBuckets(cell, rawCell, 1)
          }
        }
      }
    }
    sessions = hasSessionIds ? seenSessions.size : sumSessions
    if (hasHours) hours = aggHours
    models = [...byModel.entries()]
      .map(([id, cell]) => ({ id, ...cell, tokens: hsBucketTotal(cell) }))
      .sort((a, b) => b.tokens - a.tokens || a.id.localeCompare(b.id))
  } else if (fallback !== null) {
    sessions = 0
    activeDays = 0
    const byModel = new Map()
    for (const entry of fallback.entries || []) {
      if (cutoffMs !== null && entry.at < cutoffMs) continue
      tokens += entry.tokens
      sessions += 1
      if (entry.model) {
        const cur = byModel.get(entry.model) || { id: entry.model, tokens: 0, sessions: 0 }
        cur.tokens += entry.tokens
        cur.sessions += 1
        byModel.set(entry.model, cur)
      }
    }
    for (const day of fallback.days || []) {
      if (inRange(day.date)) activeDays += 1
    }
    models = [...byModel.values()].sort((a, b) => b.tokens - a.tokens || a.id.localeCompare(b.id))
  }

  let peakHour = null
  if (Array.isArray(hours)) {
    let bestH = 0
    let bestV = 0
    for (let h = 0; h < 24; h += 1) {
      const v = Number(hours[h]) || 0
      if (v > bestV) {
        bestV = v
        bestH = h
      }
    }
    if (bestV > 0) peakHour = bestH
  }

  if (models.length > 0) topModel = models[0].id

  if (hasHost && Array.isArray(rawSummary.days)) {
    const chartSpan = rangeDef.days > 0 && rangeDef.days < HS_CHART_MAX_DAYS ? rangeDef.days : HS_CHART_MAX_DAYS
    const chartCutoff = hsRangeCutoff(chartSpan, nowMs)
    for (const day of rawSummary.days) {
      if (chartCutoff !== null && day.date < chartCutoff) continue
      if (!day.models || typeof day.models !== 'object') continue
      const flat = {}
      let sum = 0
      for (const [id, cell] of Object.entries(day.models)) {
        const t = typeof cell === 'number' ? cell : hsBucketTotal(cell)
        if (t > 0) {
          flat[id] = t
          sum += t
        }
      }
      if (sum > 0) modelDays.push({ date: day.date, models: flat })
    }
    modelDays.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  }

  const heatDays = hasHost ? rawSummary.days : fallback ? fallback.days : []
  const heatmap = hsBuildHeatmap(heatDays, nowMs)
  const book = known ? hsPickBook(tokens, bookSeed) : null

  return {
    known,
    tokens,
    calls,
    sessions,
    activeDays,
    peakHour,
    topModel,
    models,
    modelDays,
    heatmap,
    book,
  }
}

// --- src/host/usage-sources.js ---
// Host-side HTTP & virtual usage source adapters + resilient HTTP reader.
// Zero external dependencies; uses Node's built-in fetch and AbortSignal.

class SourceError extends Error {
  constructor(kind, message) {
    super(message)
    this.name = 'SourceError'
    this.kind = kind
  }
}

function toFiniteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return undefined
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function clampPercent(value) {
  if (!Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10))
}

function normalizePercent(value) {
  const parsed = toFiniteNumber(value)
  if (parsed === undefined || parsed < 0) return null
  return clampPercent(parsed <= 1 ? parsed * 100 : parsed)
}

function fromNumericInstant(value) {
  if (!Number.isFinite(value) || value <= 0) return undefined
  return value > 1e12 ? Math.round(value) : Math.round(value * 1000)
}

function normalizeResetAt(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return undefined
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const numeric = toFiniteNumber(trimmed)
      return numeric === undefined ? undefined : fromNumericInstant(numeric)
    }
    const parsed = Date.parse(trimmed)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  const numeric = toFiniteNumber(value)
  return numeric === undefined ? undefined : fromNumericInstant(numeric)
}

function normalizeBaseUrl(value) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().replace(/\/+$/, '')
  if (trimmed === '') return undefined
  const withoutVersion = trimmed.replace(/\/v\d+$/i, '')
  return withoutVersion === '' ? undefined : withoutVersion
}

// --- DeepSeek ---

function pickDeepSeekBalance(infos) {
  if (!Array.isArray(infos)) return undefined
  const entries = []
  for (const raw of infos) {
    const entry = ubAsRecord(raw)
    if (entry === undefined) continue
    const amount = toFiniteNumber(entry.total_balance)
    if (amount === undefined) continue
    const granted = toFiniteNumber(entry.granted_balance)
    const toppedUp = toFiniteNumber(entry.topped_up_balance)
    entries.push({
      amount,
      currency: typeof entry.currency === 'string' ? entry.currency : '',
      ...(granted === undefined ? {} : { granted }),
      ...(toppedUp === undefined ? {} : { toppedUp }),
    })
  }
  if (entries.length === 0) return undefined
  const cnyOf = (list) => list.find((e) => e.currency.toUpperCase() === 'CNY')
  const funded = entries.filter((e) => e.amount > 0)
  return cnyOf(funded) ?? funded[0] ?? cnyOf(entries) ?? entries[0]
}

function parseDeepSeekAccountBalance(payload) {
  const root = ubAsRecord(payload)
  if (root?.status === 'failed') throw new SourceError('http', 'Harness account balance is temporarily unavailable')
  if (root?.status !== 'ready' || !Array.isArray(root.value) || !Array.isArray(root.bonusWallets)) {
    throw new SourceError('parse', 'Invalid Harness account balance response')
  }
  const wallets = new Map()
  for (const [rows, field] of [[root.value, 'toppedUp'], [root.bonusWallets, 'granted']]) {
    for (const raw of rows) {
      const row = ubAsRecord(raw)
      const amount = toFiniteNumber(row?.balance)
      const currency = row?.currency
      if (amount === undefined || (currency !== 'CNY' && currency !== 'USD')) {
        throw new SourceError('parse', 'Invalid Harness account wallet')
      }
      const wallet = wallets.get(currency) ?? { toppedUp: 0, granted: 0 }
      wallet[field] += amount
      if (!Number.isFinite(wallet[field])) throw new SourceError('parse', 'Invalid Harness account wallet total')
      wallets.set(currency, wallet)
    }
  }
  const picked = pickDeepSeekBalance([...wallets].map(([currency, wallet]) => ({
    currency,
    total_balance: wallet.toppedUp + wallet.granted,
    granted_balance: wallet.granted,
    topped_up_balance: wallet.toppedUp,
  })))
  if (picked === undefined) throw new SourceError('parse', 'Harness account has no usable wallets')
  return { balances: [picked], windows: [] }
}

const sourceDeepSeek = {
  id: 'deepseek',
  displayName: 'DeepSeek',
  modes: ['api', 'account'],
  credentialRefs: (mode) => (mode === 'account' ? [] : ['DEEPSEEK_API_KEY']),
  defaultBaseUrl: (mode) => (mode === 'account' ? 'https://platform.deepseek.com' : 'https://api.deepseek.com'),
  request(input) {
    if (input.mode === 'account') throw new SourceError('config', 'Account balance requires the Harness account service')
    const base = normalizeBaseUrl(input.baseUrl) ?? 'https://api.deepseek.com'
    return {
      url: base + '/user/balance',
      headers: { authorization: 'Bearer ' + input.apiKey, accept: 'application/json' },
    }
  },
  parse(payload, mode) {
    if (mode === 'account') return parseDeepSeekAccountBalance(payload)
    const root = ubAsRecord(payload)
    const picked = root === undefined ? undefined : pickDeepSeekBalance(root.balance_infos)
    if (picked === undefined) throw new SourceError('parse', 'DeepSeek balance response contains no usable balance_infos')
    return { balances: [picked], windows: [] }
  },
}

// --- OpenCode Zen Go ---

const OPENCODE_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const sourceOpenCode = {
  id: 'opencode',
  displayName: 'OpenCode Zen Go',
  modes: ['coding-plan'],
  credentialRefs: () => ['OPENCODE_GO_API_KEY', 'OPENCODE_API_KEY'],
  defaultBaseUrl: () => 'https://opencode.ai',
  request(input) {
    const base = (normalizeBaseUrl(input.baseUrl) ?? 'https://opencode.ai').replace(/\/zen\/go(?:\/v\d+)?(?:\/usage)?$/i, '')
    return {
      url: base + '/zen/go/v1/usage',
      headers: {
        authorization: 'Bearer ' + input.apiKey,
        accept: 'application/json',
        'user-agent': OPENCODE_UA,
      },
    }
  },
  parse(payload) {
    const root = ubAsRecord(payload)
    if (root === undefined) throw new SourceError('parse', 'OpenCode usage response is not a JSON object')
    const usage = ubAsRecord(root.usage) ?? ubAsRecord(ubAsRecord(root.data)?.usage)
    if (usage === undefined) throw new SourceError('parse', 'OpenCode usage response carries no usage windows')
    const windows = []
    for (const [key, id] of [['rolling', '5h'], ['weekly', '7d'], ['monthly', '30d']]) {
      const entry = ubAsRecord(usage[key])
      if (entry === undefined) continue
      const percent = toFiniteNumber(entry.percent)
      if (percent === undefined) continue
      const usedPercent = clampPercent(percent)
      const resetsAt = normalizeResetAt(entry.resetsAt)
      windows.push(resetsAt === undefined ? { id, usedPercent } : { id, usedPercent, resetsAt })
    }
    if (windows.length === 0) throw new SourceError('parse', 'OpenCode usage response contains no usable quota window')
    return { balances: [], windows }
  },
}

// --- Z.ai / GLM ---

const ZAI_CN_BASE = 'https://open.bigmodel.cn'
const ZAI_GLOBAL_BASE = 'https://api.z.ai'
const ZAI_RANK = { '5h': 0, '1d': 1, '7d': 2 }

function zaiCanonicalWindowId(raw) {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_')
  if (/^(five_?hour|fivehour|rolling|5h)$/.test(key)) return '5h'
  if (/^(weekly|week|seven_?day|sevenday|7d)$/.test(key)) return '7d'
  if (/^(daily|day|1d)$/.test(key)) return '1d'
  if (/^month(ly)?$/.test(key)) return '30d'
  return key
}

function zaiSortWindows(windows) {
  return [...windows].sort((a, b) => (ZAI_RANK[a.id] ?? 99) - (ZAI_RANK[b.id] ?? 99))
}

function zaiParseLimits(data) {
  const limits = ubAsRecord(data.data)?.limits
  if (!Array.isArray(limits)) return undefined
  const found = new Map()
  const unassigned = []
  for (const raw of limits) {
    const limit = ubAsRecord(raw)
    if (limit === undefined) continue
    if (limit.type !== 'TOKENS_LIMIT' && limit.type !== 'CREDIT_LIMIT') continue
    const explicit = toFiniteNumber(limit.percentage)
    const usage = toFiniteNumber(limit.usage)
    const current = toFiniteNumber(limit.currentValue)
    const usedPercent = explicit !== undefined
      ? clampPercent(explicit)
      : (usage !== undefined && usage > 0 && current !== undefined ? clampPercent((current / usage) * 100) : null)
    if (usedPercent === null) continue
    const resetsAt = normalizeResetAt(limit.nextResetTime)
    const unit = toFiniteNumber(limit.unit)
    if (unit === 3) {
      if (!found.has('5h')) found.set('5h', resetsAt === undefined ? { id: '5h', usedPercent } : { id: '5h', usedPercent, resetsAt })
    } else if (unit === 6) {
      if (!found.has('7d')) found.set('7d', resetsAt === undefined ? { id: '7d', usedPercent } : { id: '7d', usedPercent, resetsAt })
    } else if (unit === undefined) {
      unassigned.push({ usedPercent, ...(resetsAt === undefined ? {} : { resetsAt }), resetMs: resetsAt ?? 0 })
    }
  }
  unassigned.sort((a, b) => a.resetMs - b.resetMs)
  for (const item of unassigned) {
    const id = found.has('5h') ? (found.has('7d') ? undefined : '7d') : '5h'
    if (id === undefined) break
    found.set(id, item.resetsAt === undefined ? { id, usedPercent: item.usedPercent } : { id, usedPercent: item.usedPercent, resetsAt: item.resetsAt })
  }
  return found.size > 0 ? zaiSortWindows(found.values()) : undefined
}

function zaiParsePlans(data) {
  if (!Array.isArray(data.plans)) return undefined
  const found = new Map()
  for (const raw of data.plans) {
    const plan = ubAsRecord(raw)
    if (plan === undefined) continue
    const total = toFiniteNumber(plan.total_units)
    const used = toFiniteNumber(plan.used_units)
    const usedPercent = total !== undefined && total > 0 && used !== undefined
      ? clampPercent((used / total) * 100)
      : normalizePercent(plan.utilization ?? plan.percent ?? plan.used_percentage)
    if (usedPercent === null) continue
    const resetsAt = normalizeResetAt(plan.period_end)
    const spanMs = resetsAt === undefined ? Number.NaN : resetsAt - Date.now()
    const id = Number.isFinite(spanMs) && spanMs > 24 * 3600000 ? '7d' : '5h'
    found.set(id, resetsAt === undefined ? { id, usedPercent } : { id, usedPercent, resetsAt })
  }
  return found.size > 0 ? zaiSortWindows(found.values()) : undefined
}

function zaiParseFlat(data) {
  const found = new Map()
  for (const [name, raw] of Object.entries(data)) {
    if (name === 'plans' || name === 'data') continue
    const entry = ubAsRecord(raw)
    if (entry === undefined) continue
    const usedPercent = normalizePercent(entry.utilization ?? entry.percent ?? entry.used_percentage)
    if (usedPercent === null) continue
    const id = zaiCanonicalWindowId(name)
    if (found.has(id)) continue
    const resetsAt = normalizeResetAt(entry.resets_at ?? entry.reset_at ?? entry.resetsAt)
    found.set(id, resetsAt === undefined ? { id, usedPercent } : { id, usedPercent, resetsAt })
  }
  return found.size > 0 ? zaiSortWindows(found.values()) : undefined
}

const sourceZai = {
  id: 'zai',
  displayName: 'z.ai / GLM',
  modes: ['coding-plan'],
  credentialRefs: () => ['ZAI_API_KEY', 'GLM_API_KEY', 'ZHIPU_API_KEY'],
  defaultBaseUrl: () => ZAI_CN_BASE,
  request(input) {
    const base = normalizeBaseUrl(input.baseUrl) ?? ZAI_CN_BASE
    return {
      url: base + '/api/monitor/usage/quota/limit',
      headers: { authorization: 'Bearer ' + input.apiKey, accept: 'application/json' },
    }
  },
  fallbackRequests(input) {
    if (input.pinnedBaseUrl === true) return []
    const primary = normalizeBaseUrl(input.baseUrl) ?? ZAI_CN_BASE
    const mirror = primary === ZAI_GLOBAL_BASE ? ZAI_CN_BASE : ZAI_GLOBAL_BASE
    return [{
      url: mirror + '/api/monitor/usage/quota/limit',
      headers: { authorization: 'Bearer ' + input.apiKey, accept: 'application/json' },
    }]
  },
  parse(payload) {
    const root = ubAsRecord(payload)
    if (root === undefined) throw new SourceError('parse', 'z.ai quota response is not a JSON object')
    const nested = ubAsRecord(root.error)
    if (root.success === false || nested !== undefined) {
      const code = toFiniteNumber(root.code) ?? toFiniteNumber(nested?.code)
      const msg = (typeof root.msg === 'string' && root.msg.trim()) ||
        (typeof root.message === 'string' && root.message.trim()) ||
        (typeof nested?.message === 'string' && nested.message.trim()) ||
        ('error ' + (code ?? 'unknown'))
      throw new SourceError(code === 1000 ? 'auth' : 'http', msg)
    }
    const windows = zaiParseLimits(root) ?? zaiParsePlans(root) ?? zaiParseFlat(root)
    if (windows === undefined || windows.length === 0) {
      throw new SourceError('parse', 'z.ai quota response contains no usable 5h/7d window')
    }
    return { balances: [], windows }
  },
}

// --- Kimi / Moonshot ---

const MOONSHOT_CN = 'https://api.moonshot.cn'
const MOONSHOT_GLOBAL = 'https://api.moonshot.ai'
const KIMI_CODE_CN = 'https://api.kimi.com'
const KIMI_CODE_GLOBAL = 'https://api.kimi.ai'
const KIMI_RANK = { '5h': 0, '1d': 1, '7d': 2, month: 3, 'month-code': 4 }

function kimiPercentFrom(record) {
  const limit = toFiniteNumber(record.limit)
  if (limit === undefined || limit <= 0) return null
  const used = toFiniteNumber(record.used)
  if (used !== undefined && used >= 0) return clampPercent(Math.min(1, used / limit) * 100)
  const remaining = toFiniteNumber(record.remaining)
  if (remaining !== undefined && remaining >= 0 && remaining <= limit) return clampPercent(((limit - remaining) / limit) * 100)
  return null
}

function kimiWindowIdFrom(win) {
  if (win === undefined) return undefined
  const unit = typeof win.timeUnit === 'string' ? win.timeUnit.trim().toLowerCase().replace(/^time_unit_/, '') : ''
  const duration = toFiniteNumber(win.duration)
  if (!unit || duration === undefined || duration <= 0) return undefined
  if (unit.startsWith('hour')) return duration % 24 === 0 ? (duration / 24) + 'd' : duration + 'h'
  if (unit.startsWith('day')) return duration === 7 ? '7d' : duration + 'd'
  if (unit.startsWith('week')) return duration === 1 ? '7d' : (duration * 7) + 'd'
  if (unit.startsWith('minute')) return kimiWindowIdFrom({ duration: duration / 60, timeUnit: 'hour' })
  if (unit.startsWith('month')) return '30d'
  return duration + unit.slice(0, 4)
}

function kimiRejectError(root) {
  if (root?.error != null || root?.status === false || (root?.code !== undefined && root.code !== 0 && root.code !== '0')) {
    throw new SourceError('parse', 'Kimi response contains an API error')
  }
}

const sourceKimi = {
  id: 'kimi',
  displayName: 'Kimi / Moonshot',
  modes: ['api', 'coding-plan'],
  credentialRefs: (mode) => (
    mode === 'coding-plan'
      ? ['KIMI_CODING_API_KEY', 'KIMI_API_KEY', 'MOONSHOT_API_KEY']
      : ['MOONSHOT_API_KEY', 'MOONSHOTAI_API_KEY', 'MOONSHOTAI_CN_API_KEY', 'KIMI_API_KEY']
  ),
  defaultBaseUrl: (mode) => (mode === 'coding-plan' ? KIMI_CODE_CN : MOONSHOT_CN),
  request(input) {
    const codingPlan = input.mode === 'coding-plan'
    const normalized = normalizeBaseUrl(input.baseUrl) ?? (codingPlan ? KIMI_CODE_CN : MOONSHOT_CN)
    const base = codingPlan ? normalized.replace(/\/coding$/i, '') : normalized
    return {
      url: codingPlan ? base + '/coding/v1/usages' : base + '/v1/users/me/balance',
      headers: {
        authorization: 'Bearer ' + input.apiKey,
        accept: 'application/json',
        ...(codingPlan ? { 'user-agent': 'KimiCLI/1.6' } : {}),
      },
      redirect: 'error',
    }
  },
  fallbackRequests(input) {
    if (input.pinnedBaseUrl === true) return []
    const codingPlan = input.mode === 'coding-plan'
    const normalized = normalizeBaseUrl(input.baseUrl)
    if (normalized !== undefined) {
      let host
      try { host = new URL(normalized).hostname } catch { host = undefined }
      if (!host || !/(^|\.)(api\.kimi\.(com|ai)|api\.moonshot\.(cn|ai))$/i.test(host)) return []
    }
    const base = normalized === undefined
      ? (codingPlan ? KIMI_CODE_CN : MOONSHOT_CN)
      : (codingPlan ? normalized.replace(/\/coding$/i, '') : normalized)
    const mirror = codingPlan
      ? (base === KIMI_CODE_GLOBAL ? KIMI_CODE_CN : KIMI_CODE_GLOBAL)
      : (base === MOONSHOT_GLOBAL ? MOONSHOT_CN : MOONSHOT_GLOBAL)
    if (mirror === base) return []
    return [sourceKimi.request({ ...input, baseUrl: mirror })]
  },
  parse(payload, mode, input) {
    const root = ubAsRecord(payload)
    if (root === undefined) throw new SourceError('parse', 'Kimi response is not a JSON object')
    kimiRejectError(root)
    if (mode !== 'coding-plan') {
      const nested = ubAsRecord(root.data)
      let value
      for (const c of [root.available_balance, root.balance, root.cash_balance, nested?.available_balance, nested?.balance]) {
        const parsed = toFiniteNumber(c)
        if (parsed !== undefined) { value = parsed; break }
      }
      if (value === undefined || value < 0) throw new SourceError('parse', 'Moonshot balance response contains no usable balance field')
      const declared = root.currency ?? nested?.currency
      let currency = 'CNY'
      if (typeof declared === 'string' && declared.trim()) {
        currency = declared.trim().toUpperCase()
      } else {
        try { currency = new URL(input?.baseUrl ?? '').hostname.endsWith('.moonshot.ai') ? 'USD' : 'CNY' } catch { currency = 'CNY' }
      }
      return { balances: [{ amount: Math.round(value * 100) / 100, currency }], windows: [] }
    }
    const found = new Map()
    const usages = ubAsRecord(root.usages)
    for (const [field, id] of [['limit_5h', '5h'], ['limit_7d', '7d'], ['limit_month_total', 'month'], ['limit_month_code', 'month-code']]) {
      const pool = ubAsRecord(usages?.[field])
      const ratio = toFiniteNumber(pool?.used_ratio)
      if (ratio === undefined || ratio < 0) continue
      const usedPercent = clampPercent(Math.min(1, ratio) * 100)
      const resetsAt = normalizeResetAt(pool?.reset_time)
      found.set(id, resetsAt === undefined ? { id, usedPercent } : { id, usedPercent, resetsAt })
    }
    const usage = ubAsRecord(root.usage)
    if (usage !== undefined && !found.has('7d')) {
      const usedPercent = kimiPercentFrom(usage)
      if (usedPercent !== null) {
        const resetsAt = normalizeResetAt(usage.resetTime ?? usage.reset_at ?? usage.resetsAt)
        found.set('7d', resetsAt === undefined ? { id: '7d', usedPercent } : { id: '7d', usedPercent, resetsAt })
      }
    }
    const limits = Array.isArray(root.limits) ? root.limits : []
    for (const raw of limits) {
      const row = ubAsRecord(raw)
      const detail = ubAsRecord(row?.detail)
      if (detail === undefined) continue
      const usedPercent = kimiPercentFrom(detail)
      if (usedPercent === null) continue
      const id = kimiWindowIdFrom(ubAsRecord(row?.window))
      if (id === undefined || found.has(id)) continue
      const resetsAt = normalizeResetAt(detail.resetTime ?? detail.reset_at ?? detail.resetsAt)
      found.set(id, resetsAt === undefined ? { id, usedPercent } : { id, usedPercent, resetsAt })
    }
    if (found.size === 0) throw new SourceError('parse', 'Kimi Code usage response contains no usable quota window')
    const windows = [...found.values()].sort((a, b) => (KIMI_RANK[a.id] ?? 99) - (KIMI_RANK[b.id] ?? 99))
    return { balances: [], windows }
  },
}

// --- MiniMax ---

const MINIMAX_CN = 'https://api.minimax.cn'
const MINIMAX_GLOBAL = 'https://api.minimax.io'
const MINIMAX_AUTH_CODES = new Set([1003, 1004, 1016])
const MINIMAX_WINDOW_MAX_SEC = { '5h': 5 * 3600, '7d': 7 * 24 * 3600 }

function minimaxRegionRoot(baseUrl) {
  const normalized = normalizeBaseUrl(baseUrl)
  if (normalized === undefined) return undefined
  const withoutAnthropic = normalized.replace(/\/anthropic$/i, '')
  try {
    const url = new URL(withoutAnthropic)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return withoutAnthropic
    if (url.hostname === 'api.minimaxi.com' || url.hostname === 'www.minimaxi.com') return MINIMAX_CN
    if (/(^|\.)minimax\.io$/i.test(url.hostname)) return MINIMAX_GLOBAL
    if (/(^|\.)minimax\.cn$/i.test(url.hostname)) return MINIMAX_CN
  } catch {
    return withoutAnthropic
  }
  return withoutAnthropic
}

function minimaxRequestsAt(root, apiKey) {
  const headers = { authorization: 'Bearer ' + apiKey, accept: 'application/json' }
  if (apiKey.trim().startsWith('sk-api-')) {
    return [{ url: root + '/account/query_balance', headers, redirect: 'error' }]
  }
  return [
    { url: root + '/backend/account/token_plan/remains_percent', headers, redirect: 'error' },
    { url: root + '/v1/token_plan/remains', headers, redirect: 'error' },
  ]
}

function minimaxPercentPoints(value) {
  const raw = typeof value === 'string' ? value.trim().replace(/%$/, '').trim() : value
  const parsed = toFiniteNumber(raw)
  return parsed === undefined || parsed < 0 ? undefined : clampPercent(parsed)
}

function minimaxWindowFrom(row, prefix, id, now) {
  const status = toFiniteNumber(row[prefix + '_status'])
  if (status === 3) return undefined
  const used = minimaxPercentPoints(row[prefix + '_used_percent'])
  const remaining = minimaxPercentPoints(row[prefix + '_remaining_percent'])
  let usedPercent = used ?? (remaining === undefined ? undefined : clampPercent(100 - remaining))
  if (usedPercent === undefined) {
    const total = toFiniteNumber(row[prefix + '_total_count'])
    const count = toFiniteNumber(row[prefix + '_usage_count'])
    if (total !== undefined && total > 0 && count !== undefined && count >= 0 && count <= total) {
      usedPercent = clampPercent(((total - count) / total) * 100)
    } else if (status === 2) {
      usedPercent = 100
    }
  }
  if (usedPercent === undefined) return undefined
  let resetsAt = normalizeResetAt(row[id === '5h' ? 'end_time' : 'weekly_end_time'])
  if (resetsAt === undefined) {
    const remains = toFiniteNumber(row[id === '5h' ? 'remains_time' : 'weekly_remains_time'])
    if (remains !== undefined && remains > 0 && typeof now === 'number' && Number.isFinite(now)) {
      resetsAt = Math.round(now + (remains > MINIMAX_WINDOW_MAX_SEC[id] ? remains : remains * 1000))
    }
  }
  return resetsAt === undefined ? { id, usedPercent } : { id, usedPercent, resetsAt }
}

const sourceMiniMax = {
  id: 'minimax',
  displayName: 'MiniMax',
  modes: ['coding-plan'],
  credentialRefs: () => ['MINIMAX_CN_API_KEY', 'MINIMAX_API_KEY'],
  defaultBaseUrl: () => MINIMAX_CN,
  request(input) {
    return minimaxRequestsAt(minimaxRegionRoot(input.baseUrl) ?? MINIMAX_CN, input.apiKey)[0]
  },
  fallbackRequests(input) {
    const primaryRoot = minimaxRegionRoot(input.baseUrl) ?? MINIMAX_CN
    const requests = minimaxRequestsAt(primaryRoot, input.apiKey)
    const sameOrigin = requests.slice(1)
    if (input.pinnedBaseUrl === true) return sameOrigin
    let host
    if (input.baseUrl !== undefined && input.baseUrl.trim() !== '') {
      try { host = new URL(input.baseUrl).hostname } catch { host = null }
    }
    if (host === null || (host !== undefined && !/(^|\.)(minimax\.(cn|io)|minimaxi\.com)$/i.test(host))) return []
    if (host !== undefined) return sameOrigin
    const mirrorRoot = primaryRoot === MINIMAX_GLOBAL ? MINIMAX_CN : MINIMAX_GLOBAL
    const seen = new Set([requests[0].url])
    return [...sameOrigin, ...minimaxRequestsAt(mirrorRoot, input.apiKey)].filter((req) => {
      if (seen.has(req.url)) return false
      seen.add(req.url)
      return true
    })
  },
  parse(payload, _mode, input) {
    const root = ubAsRecord(payload)
    if (root === undefined) throw new SourceError('parse', 'MiniMax response is not a JSON object')
    const baseResp = ubAsRecord(root.base_resp)
    const baseCode = toFiniteNumber(baseResp?.status_code)
    if (baseCode !== undefined && baseCode !== 0) {
      const msg = typeof baseResp?.status_msg === 'string' && baseResp.status_msg.trim() ? baseResp.status_msg.trim() : 'MiniMax error ' + baseCode
      throw new SourceError(MINIMAX_AUTH_CODES.has(baseCode) ? 'auth' : 'http', msg)
    }
    const errObj = ubAsRecord(root.error)
    if (errObj !== undefined) {
      const errCode = toFiniteNumber(errObj.code)
      const msg = typeof errObj.message === 'string' && errObj.message.trim() ? errObj.message.trim() : 'MiniMax error ' + (errCode ?? 'unknown')
      throw new SourceError(errCode !== undefined && MINIMAX_AUTH_CODES.has(errCode) ? 'auth' : 'http', msg)
    }
    const data = ubAsRecord(root.data)
    const amount = toFiniteNumber(root.available_amount ?? data?.available_amount)
    if (amount !== undefined) {
      const rawCur = root.currency ?? data?.currency
      let currency = 'CNY'
      if (typeof rawCur === 'string' && rawCur.trim()) {
        currency = rawCur.trim().toUpperCase()
      } else {
        try { currency = new URL(input?.baseUrl ?? '').hostname.endsWith('.minimax.io') ? 'USD' : 'CNY' } catch { currency = 'CNY' }
      }
      return { balances: [{ amount, currency }], windows: [] }
    }
    const remains = Array.isArray(root.model_remains)
      ? root.model_remains
      : (Array.isArray(data?.model_remains) ? data.model_remains : undefined)
    if (remains !== undefined) {
      const rows = remains.map(ubAsRecord).filter(Boolean)
      const row = rows.find((r) => r.model_name === 'general') ?? rows[0]
      if (row !== undefined) {
        const windows = [
          minimaxWindowFrom(row, 'current_interval', '5h', input?.now),
          minimaxWindowFrom(row, 'current_weekly', '7d', input?.now),
        ].filter(Boolean)
        if (windows.length > 0) return { balances: [], windows }
      }
    }
    throw new SourceError('parse', 'MiniMax response contains no usable balance or quota window')
  },
}

// --- Sub2API ---

const SUB2API_RANK = { '5h': 0, '1d': 1, '7d': 2, '30d': 3 }

function sub2apiWindowId(raw) {
  if (typeof raw !== 'string') return undefined
  const key = raw.trim().toLowerCase()
  if (!key) return undefined
  if (key === '5h') return '5h'
  if (key === '1d' || key === '24h') return '1d'
  if (key === '7d' || key === '168h') return '7d'
  if (key === '30d' || key === '1mo') return '30d'
  return /^[a-z0-9.]+$/.test(key) ? key : undefined
}

const sourceSub2Api = {
  id: 'sub2api',
  displayName: 'Sub2API',
  modes: ['api', 'coding-plan'],
  requiresBaseUrl: true,
  credentialRefs: () => ['SUB2API_API_KEY'],
  defaultBaseUrl: () => undefined,
  request(input) {
    const base = normalizeBaseUrl(input.baseUrl)
    if (base === undefined) throw new SourceError('config', 'Sub2API requires the base URL of your own instance')
    return {
      url: base + '/v1/usage',
      headers: { authorization: 'Bearer ' + input.apiKey, accept: 'application/json' },
    }
  },
  parse(payload) {
    const root = ubAsRecord(payload)
    if (root === undefined) throw new SourceError('parse', 'Sub2API usage response is not a JSON object')
    const curOf = (v) => (typeof v === 'string' && v.trim() ? v.trim().toUpperCase() : 'USD')
    const balances = []
    const windows = new Map()
    const quota = ubAsRecord(root.quota)
    const quotaRemaining = quota === undefined ? undefined : toFiniteNumber(quota.remaining)
    const quotaLimit = quota === undefined ? undefined : toFiniteNumber(quota.limit)
    if (quotaRemaining !== undefined && quotaRemaining >= 0 && quotaLimit !== undefined && quotaLimit > 0) {
      balances.push({ amount: quotaRemaining, currency: curOf(quota.unit ?? root.unit) })
    } else {
      const wallet = toFiniteNumber(root.balance)
      if (wallet !== undefined && wallet >= 0) balances.push({ amount: wallet, currency: curOf(root.unit) })
    }
    const rateLimits = Array.isArray(root.rate_limits) ? root.rate_limits : []
    for (const raw of rateLimits) {
      const entry = ubAsRecord(raw)
      if (entry === undefined) continue
      const id = sub2apiWindowId(entry.window)
      if (id === undefined || windows.has(id)) continue
      const cap = toFiniteNumber(entry.limit)
      const spent = toFiniteNumber(entry.used)
      if (cap === undefined || cap <= 0 || spent === undefined) continue
      const resetsAt = normalizeResetAt(entry.reset_at ?? entry.resetAt)
      const usedPercent = clampPercent((spent / cap) * 100)
      windows.set(id, resetsAt === undefined ? { id, usedPercent } : { id, usedPercent, resetsAt })
    }
    const sub = ubAsRecord(root.subscription)
    if (sub !== undefined) {
      for (const [prefix, id] of [['daily', '1d'], ['weekly', '7d'], ['monthly', '30d']]) {
        if (windows.has(id)) continue
        const cap = toFiniteNumber(sub[prefix + '_limit_usd'])
        const spent = toFiniteNumber(sub[prefix + '_usage_usd'])
        if (cap === undefined || cap <= 0 || spent === undefined) continue
        windows.set(id, { id, usedPercent: clampPercent((spent / cap) * 100) })
      }
    }
    const sorted = [...windows.values()].sort((a, b) => (SUB2API_RANK[a.id] ?? 99) - (SUB2API_RANK[b.id] ?? 99))
    if (balances.length === 0 && sorted.length === 0) {
      throw new SourceError('parse', 'Sub2API usage response carries neither balance nor quota window')
    }
    return { balances, windows: sorted }
  },
}

// --- RouterHub ---

const sourceRouterHub = {
  id: 'routerhub',
  displayName: 'RouterHub',
  modes: ['api'],
  credentialRefs: () => ['ROUTERHUB_API_KEY'],
  defaultBaseUrl: () => 'https://routerhub.si',
  request(input) {
    const base = normalizeBaseUrl(input.baseUrl) ?? 'https://routerhub.si'
    return {
      url: base + '/v1/balance',
      headers: { authorization: 'Bearer ' + input.apiKey, accept: 'application/json' },
      redirect: 'error',
    }
  },
  parse(payload) {
    const root = ubAsRecord(payload)
    if (root === undefined) throw new SourceError('parse', 'RouterHub balance response is not a JSON object')
    const err = ubAsRecord(root.error)
    if (err !== undefined) {
      const code = typeof err.code === 'string' ? err.code : ''
      const msg = typeof err.message === 'string' && err.message.trim() ? err.message.trim() : 'RouterHub error ' + (code || 'unknown')
      throw new SourceError(code === 'unauthorized' || code === 'invalid_api_key' ? 'auth' : 'http', msg)
    }
    const cents = toFiniteNumber(root.available_cents)
    if (cents === undefined || cents < 0) throw new SourceError('parse', 'RouterHub balance response contains no usable available_cents')
    const currency = typeof root.currency === 'string' && root.currency.trim() ? root.currency.trim().toUpperCase() : 'USD'
    return { balances: [{ amount: cents / 100, currency }], windows: [] }
  },
}

// --- OpenAI (OAuth subscription via dsh-codex-subscription client bridge only) ---

const sourceOpenAI = {
  id: 'openai',
  displayName: 'OpenAI',
  modes: ['oauth'],
  unavailable: {
    reason: 'openai-public-api',
    billingUrl: 'https://platform.openai.com/settings/organization/billing/overview',
  },
  credentialRefs: () => [],
  defaultBaseUrl: () => 'https://api.openai.com',
  request() {
    throw new SourceError('config', 'OpenAI OAuth subscription quota is read through dsh-codex-subscription')
  },
  parse() {
    throw new SourceError('config', 'OpenAI OAuth subscription quota is read through dsh-codex-subscription')
  },
}

// --- Shared HTTP Reader ---

const DEFAULT_HTTP_TIMEOUT_MS = 15000

function ensureNotAborted(signal) {
  if (signal && signal.aborted === true) throw new SourceError('network', 'request aborted')
}

async function fetchJsonPayload(request, deps) {
  ensureNotAborted(deps.signal)
  const timeoutMs = deps.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS
  const timeout = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined
  const controller = deps.signal !== undefined && timeout !== undefined ? new AbortController() : undefined
  const abortOwner = () => controller && controller.abort(deps.signal?.reason)
  const abortTimeout = () => controller && controller.abort(timeout?.reason)
  if (controller !== undefined) {
    deps.signal.addEventListener('abort', abortOwner, { once: true })
    timeout.addEventListener('abort', abortTimeout, { once: true })
  }
  const signal = controller ? controller.signal : (deps.signal ?? timeout)
  try {
    let response
    try {
      response = await deps.fetch(request.url, {
        headers: request.headers,
        ...(signal === undefined ? {} : { signal }),
        ...(request.redirect === undefined ? {} : { redirect: request.redirect }),
      })
    } catch (error) {
      throw new SourceError('network', error instanceof Error ? error.message : String(error))
    }
    ensureNotAborted(deps.signal)
    ensureNotAborted(signal)
    if (!response.ok) {
      const kind = response.status === 401 || response.status === 403 ? 'auth' : 'http'
      throw new SourceError(kind, 'HTTP ' + response.status)
    }
    try {
      const payload = await response.json()
      ensureNotAborted(deps.signal)
      ensureNotAborted(signal)
      return payload
    } catch (error) {
      if (error instanceof SyntaxError) throw new SourceError('parse', 'invalid JSON: ' + error.message)
      throw new SourceError('network', error instanceof Error ? error.message : String(error))
    }
  } finally {
    if (deps.signal) deps.signal.removeEventListener('abort', abortOwner)
    if (timeout) timeout.removeEventListener('abort', abortTimeout)
  }
}

async function readHttpUsage(input, deps) {
  ensureNotAborted(deps.signal)
  const requestInput = {
    mode: input.mode,
    apiKey: input.apiKey,
    now: deps.now ? deps.now() : Date.now(),
    ...(input.baseUrl === undefined ? {} : { baseUrl: input.baseUrl }),
    ...(input.pinnedBaseUrl === true ? { pinnedBaseUrl: true } : {}),
  }
  const candidates = [
    input.source.request(requestInput),
    ...(input.source.fallbackRequests ? input.source.fallbackRequests(requestInput) : []),
  ]
  const failures = []
  for (let i = 0; i < candidates.length; i++) {
    const req = candidates[i]
    ensureNotAborted(deps.signal)
    try {
      const payload = await fetchJsonPayload(req, deps)
      ensureNotAborted(deps.signal)
      return input.source.parse(payload, input.mode, { ...requestInput, baseUrl: ubOriginOf(req.url) ?? requestInput.baseUrl })
    } catch (error) {
      ensureNotAborted(deps.signal)
      const failure = error instanceof SourceError ? error : new SourceError('network', error instanceof Error ? error.message : String(error))
      failures.push(failure)
    }
  }
  throw failures.find((f) => f.kind !== 'network') ?? failures[0] ?? new SourceError('network', 'no endpoint tried')
}

function createTargetReader(deps) {
  return (target, credentials, source, signal) =>
    readHttpUsage(
      {
        source,
        mode: target.mode,
        apiKey: credentials.apiKey,
        ...(credentials.baseUrl === undefined ? {} : { baseUrl: credentials.baseUrl }),
        ...(credentials.baseUrlPinned === true ? { pinnedBaseUrl: true } : {}),
      },
      signal === undefined ? deps : { ...deps, signal },
    )
}

// --- src/host/source-antigravity.js ---
// Host-side Antigravity quota adapter running the official local `agy` CLI.
// Preserves sanitized environment stripping, executable path validation,
// Windows .cmd safe launching, process-tree cancellation, and dual-pool parsing.






const AGY_DEFAULT_BASE_URL = 'https://antigravity.google'
const AGY_DEFAULT_TIMEOUT_MS = 15000
const AGY_MAX_OUTPUT_BYTES = 1024 * 1024

const AGY_DROP_EXACT_ENV = new Set([
  'CLOUD_CODE_URL',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'XAI_API_KEY',
  'ACP_BACKEND',
  'ELECTRON_RUN_AS_NODE',
])

const AGY_DROP_PREFIX_ENV = ['DS_BOT_', 'DSH_', 'DEEPSEEK_', 'ANTIGRAVITY_', 'AGY_']

const AGY_WINDOW_RANK = {
  'gemini-5h': 0,
  'gemini-7d': 1,
  '3p-5h': 2,
  '3p-7d': 3,
  '5h': 4,
  '1d': 5,
  '7d': 6,
  '30d': 7,
}

function agyHasControlChars(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function agyDefaultIsFile(filePath) {
  try {
    return statSync(filePath).isFile()
  } catch {
    return false
  }
}

function agyIsPosixShebangScript(filePath) {
  let fd
  try {
    fd = openSync(filePath, 'r')
    const head = Buffer.alloc(2)
    const bytes = readSync(fd, head, 0, 2, 0)
    return bytes === 2 && head[0] === 0x23 && head[1] === 0x21
  } catch {
    return false
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd) } catch {}
    }
  }
}

function isAllowedAgyExecutablePath(filePath, platform = process.platform) {
  if (typeof filePath !== 'string' || agyHasControlChars(filePath)) return false
  const trimmed = filePath.trim()
  if (trimmed === '') return false
  if (/^(?:\\\\|\/\/)/.test(trimmed)) return false
  const base = trimmed.split(/[\\/]/).pop() ?? ''
  return platform === 'win32' || /^[A-Za-z]:[\\/]/.test(trimmed)
    ? /^agy(?:\.(?:exe|cmd))?$/i.test(base)
    : base === 'agy'
}

function agyEnvValue(env, name) {
  const upper = name.toUpperCase()
  for (const [key, value] of Object.entries(env)) {
    if (key.toUpperCase() === upper && typeof value === 'string' && value.trim() !== '') {
      return value.trim()
    }
  }
  return undefined
}

function buildAgyEnv(baseEnv = process.env) {
  const clean = {}
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined) continue
    const upper = key.toUpperCase()
    if (AGY_DROP_EXACT_ENV.has(upper)) continue
    if (AGY_DROP_PREFIX_ENV.some((prefix) => upper.startsWith(prefix))) continue
    clean[key] = value
  }
  return clean
}

function resolveAgyExecutable(options = {}) {
  const isFile = options.isFile ?? agyDefaultIsFile
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const userHome = options.home ?? homedir()

  if (options.agyPath !== undefined) {
    if (!isAllowedAgyExecutablePath(options.agyPath, platform)) return undefined
    const trimmed = options.agyPath.trim()
    if (!isFile(trimmed)) return undefined
    if (platform === 'win32' && options.isFile === undefined && !/\.(?:exe|cmd)$/i.test(trimmed) && agyIsPosixShebangScript(trimmed)) {
      return undefined
    }
    return trimmed
  }

  const names = platform === 'win32' ? ['agy.exe', 'agy.cmd', 'agy'] : ['agy']
  const dirs = []
  const pathEnv = agyEnvValue(env, 'PATH')
  if (pathEnv !== undefined) {
    for (const part of pathEnv.split(platform === 'win32' ? ';' : delimiter)) {
      const cleaned = part.trim().replace(/^"(.*)"$/, '$1')
      if (cleaned !== '') dirs.push(cleaned)
    }
  }

  if (platform === 'win32') {
    const localAppData = agyEnvValue(env, 'LOCALAPPDATA') ?? join(userHome, 'AppData', 'Local')
    const appData = agyEnvValue(env, 'APPDATA') ?? join(userHome, 'AppData', 'Roaming')
    dirs.push(
      join(localAppData, 'agy', 'bin'),
      join(appData, 'Antigravity', 'bin'),
      join(userHome, '.gemini', 'antigravity', 'bin'),
      join(userHome, '.local', 'bin'),
    )
  } else {
    dirs.push(
      join(userHome, '.local', 'bin'),
      join(userHome, '.gemini', 'antigravity', 'bin'),
      '/usr/local/bin',
      '/opt/homebrew/bin',
    )
  }

  const seen = new Set()
  for (const dir of dirs) {
    const key = platform === 'win32' ? dir.toLowerCase() : dir
    if (seen.has(key)) continue
    seen.add(key)
    for (const name of names) {
      const candidate = join(dir, name)
      if (!isFile(candidate)) continue
      if (platform === 'win32' && name === 'agy' && options.isFile === undefined && agyIsPosixShebangScript(candidate)) {
        continue
      }
      return candidate
    }
  }
  return undefined
}

function agyKillProcessTree(pid, fallback) {
  if (process.platform === 'win32' && pid !== undefined && Number.isSafeInteger(pid) && pid > 0) {
    try {
      const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      killer.once('error', fallback)
      killer.unref()
      return
    } catch {
      // fall through
    }
  }
  fallback()
}

function agyQuoteWinCmdArg(arg) {
  if (/^[A-Za-z0-9_./:-]+$/.test(arg)) return arg
  return '"' + arg.replace(/"/g, '""') + '"'
}

function agyDefaultExec(executable, args, options) {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted === true) {
      resolve({ code: null, stdout: '', stderr: '', aborted: true })
      return
    }
    const isWinCmdShim = process.platform === 'win32' && /\.cmd$/i.test(executable)
    if (isWinCmdShim && /["%\r\n&|<>^]/.test(executable)) {
      reject(new Error('Refusing unsafe characters in Windows .cmd executable path'))
      return
    }
    const spawnFile = isWinCmdShim
      ? (agyEnvValue(options.env, 'ComSpec') ?? 'C:\\Windows\\System32\\cmd.exe')
      : executable
    const spawnArgs = isWinCmdShim
      ? ['/d', '/s', '/c', '""' + executable + '" ' + args.map(agyQuoteWinCmdArg).join(' ') + '"']
      : [...args]
    const child = spawn(spawnFile, spawnArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: options.env,
      shell: false,
      windowsHide: true,
      ...(isWinCmdShim ? { windowsVerbatimArguments: true } : {}),
    })

    let stdout = ''
    let stderr = ''
    let stdoutBytes = 0
    let stderrBytes = 0
    let settled = false
    let timedOut = false
    let aborted = false

    const stopChild = () => {
      agyKillProcessTree(child.pid, () => {
        try { child.kill('SIGTERM') } catch {}
      })
    }

    const timer = setTimeout(() => {
      timedOut = true
      stopChild()
    }, options.timeoutMs)

    const onAbort = () => {
      aborted = true
      stopChild()
    }
    options.signal?.addEventListener('abort', onAbort, { once: true })

    const cleanup = () => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
    }

    child.stdout?.on('data', (chunk) => {
      if (stdoutBytes >= AGY_MAX_OUTPUT_BYTES) return
      const remaining = AGY_MAX_OUTPUT_BYTES - stdoutBytes
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk
      stdoutBytes += slice.length
      stdout += slice.toString('utf8')
    })

    child.stderr?.on('data', (chunk) => {
      if (stderrBytes >= AGY_MAX_OUTPUT_BYTES) return
      const remaining = AGY_MAX_OUTPUT_BYTES - stderrBytes
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk
      stderrBytes += slice.length
      stderr += slice.toString('utf8')
    })

    child.once('error', (error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    })

    child.once('close', (code) => {
      if (settled) return
      settled = true
      cleanup()
      resolve({ code, stdout, stderr, timedOut, aborted })
    })
  })
}

function agyInferGroupPrefix(groupName, bucketId) {
  const id = (bucketId ?? '').trim().toLowerCase()
  if (id.startsWith('gemini-')) return 'gemini'
  if (id.startsWith('3p-')) return '3p'
  const name = (groupName ?? '').trim().toLowerCase()
  if (name.includes('gemini')) return 'gemini'
  if (name.includes('claude') || name.includes('gpt') || name.includes('third')) return '3p'
  return ''
}

function agyInferWindowSpan(windowField, bucketId, bucketName) {
  const raw = typeof windowField === 'string' ? windowField.trim().toLowerCase() : ''
  if (raw === '5h' || raw === 'five_hour' || raw === 'five-hour') return '5h'
  if (raw === 'weekly' || raw === 'week' || raw === '7d') return '7d'
  if (raw === 'daily' || raw === 'day' || raw === '1d') return '1d'
  if (raw === 'monthly' || raw === 'month' || raw === '30d') return '30d'

  const combined = ((typeof bucketId === 'string' ? bucketId : '') + ' ' + (typeof bucketName === 'string' ? bucketName : '')).toLowerCase()
  if (/(?:^|[-_\s])(5h|five[\s_-]?hour)(?:$|[-_\s])/.test(combined)) return '5h'
  if (/(?:^|[-_\s])(7d|week(?:ly)?)(?:$|[-_\s])/.test(combined)) return '7d'
  if (/(?:^|[-_\s])(1d|daily)(?:$|[-_\s])/.test(combined)) return '1d'
  if (/(?:^|[-_\s])(30d|month(?:ly)?)(?:$|[-_\s])/.test(combined)) return '30d'
  return undefined
}

function agyClassifyFailure(message, exitCode) {
  const clean = String(message || '').trim().slice(0, 240)
  if (/not signed in|sign in|log(?:ged)?\s*(?:in|out)|authentication|unauthenticated|expired|credentials?/i.test(clean)) {
    return new SourceError('auth', clean === '' ? 'Antigravity CLI is not signed in' : clean)
  }
  if (exitCode === 2 || /GEMINI_API_KEY|no account quota/i.test(clean)) {
    return new SourceError('config', clean === '' ? 'Antigravity account quota is unavailable' : clean)
  }
  return new SourceError('http', clean === '' ? 'agy exited with code ' + (exitCode ?? 'unknown') : clean)
}

function parseAntigravityUsage(payload) {
  const root = ubAsRecord(payload)
  if (root === undefined) throw new SourceError('parse', 'agy usage output is not a JSON object')

  const status = typeof root.status === 'string' ? root.status.trim().toUpperCase() : undefined
  if (status === 'ERROR' || status === 'FAILED' || root.is_error === true) {
    const errText =
      (typeof root.error === 'string' ? root.error : undefined) ??
      (typeof ubAsRecord(root.error)?.message === 'string' ? ubAsRecord(root.error).message : undefined) ??
      (typeof root.response === 'string' ? root.response : undefined) ??
      'agy usage reported an error'
    throw agyClassifyFailure(errText)
  }

  const command = ubAsRecord(root.command)
  const data = ubAsRecord(command?.data) ?? ubAsRecord(root.data) ?? root
  const groups = Array.isArray(data.groups) ? data.groups : []

  const windowsMap = new Map()
  for (const rawGroup of groups) {
    const group = ubAsRecord(rawGroup)
    if (group === undefined) continue
    const groupName = typeof group.name === 'string' ? group.name : undefined
    const buckets = Array.isArray(group.buckets) ? group.buckets : []

    for (const rawBucket of buckets) {
      const bucket = ubAsRecord(rawBucket)
      if (bucket === undefined) continue
      const remaining = toFiniteNumber(bucket.remaining_fraction ?? bucket.remainingFraction)
      if (remaining === undefined) continue
      const span = agyInferWindowSpan(bucket.window, bucket.id, bucket.name)
      if (span === undefined) continue
      const prefix = agyInferGroupPrefix(groupName, typeof bucket.id === 'string' ? bucket.id : undefined)
      const id = prefix === '' ? span : prefix + '-' + span
      if (windowsMap.has(id)) continue
      const clampedRemaining = Math.min(1, Math.max(0, remaining))
      const usedPercent = clampPercent((1 - clampedRemaining) * 100)
      const parsedReset = normalizeResetAt(bucket.reset_time ?? bucket.resetTime)
      const resetsAt = parsedReset !== undefined && parsedReset > 0 ? parsedReset : undefined
      windowsMap.set(id, resetsAt === undefined ? { id, usedPercent } : { id, usedPercent, resetsAt })
    }
  }

  const balances = []
  const credits = ubAsRecord(data.credits)
  const creditBalance = toFiniteNumber(credits?.balance ?? credits?.remaining)
  if (creditBalance !== undefined && creditBalance > 0) {
    const unit = typeof credits?.currency === 'string' && credits.currency.trim() !== '' ? credits.currency.trim().toUpperCase() : 'USD'
    balances.push({ amount: creditBalance, currency: unit, label: 'AI Credits' })
  }

  const windows = [...windowsMap.values()].sort((a, b) => (AGY_WINDOW_RANK[a.id] ?? 99) - (AGY_WINDOW_RANK[b.id] ?? 99))
  if (windows.length === 0 && balances.length === 0) {
    throw new SourceError('parse', 'agy usage output contains no usable quota windows')
  }
  return { balances, windows }
}

function agyParseJsonStdout(stdout) {
  const trimmed = String(stdout || '').trim()
  if (trimmed === '') throw new SourceError('parse', 'agy usage returned empty stdout')
  try {
    return JSON.parse(trimmed)
  } catch {
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('{'))
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      try { return JSON.parse(lines[i]) } catch {}
    }
    throw new SourceError('parse', 'agy usage output is not valid JSON')
  }
}

async function readAntigravityUsage(options = {}) {
  const executable = resolveAgyExecutable(options)
  if (executable === undefined) {
    throw new SourceError('config', 'agy CLI not found; install Antigravity CLI or configure agy path')
  }

  const exec = options.exec ?? agyDefaultExec
  const env = buildAgyEnv(options.env ?? process.env)
  const timeoutMs = options.timeoutMs ?? AGY_DEFAULT_TIMEOUT_MS

  const runOnce = async (args) => {
    try {
      return await exec(executable, args, { env, timeoutMs, ...(options.signal === undefined ? {} : { signal: options.signal }) })
    } catch (error) {
      if (error && error.code === 'ENOENT') throw new SourceError('config', 'agy CLI executable not found')
      throw new SourceError('network', error instanceof Error ? error.message : String(error))
    }
  }

  let result = await runOnce(['usage', '--json'])
  if (result.aborted === true) throw new SourceError('network', 'agy usage request aborted')
  if (result.timedOut === true) throw new SourceError('network', 'agy usage timed out')

  if (
    result.code !== 0 &&
    /unknown (?:command|subcommand|flag)|unrecognized|usage of agy/i.test((result.stderr || '') + '\n' + (result.stdout || ''))
  ) {
    result = await runOnce(['-p', '/usage', '--output-format', 'json'])
    if (result.aborted === true) throw new SourceError('network', 'agy usage request aborted')
    if (result.timedOut === true) throw new SourceError('network', 'agy usage timed out')
  }

  if (result.code !== 0) {
    const trimmedStdout = String(result.stdout || '').trim()
    if (trimmedStdout.startsWith('{')) {
      try {
        return parseAntigravityUsage(JSON.parse(trimmedStdout))
      } catch (error) {
        if (error instanceof SourceError) throw error
      }
    }
    throw agyClassifyFailure(result.stderr || result.stdout, result.code)
  }

  return parseAntigravityUsage(agyParseJsonStdout(result.stdout))
}

const sourceAntigravity = {
  id: 'antigravity',
  displayName: 'Antigravity',
  modes: ['account'],
  requiresApiKey: false,
  credentialRefs: () => [],
  defaultBaseUrl: () => AGY_DEFAULT_BASE_URL,
  request() {
    throw new SourceError('config', 'Antigravity quota queries run through the official local agy CLI')
  },
  parse(payload) {
    return parseAntigravityUsage(payload)
  },
}

// --- src/host/source-ccswitch.js ---
// Host-side CCSwitch Claude Code balance adapter.
// Reads local ~/.cc-switch/cc-switch.db via Node's built-in `node:sqlite`
// (with WAL-safe read-only temp snapshot fallback & legacy config.json fallback)
// and executes provider `usage_script` inside a hardened null-prototype `node:vm` sandbox.







const CCS_DEFAULT_BASE_URL = 'https://api.anthropic.com'
const CCS_CLAUDE_APP_TYPES = new Set(['claude', 'claude-desktop'])
const CCS_SCRIPT_TIMEOUT_MS = 5000
const CCS_DEFAULT_HTTP_TIMEOUT_MS = 10000
const CCS_MAX_HTTP_TIMEOUT_MS = 15000
const CCS_MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const CCS_WINDOW_RANK = { '5h': 0, '1d': 1, '7d': 2, '30d': 3 }

function ccsParseJson(text) {
  if (typeof text !== 'string' || text.trim() === '') return undefined
  try { return JSON.parse(text) } catch { return undefined }
}

function ccsNonEmpty(...candidates) {
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim() !== '') return c.trim()
  }
  return undefined
}

function ccsSha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function ccsNormalizeUrl(url) {
  if (url === undefined) return undefined
  const trimmed = String(url).trim().replace(/\/+$/, '')
  if (trimmed === '') return undefined
  try {
    const parsed = new URL(trimmed)
    const pathname = parsed.pathname.replace(/\/+$/, '').replace(/\/v\d+(?:beta)?$/i, '')
    return parsed.origin.toLowerCase() + pathname.toLowerCase()
  } catch {
    return trimmed.toLowerCase()
  }
}

function ccsSlugify(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function ccsCompactLabel(name) {
  const head = String(name || '').split(/\s*[·|]\s*/)[0]?.trim() || String(name || '').trim()
  return head.length <= 24 ? head : head.slice(0, 23).trimEnd() + '…'
}

function ccsHasControlChars(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function isSafeCcSwitchDbPath(filePath) {
  if (typeof filePath !== 'string' || ccsHasControlChars(filePath)) return false
  const trimmed = filePath.trim()
  if (trimmed === '') return false
  if (/^(?:\\\\|\/\/)/.test(trimmed)) return false
  return /\.(?:db|sqlite3?)$/i.test(trimmed)
}

function resolveCcSwitchPaths(options = {}) {
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const rawDir = typeof env.CC_SWITCH_HOME === 'string' && env.CC_SWITCH_HOME.trim() !== '' ? env.CC_SWITCH_HOME : undefined
  const dir = rawDir !== undefined && !ccsHasControlChars(rawDir) && !/^(?:\\\\|\/\/)/.test(rawDir.trim()) ? rawDir.trim() : join(home, '.cc-switch')
  const rawExplicitDb =
    typeof options.dbPath === 'string' && options.dbPath.trim() !== ''
      ? options.dbPath
      : (typeof env.CC_SWITCH_DB === 'string' && env.CC_SWITCH_DB.trim() !== '' ? env.CC_SWITCH_DB : undefined)
  if (rawExplicitDb !== undefined && !isSafeCcSwitchDbPath(rawExplicitDb)) {
    throw new SourceError('config', 'CCSwitch database path must be a local .db or .sqlite file')
  }
  const database = rawExplicitDb === undefined ? join(dir, 'cc-switch.db') : rawExplicitDb.trim()
  return { database, legacy: join(dir, 'config.json'), dir }
}

function ccsFileStamp(filePath) {
  try {
    const st = statSync(filePath)
    const walPath = filePath + '-wal'
    const wal = existsSync(walPath) ? statSync(walPath) : undefined
    return st.mtimeMs + ':' + st.size + ':' + (wal ? wal.mtimeMs + ':' + wal.size : '0')
  } catch {
    return 'missing'
  }
}

function ccsExtractUsageScript(meta) {
  const raw = ubAsRecord(meta?.usage_script) ?? ubAsRecord(meta?.usageScript)
  if (raw === undefined) return undefined
  const code = typeof raw.code === 'string' ? raw.code.trim() : ''
  if (code === '') return undefined
  const enabled = raw.enabled === true
  const rawTimeout = toFiniteNumber(raw.timeout)
  const timeoutSeconds = rawTimeout !== undefined && rawTimeout > 0 ? Math.min(30, rawTimeout) : CCS_DEFAULT_HTTP_TIMEOUT_MS / 1000
  const apiKey = ccsNonEmpty(raw.apiKey, raw.usageApiKey, raw.api_key)
  const baseUrl = ccsNonEmpty(raw.baseUrl, raw.usageBaseUrl, raw.base_url)
  const accessToken = ccsNonEmpty(raw.accessToken, raw.usageAccessToken, raw.access_token)
  const userId = ccsNonEmpty(raw.userId, raw.usageUserId, raw.user_id)
  return {
    enabled,
    code,
    timeoutSeconds,
    ...(apiKey === undefined ? {} : { apiKey }),
    ...(baseUrl === undefined ? {} : { baseUrl }),
    ...(accessToken === undefined ? {} : { accessToken }),
    ...(userId === undefined ? {} : { userId }),
  }
}

function ccsNormalizeProviderRow(row) {
  const appType = ccsNonEmpty(row.app_type, row.appType)
  if (appType === undefined || !CCS_CLAUDE_APP_TYPES.has(appType)) return undefined
  const id = ccsNonEmpty(row.id)
  if (id === undefined) return undefined
  const name = ccsNonEmpty(row.name, id) ?? id
  const config = ubAsRecord(typeof row.settings_config === 'string' ? ccsParseJson(row.settings_config) : (row.settings_config ?? row.settingsConfig))
  const env = ubAsRecord(config?.env)
  const meta = ubAsRecord(typeof row.meta === 'string' ? ccsParseJson(row.meta) : row.meta)
  const baseUrl = ccsNonEmpty(env?.ANTHROPIC_BASE_URL, config?.baseUrl, config?.baseURL)
  const apiKey = ccsNonEmpty(env?.ANTHROPIC_AUTH_TOKEN, env?.ANTHROPIC_API_KEY, config?.apiKey)
  const usageScript = ccsExtractUsageScript(meta)
  return {
    id,
    appType,
    name,
    isCurrent: Number(row.is_current ?? row.isCurrent ?? 0) === 1,
    ...(baseUrl === undefined ? {} : { baseUrl }),
    ...(apiKey === undefined ? {} : { apiKey }),
    ...(usageScript === undefined ? {} : { usageScript }),
  }
}

function ccsOpenReadOnlySnapshot(dbPath) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-is-ccswitch-'))
  const file = join(dir, 'cc-switch.db')
  copyFileSync(dbPath, file)
  for (const suffix of ['-wal', '-shm']) {
    if (existsSync(dbPath + suffix)) {
      try { copyFileSync(dbPath + suffix, file + suffix) } catch {}
    }
  }
  return { dir, file }
}

async function ccsReadSqliteRows(dbPath) {
  let DatabaseSync
  try {
    const mod = await import('node:sqlite')
    DatabaseSync = mod.DatabaseSync
  } catch {
    throw new SourceError('config', 'Current Node runtime lacks node:sqlite to read cc-switch.db')
  }
  let db
  let temp
  try {
    try {
      db = new DatabaseSync(dbPath, { readOnly: true })
    } catch {
      temp = ccsOpenReadOnlySnapshot(dbPath)
      db = new DatabaseSync(temp.file, { readOnly: true })
    }
    return db.prepare('SELECT id, app_type, name, settings_config, meta, is_current FROM providers').all()
  } finally {
    try { db?.close() } catch {}
    if (temp !== undefined) {
      try { rmSync(temp.dir, { recursive: true, force: true }) } catch {}
    }
  }
}

function ccsReadLegacyRows(filePath) {
  const raw = ubAsRecord(ccsParseJson(readFileSync(filePath, 'utf8')))
  if (raw === undefined) return []
  const current = ubAsRecord(raw.current) ?? {}
  const providers = ubAsRecord(raw.providers) ?? {}
  const rows = []
  for (const [appType, value] of Object.entries(providers)) {
    const list = Array.isArray(value) ? value : [value]
    for (const item of list) {
      const entry = ubAsRecord(item)
      if (entry === undefined) continue
      const id = ccsNonEmpty(entry.id, entry.name) ?? (appType + '-' + rows.length)
      rows.push({
        id,
        app_type: appType,
        name: entry.name ?? id,
        settings_config: entry.settingsConfig ?? entry.settings_config ?? {},
        meta: entry.meta ?? {},
        is_current: current[appType] === id ? 1 : 0,
      })
    }
  }
  return rows
}

async function loadCcSwitchProviders(options = {}) {
  const paths = resolveCcSwitchPaths(options)
  if (existsSync(paths.database)) {
    const rows = await ccsReadSqliteRows(paths.database)
    const providers = rows.map(ccsNormalizeProviderRow).filter(Boolean)
    return { source: 'database', path: paths.database, stamp: ccsFileStamp(paths.database), providers }
  }
  if (existsSync(paths.legacy)) {
    const rows = ccsReadLegacyRows(paths.legacy)
    const providers = rows.map(ccsNormalizeProviderRow).filter(Boolean)
    return { source: 'legacy-json', path: paths.legacy, stamp: ccsFileStamp(paths.legacy), providers }
  }
  return { source: 'missing', path: paths.database, stamp: 'missing', providers: [] }
}

function toCcSwitchProviderSummaries(providers) {
  return providers.map((provider) => {
    const base = ubOriginOf(provider.baseUrl)
    return {
      id: provider.id,
      appType: provider.appType,
      name: provider.name,
      ...(base === undefined ? {} : { baseUrl: base }),
      isCurrent: provider.isCurrent,
      hasUsageScript: provider.usageScript?.enabled === true,
    }
  })
}

function ccsReadLocalClaudeEnv(options) {
  if (options.claudeSettingsPath === false) return {}
  const settingsPath = options.claudeSettingsPath ?? join(options.home ?? homedir(), '.claude', 'settings.json')
  if (!existsSync(settingsPath)) return {}
  try {
    const parsed = ubAsRecord(ccsParseJson(readFileSync(settingsPath, 'utf8')))
    const env = ubAsRecord(parsed?.env)
    const baseUrl = ccsNonEmpty(env?.ANTHROPIC_BASE_URL)
    const apiKey = ccsNonEmpty(env?.ANTHROPIC_AUTH_TOKEN, env?.ANTHROPIC_API_KEY)
    return {
      ...(baseUrl === undefined ? {} : { baseUrl }),
      ...(apiKey === undefined ? {} : { apiKey }),
    }
  } catch {
    return {}
  }
}

function ccsPickCurrentClaude(providers) {
  return (
    providers.find((item) => item.appType === 'claude' && item.isCurrent && item.usageScript?.enabled === true) ??
    providers.find((item) => item.appType === 'claude' && item.isCurrent) ??
    providers.find((item) => item.isCurrent && item.usageScript?.enabled === true) ??
    providers.find((item) => item.isCurrent) ??
    providers.find((item) => item.appType === 'claude' && item.usageScript?.enabled === true)
  )
}

function matchCcSwitchProvider(input) {
  const { providers, ccswitchProviderId } = input
  if (!Array.isArray(providers) || providers.length === 0) return undefined
  if (ccswitchProviderId === '@current') return ccsPickCurrentClaude(providers)
  if (ccswitchProviderId !== undefined && ccswitchProviderId !== '') {
    return providers.find((item) => item.id === ccswitchProviderId)
  }

  let hintBaseUrl = input.baseUrl
  let hintApiKey = input.apiKey
  if (hintBaseUrl === undefined && input.providerId !== undefined && ubIsLocalClaudeCodeProvider(input.providerId)) {
    const localEnv = ccsReadLocalClaudeEnv(input.readerOptions ?? {})
    hintBaseUrl = localEnv.baseUrl
    hintApiKey = hintApiKey ?? localEnv.apiKey
  }

  const normalizedHintUrl = ccsNormalizeUrl(hintBaseUrl)
  const hintKeyHash = hintApiKey !== undefined && hintApiKey !== '' ? ccsSha256(hintApiKey) : undefined
  const providerSlug = input.providerId === undefined ? '' : ccsSlugify(input.providerId)

  if (normalizedHintUrl !== undefined) {
    const byUrl = providers.filter((item) => {
      const candidateUrl = ccsNormalizeUrl(item.baseUrl)
      return candidateUrl !== undefined && (candidateUrl === normalizedHintUrl || ubOriginOf(item.baseUrl) === ubOriginOf(hintBaseUrl))
    })
    if (byUrl.length > 0) {
      if (hintKeyHash !== undefined) {
        const keyMatched = byUrl.find((item) => item.apiKey !== undefined && ccsSha256(item.apiKey) === hintKeyHash)
        if (keyMatched !== undefined) return keyMatched
      }
      if (providerSlug !== '') {
        const slugMatched = byUrl.find((item) => {
          const nameSlug = ccsSlugify(item.name)
          const idSlug = ccsSlugify(item.id)
          return (nameSlug !== '' && providerSlug.includes(nameSlug)) || (idSlug !== '' && providerSlug.includes(idSlug))
        })
        if (slugMatched !== undefined) return slugMatched
      }
      return (
        byUrl.find((item) => item.isCurrent && item.usageScript?.enabled === true) ??
        byUrl.find((item) => item.isCurrent) ??
        byUrl.find((item) => item.usageScript?.enabled === true) ??
        byUrl[0]
      )
    }
  }
  return ccsPickCurrentClaude(providers)
}

function ccsEscapeJsString(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/'/g, "\\'")
    .replace(/`/g, '\\`')
    .replace(/\$\{/g, '\\${')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

function ccsSubstitutePlaceholders(code, vars) {
  return code.replace(/\{\{(baseUrl|apiKey|accessToken|userId)\}\}/g, (_match, key) => ccsEscapeJsString(vars[key] ?? ''))
}

function ccsIsLocalHostname(hostname) {
  const lower = hostname.toLowerCase()
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '[::1]' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.localhost')
  )
}

function ccsValidateScriptRequest(raw, allowedLocalOrigin) {
  const req = ubAsRecord(raw)
  if (req === undefined || typeof req.url !== 'string' || req.url.trim() === '') {
    throw new SourceError('parse', 'CCSwitch usage script returned an invalid request.url')
  }
  let parsed
  try { parsed = new URL(req.url.trim()) } catch {
    throw new SourceError('parse', 'CCSwitch usage script request.url is not a valid URL')
  }
  if (ccsIsLocalHostname(parsed.hostname)) {
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      allowedLocalOrigin === undefined ||
      parsed.origin.toLowerCase() !== allowedLocalOrigin.toLowerCase()
    ) {
      throw new SourceError('config', 'CCSwitch usage script local URL origin must match configured provider baseUrl')
    }
  } else if (parsed.protocol !== 'https:') {
    throw new SourceError('config', 'CCSwitch usage script only allows HTTPS URLs')
  }
  const methodRaw = typeof req.method === 'string' ? req.method.trim().toUpperCase() : 'GET'
  if (methodRaw !== 'GET' && methodRaw !== 'POST') {
    throw new SourceError('config', 'CCSwitch usage script method ' + methodRaw + ' is not allowed')
  }
  const headers = {}
  const rawHeaders = ubAsRecord(req.headers)
  if (rawHeaders !== undefined) {
    for (const [k, v] of Object.entries(rawHeaders)) {
      if (typeof v !== 'string') continue
      if (/[\r\n]/.test(k) || /[\r\n]/.test(v)) continue
      headers[k] = v
    }
  }
  if (!Object.keys(headers).some((k) => k.toLowerCase() === 'accept')) headers.accept = 'application/json'
  const body = typeof req.body === 'string'
    ? req.body
    : (req.body !== undefined && req.body !== null ? JSON.stringify(req.body) : undefined)
  return { url: parsed.href, method: methodRaw, headers, ...(body === undefined ? {} : { body }) }
}

function ccsRedactSecrets(message, secrets) {
  let out = String(message || '')
  for (const secret of secrets) {
    if (secret === undefined || secret.length === 0) continue
    out = out.replaceAll(secret, '[redacted]')
    const encoded = encodeURIComponent(secret)
    if (encoded !== secret && encoded.length > 0) out = out.replaceAll(encoded, '[redacted]')
  }
  return out
}

function ccsWindowIdFromPlanName(planName) {
  if (planName === undefined) return undefined
  const lower = planName.trim().toLowerCase()
  if (lower === '') return undefined
  if (/5\s*h|5\s*小时|five[_\s-]?hour/.test(lower)) return '5h'
  if (/1\s*d|24\s*h|日额度|每日|daily/.test(lower)) return '1d'
  if (/7\s*d|168\s*h|周额度|每周|weekly/.test(lower)) return '7d'
  if (/30\s*d|月额度|每月|monthly/.test(lower)) return '30d'
  return undefined
}

function ccsNormalizeCurrency(unit) {
  if (typeof unit !== 'string') return 'USD'
  const trimmed = unit.trim()
  if (trimmed === '' || trimmed === '$') return 'USD'
  if (trimmed === '¥' || trimmed === '元' || trimmed.toUpperCase() === 'RMB') return 'CNY'
  return trimmed.toUpperCase()
}

function normalizeCcSwitchUsageData(extracted, providerName) {
  const rows = Array.isArray(extracted) ? extracted : [extracted]
  const objects = rows.map(ubAsRecord).filter(Boolean)
  if (objects.length === 0) throw new SourceError('parse', 'CCSwitch usage script extractor returned no usable object')

  const invalidRows = objects.filter((item) => item.isValid === false)
  if (invalidRows.length === objects.length) {
    const detail = ccsNonEmpty(...invalidRows.map((item) => item.invalidMessage)) ?? 'CCSwitch usage script reported invalid key'
    throw new SourceError('auth', detail)
  }

  const balances = []
  const windows = new Map()
  let note

  for (const row of objects) {
    if (row.isValid === false) continue
    const planName = ccsNonEmpty(row.planName)
    const extra = ccsNonEmpty(row.extra)
    const unitRaw = typeof row.unit === 'string' ? row.unit.trim() : ''
    const remaining = toFiniteNumber(row.remaining)
    const used = toFiniteNumber(row.used)
    const total = toFiniteNumber(row.total)

    const periodicId = ccsWindowIdFromPlanName(planName)
    const computedUsedPercent = total !== undefined && total > 0
      ? (used !== undefined && used >= 0
          ? clampPercent((used / total) * 100)
          : (remaining !== undefined && remaining >= 0 && remaining <= total
              ? clampPercent(((total - remaining) / total) * 100)
              : null))
      : null

    if (periodicId !== undefined && computedUsedPercent !== null) {
      if (!windows.has(periodicId)) windows.set(periodicId, { id: periodicId, usedPercent: computedUsedPercent })
      continue
    }

    if (unitRaw === '%') {
      const percent = used !== undefined && used >= 0
        ? clampPercent(used)
        : (remaining !== undefined && remaining >= 0 && remaining <= 100
            ? clampPercent(100 - remaining)
            : computedUsedPercent)
      if (percent !== null) {
        const id = periodicId ?? planName ?? 'quota'
        if (!windows.has(id)) windows.set(id, { id, usedPercent: percent })
        continue
      }
    }

    if (remaining !== undefined && remaining >= 0) {
      balances.push({
        amount: remaining,
        currency: ccsNormalizeCurrency(unitRaw),
        ...(planName === undefined ? {} : { label: planName }),
        ...(used === undefined ? {} : { used }),
        ...(total === undefined || total <= 0 ? {} : { total }),
        ...(extra === undefined ? {} : { extra }),
      })
      continue
    }

    if (computedUsedPercent !== null) {
      const id = periodicId ?? planName ?? 'quota'
      if (!windows.has(id)) windows.set(id, { id, usedPercent: computedUsedPercent })
      continue
    }

    if (extra !== undefined && note === undefined) note = extra
  }

  const sortedWindows = [...windows.values()].sort((a, b) => (CCS_WINDOW_RANK[a.id] ?? 99) - (CCS_WINDOW_RANK[b.id] ?? 99))
  if (balances.length === 0 && sortedWindows.length === 0 && note === undefined) {
    throw new SourceError('parse', 'CCSwitch usage script returned neither balance nor quota window')
  }

  const accountLabel = providerName !== undefined && providerName.trim() !== '' ? ccsCompactLabel(providerName) : undefined
  return {
    balances,
    windows: sortedWindows,
    ...(note === undefined ? {} : { note }),
    ...(accountLabel === undefined ? {} : { accountLabel }),
  }
}

async function ccsReadResponseJsonLimited(response) {
  const declaredLength = response.headers?.get?.('content-length')
  if (declaredLength !== null && declaredLength !== undefined && declaredLength.trim() !== '') {
    const parsedLength = Number(declaredLength)
    if (Number.isFinite(parsedLength) && parsedLength > CCS_MAX_RESPONSE_BYTES) {
      throw new SourceError('parse', 'CCSwitch usage response exceeded 2 MiB limit')
    }
  }
  if (typeof response.body?.getReader === 'function') {
    const reader = response.body.getReader()
    const chunks = []
    let totalBytes = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (value !== undefined) {
          totalBytes += value.byteLength
          if (totalBytes > CCS_MAX_RESPONSE_BYTES) {
            await reader.cancel().catch(() => undefined)
            throw new SourceError('parse', 'CCSwitch usage response exceeded 2 MiB limit')
          }
          chunks.push(value)
        }
      }
    } catch (error) {
      if (error instanceof SourceError) throw error
      throw new SourceError('network', error instanceof Error ? error.message : String(error))
    }
    const text = Buffer.concat(chunks, totalBytes).toString('utf8')
    try { return JSON.parse(text) } catch (error) {
      throw new SourceError('parse', 'invalid JSON: ' + (error instanceof Error ? error.message : String(error)))
    }
  }
  if (typeof response.text === 'function') {
    const text = await response.text()
    if (Buffer.byteLength(text, 'utf8') > CCS_MAX_RESPONSE_BYTES) {
      throw new SourceError('parse', 'CCSwitch usage response exceeded 2 MiB limit')
    }
    try { return JSON.parse(text) } catch (error) {
      throw new SourceError('parse', 'invalid JSON: ' + (error instanceof Error ? error.message : String(error)))
    }
  }
  try {
    return await response.json()
  } catch (error) {
    if (error instanceof SyntaxError) throw new SourceError('parse', 'invalid JSON: ' + error.message)
    throw new SourceError('network', error instanceof Error ? error.message : String(error))
  }
}

function ccsVmErrorMessage(error) {
  try {
    if (error !== null && typeof error === 'object' && typeof error.message === 'string' && error.message !== '') {
      return error.message
    }
    return String(error)
  } catch {
    return 'script execution error'
  }
}

function ccsLocalOriginIfConfigured(baseUrl) {
  if (!baseUrl) return undefined
  try {
    const parsed = new URL(baseUrl)
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && ccsIsLocalHostname(parsed.hostname)) {
      return parsed.origin
    }
  } catch {}
  return undefined
}

async function executeCcSwitchUsageScript(input) {
  const { record, fetch: fetchImpl, signal } = input
  const script = record.usageScript
  if (script === undefined || !script.enabled) {
    throw new SourceError('config', 'CCSwitch provider "' + record.name + '" does not have usage_script enabled')
  }

  const baseUrl = (script.baseUrl ?? record.baseUrl ?? input.fallbackBaseUrl ?? '').replace(/\/+$/, '')
  const apiKey = script.apiKey ?? record.apiKey ?? input.fallbackApiKey ?? ''
  const accessToken = script.accessToken ?? ''
  const userId = script.userId ?? ''
  const secrets = [apiKey, accessToken]

  const substituted = ccsSubstitutePlaceholders(script.code, { baseUrl, apiKey, accessToken, userId })
  const sandbox = vm.createContext(Object.create(null), {
    codeGeneration: { strings: false, wasm: false },
  })

  let requestJson
  try {
    requestJson = vm.runInContext(
      `var __extractor = null;
      (() => {
        const __spec = (${substituted});
        if (__spec === null || typeof __spec !== 'object' || typeof __spec.extractor !== 'function') {
          return null;
        }
        __extractor = __spec.extractor;
        const __req = __spec.request;
        if (__req === null || typeof __req !== 'object') return '';
        return JSON.stringify({
          url: __req.url,
          method: __req.method,
          headers: __req.headers,
          body: __req.body,
        });
      })()`,
      sandbox,
      { timeout: CCS_SCRIPT_TIMEOUT_MS },
    )
  } catch (error) {
    throw new SourceError('parse', 'CCSwitch usage script evaluation failed: ' + ccsRedactSecrets(ccsVmErrorMessage(error), secrets))
  }

  if (requestJson === null || typeof requestJson !== 'string') {
    throw new SourceError('parse', 'CCSwitch usage script must evaluate to { request, extractor }')
  }
  const rawRequest = requestJson === '' ? undefined : ccsParseJson(requestJson)
  const req = ccsValidateScriptRequest(rawRequest, ccsLocalOriginIfConfigured(baseUrl))

  if (signal?.aborted === true) throw new SourceError('network', 'request aborted')
  const timeoutMs = Math.min(Math.max(1000, Math.round(script.timeoutSeconds * 1000)), CCS_MAX_HTTP_TIMEOUT_MS)
  const timeout = AbortSignal.timeout(timeoutMs)
  const controller = signal !== undefined ? new AbortController() : undefined
  const onAbort = () => controller?.abort(signal.reason)
  const onTimeout = () => controller?.abort(timeout.reason)
  if (controller !== undefined) {
    signal.addEventListener('abort', onAbort, { once: true })
    timeout.addEventListener('abort', onTimeout, { once: true })
  }
  const combined = controller ? controller.signal : timeout

  let response
  try {
    try {
      response = await fetchImpl(req.url, {
        method: req.method,
        headers: req.headers,
        ...(req.body === undefined ? {} : { body: req.body }),
        signal: combined,
        redirect: 'error',
      })
    } catch (error) {
      throw new SourceError('network', ccsRedactSecrets(error instanceof Error ? error.message : String(error), secrets))
    }
    if (signal?.aborted === true) throw new SourceError('network', 'request aborted')
    if (!response.ok) {
      throw new SourceError(response.status === 401 || response.status === 403 ? 'auth' : 'http', 'HTTP ' + response.status)
    }
    const payload = await ccsReadResponseJsonLimited(response)
    if (signal?.aborted === true) throw new SourceError('network', 'request aborted')

    let extracted
    try {
      sandbox.__rawPayload = JSON.stringify(payload) ?? 'null'
      const extractedJson = vm.runInContext(
        `(() => {
          const __out = __extractor(JSON.parse(__rawPayload));
          return __out === undefined ? '' : JSON.stringify(__out);
        })()`,
        sandbox,
        { timeout: CCS_SCRIPT_TIMEOUT_MS },
      )
      if (typeof extractedJson !== 'string' || extractedJson === '') {
        throw new SourceError('parse', 'CCSwitch usage script extractor returned no usable object')
      }
      extracted = JSON.parse(extractedJson)
    } catch (error) {
      if (error instanceof SourceError) throw new SourceError(error.kind, ccsRedactSecrets(error.message, secrets))
      throw new SourceError('parse', ccsRedactSecrets(ccsVmErrorMessage(error), secrets))
    }

    try {
      return normalizeCcSwitchUsageData(extracted, record.name)
    } catch (error) {
      if (error instanceof SourceError) throw new SourceError(error.kind, ccsRedactSecrets(error.message, secrets))
      throw error
    }
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort)
    timeout.removeEventListener('abort', onTimeout)
  }
}

async function resolveCcSwitchSelection(input) {
  const loaded = await loadCcSwitchProviders(input.readerOptions)
  if (loaded.source === 'missing') return undefined
  const record = matchCcSwitchProvider({
    providers: loaded.providers,
    providerId: input.providerId,
    ccswitchProviderId: input.ccswitchProviderId,
    baseUrl: input.baseUrl,
    apiKey: input.apiKey,
    readerOptions: input.readerOptions,
  })
  if (record === undefined) return undefined
  const identity = ccsSha256(JSON.stringify([
    loaded.path,
    loaded.stamp,
    record.id,
    record.isCurrent,
    record.baseUrl ?? '',
    record.apiKey === undefined ? '' : ccsSha256(record.apiKey),
    record.usageScript?.enabled === true,
    record.usageScript?.code === undefined ? '' : ccsSha256(record.usageScript.code),
    record.usageScript?.apiKey === undefined ? '' : ccsSha256(record.usageScript.apiKey),
    record.usageScript?.baseUrl ?? '',
  ]))
  return { record, dbPath: loaded.path, dbStamp: loaded.stamp, identity }
}

const sourceCcSwitch = {
  id: 'ccswitch',
  displayName: 'CCSwitch (Claude Code)',
  modes: ['api'],
  perProviderKey: true,
  requiresApiKey: false,
  credentialRefs: () => [],
  defaultBaseUrl: () => CCS_DEFAULT_BASE_URL,
  request() {
    throw new SourceError('config', 'CCSwitch balance queries run through the local cc-switch.db script reader')
  },
  parse(payload) {
    return normalizeCcSwitchUsageData(payload)
  },
}

// --- src/host/usage-config-store.js ---
// Atomic JSON configuration store under `$DSH_HOME/state/illuminating-skin/usage-config.json`.
// Zero schema-library coupling; malformed or missing files degrade cleanly to defaults.





function defaultUsageConfigPath(env = process.env, home = homedir()) {
  const dshHome = typeof env?.DSH_HOME === 'string' && env.DSH_HOME.trim() !== '' ? env.DSH_HOME.trim() : join(home, '.dsh')
  return join(dshHome, 'state', 'illuminating-skin', 'usage-config.json')
}

function readUsageConfigFile(filePath) {
  try {
    const raw = readFileSync(filePath, 'utf8')
    return ubNormalizeUsageConfig(JSON.parse(raw))
  } catch {
    return ubNormalizeUsageConfig(USAGE_DEFAULT_CONFIG)
  }
}

function writeUsageConfigFile(filePath, rawConfig) {
  const normalized = ubNormalizeUsageConfig(rawConfig)
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmpPath = filePath + '.' + process.pid + '.' + randomBytes(4).toString('hex') + '.tmp'
  const payload = JSON.stringify(normalized, null, 2) + '\n'
  try {
    writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 })
    try {
      renameSync(tmpPath, filePath)
    } catch (error) {
      // On Windows, replacing an existing file can briefly throw EPERM/EACCES if scanned;
      // fall back to direct atomic overwrite and remove tmp.
      writeFileSync(filePath, payload, { encoding: 'utf8', mode: 0o600 })
      try { unlinkSync(tmpPath) } catch {}
    }
  } catch (error) {
    try { unlinkSync(tmpPath) } catch {}
    throw error
  }
  return normalized
}

function ucfgMergeSection(baseObj, patchObj) {
  const out = { ...(baseObj || {}) }
  for (const [key, val] of Object.entries(patchObj)) {
    if (val === null || val === undefined || val === '') {
      delete out[key]
    } else if (ubAsRecord(val) !== undefined) {
      const merged = ucfgMergeSection(ubAsRecord(out[key]), val)
      if (Object.keys(merged).length === 0) delete out[key]
      else out[key] = merged
    } else {
      out[key] = val
    }
  }
  return out
}

function patchUsageConfig(current, patch) {
  const cur = ubNormalizeUsageConfig(current)
  const p = ubAsRecord(patch)
  if (p === undefined) return cur
  const next = {
    enabled: typeof p.enabled === 'boolean' ? p.enabled : cur.enabled,
    providers: p.providers === null
      ? {}
      : (ubAsRecord(p.providers) !== undefined ? ucfgMergeSection(cur.providers, p.providers) : cur.providers),
    sources: p.sources === null
      ? {}
      : (ubAsRecord(p.sources) !== undefined ? ucfgMergeSection(cur.sources, p.sources) : cur.sources),
    refresh: ubAsRecord(p.refresh) !== undefined ? { ...cur.refresh, ...p.refresh } : cur.refresh,
    display: ubAsRecord(p.display) !== undefined ? { ...cur.display, ...p.display } : cur.display,
  }
  return ubNormalizeUsageConfig(next)
}

// --- src/host/usage-credentials.js ---
// Host-side source registry, provider catalog/ref discovery, credential lookup
// (platform credentials + llm-pi-ai logins + DeepSeek account + env/file fallback),
// and deduplicated target resolution. Secrets NEVER leave the Host process.









const HOST_ALL_SOURCES = Object.freeze([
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

function findHostSource(id) {
  return HOST_ALL_SOURCES.find((source) => source.id === id)
}

function toHostSourceCatalog(sources = HOST_ALL_SOURCES) {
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

function collectProviderCatalog(configurable) {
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

function deriveProviderKeyRef(provider) {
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

function providerCredentialRefs(input) {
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

function providerEndpointHints(piAiSettings, catalog, activeProviders) {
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

async function resolveDeepSeekAccountCredential(account) {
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

async function describeDeepSeekAccount(account) {
  return {
    candidates: [],
    configured: (await resolveDeepSeekAccountCredential(account)) !== undefined,
    ref: 'deepseek-account',
    source: 'account',
  }
}

async function readDeepSeekAccountBalance(account, credential, invalidate) {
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

function createProviderLoginLookup(getCredentials, now = () => Date.now()) {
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

function refFromCredentialsDocument(text, ref) {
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

function withCredentialFallback(platform, deps = {}) {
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

function orderedCredentialRefs(source, mode, options = {}) {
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

async function resolveApiKey(source, mode, options, lookup) {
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

async function describeCredentials(source, mode, options, lookup) {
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

function resolveUsageTargets(rawConfig, options = {}) {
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

// --- src/host/usage-store.js ---
// Host-side usage snapshot store & refresh scheduler.
// Handles min-interval throttling, in-flight deduplication, generation-based
// invalidation on target/credential changes, stale-on-failure preservation,
// secret redaction, and true zero-overhead pause when disabled or manual-only.


const USTORE_MAX_GENERATION_RETRIES = 2

function ustoreToSnapshotError(error, secret) {
  const kind = error instanceof SourceError ? error.kind : 'unknown'
  if (!(error instanceof Error)) return { kind }
  let message = error.message
  if (secret !== undefined && secret !== '') {
    message = message.replaceAll(secret, '[redacted]')
    const encoded = encodeURIComponent(secret)
    if (encoded !== secret && encoded !== '') message = message.replaceAll(encoded, '[redacted]')
  }
  return message === '' ? { kind } : { kind, detail: message }
}

function ustoreModeFromKey(key) {
  const part = String(key || '').split(':')[1]
  if (part === 'account' || part === 'coding-plan' || part === 'oauth') return part
  return 'api'
}

function ustoreTargetSignature(target) {
  return JSON.stringify(target === undefined ? null : [
    target.key,
    target.sourceId,
    target.provider,
    target.mode,
    target.baseUrl,
    target.baseUrlPinned === true,
    target.apiKeyRef,
    target.ccswitchProviderId,
    target.preferredRefs,
  ])
}

class UsageStateStore {
  constructor(deps) {
    this.deps = deps
    this.readings = new Map()
    this.succeededAt = new Map()
    this.identities = new Map()
    this.generations = new Map()
    this.targetSignatures = new Map()
    this.inflight = new Map()
    this.requests = new Map()
    this.owner = new AbortController()
    this.turnEndCancel = undefined
    this.idleCancel = undefined
    this.idleIntervalMs = undefined
    this.stopped = false
  }

  isEnabled() {
    return this.deps.isEnabled ? this.deps.isEnabled() !== false : true
  }

  clear(key) {
    this.invalidate(key)
  }

  invalidate(key) {
    this.generations.set(key, (this.generations.get(key) ?? 0) + 1)
    this.requests.get(key)?.abort()
    this.requests.delete(key)
    this.identities.delete(key)
    this.readings.delete(key)
    this.succeededAt.delete(key)
    this.inflight.delete(key)
  }

  invalidateAll() {
    for (const key of new Set([...this.targetSignatures.keys(), ...this.readings.keys(), ...this.requests.keys()])) {
      this.invalidate(key)
    }
    this.targetSignatures.clear()
  }

  currentTargets() {
    const targets = this.deps.targets().map((t) => ({ ...t }))
    const active = new Set(targets.map((t) => t.key))
    for (const key of [...this.targetSignatures.keys()]) {
      if (active.has(key)) continue
      this.invalidate(key)
      this.targetSignatures.delete(key)
    }
    for (const target of targets) {
      const signature = ustoreTargetSignature(target)
      const previous = this.targetSignatures.get(target.key)
      if (previous !== undefined && previous !== signature) this.invalidate(target.key)
      this.targetSignatures.set(target.key, signature)
    }
    return targets
  }

  snapshots() {
    if (this.stopped || !this.isEnabled()) return {}
    this.currentTargets()
    const result = {}
    for (const [key, snapshot] of this.readings) result[key] = snapshot
    return result
  }

  snapshot(key) {
    if (this.stopped || !this.isEnabled()) return undefined
    this.currentTargets()
    return this.readings.get(key)
  }

  async refreshAll() {
    if (this.stopped || !this.isEnabled()) return
    await Promise.all(this.deps.targets().map((target) => this.refresh(target.key)))
  }

  async refresh(key, options = {}, retryDepth = 0) {
    if (this.stopped || !this.isEnabled()) return this.stoppedSnapshot(key)
    const signal = this.owner.signal
    const target = this.currentTargets().find((c) => c.key === key)
    if (target === undefined) {
      return {
        sourceId: String(key).split(':')[0] ?? '',
        mode: ustoreModeFromKey(key),
        balances: [],
        windows: [],
        fetchedAt: this.deps.clock.now(),
        error: { kind: 'config', detail: 'unknown target ' + key },
      }
    }

    const signature = ustoreTargetSignature(target)
    const generationAtLookup = this.generations.get(key) ?? 0
    const source = this.deps.findSource(target.sourceId)
    if (source === undefined) {
      return this.fail(target, { kind: 'config', detail: 'unknown source ' + target.sourceId }, this.readings.get(key))
    }

    let credential
    try {
      credential = await this.deps.credentials.resolve(target)
    } catch (error) {
      if (signal.aborted || !this.isEnabled()) return this.stoppedSnapshot(key)
      const current = this.currentTargets().find((c) => c.key === key)
      if (
        retryDepth < USTORE_MAX_GENERATION_RETRIES &&
        (signature !== ustoreTargetSignature(current) || (this.generations.get(key) ?? 0) !== generationAtLookup)
      ) {
        return this.refresh(key, options, retryDepth + 1)
      }
      return this.fail(target, ustoreToSnapshotError(error), this.readings.get(key))
    }

    if (signal.aborted || !this.isEnabled()) return this.stoppedSnapshot(key)
    const current = this.currentTargets().find((c) => c.key === key)
    if (signature !== ustoreTargetSignature(current)) {
      if (retryDepth < USTORE_MAX_GENERATION_RETRIES) return this.refresh(key, options, retryDepth + 1)
      return this.fail(target, { kind: 'unknown', detail: 'target changed repeatedly during refresh' }, this.readings.get(key))
    }

    const identity = createHash('sha256').update(JSON.stringify([
      target.sourceId,
      target.mode,
      credential?.baseUrl ?? target.baseUrl ?? source.defaultBaseUrl(target.mode),
      credential?.baseUrlPinned === true || target.baseUrlPinned === true,
      credential?.ref ?? target.apiKeyRef,
      credential?.apiKey,
      credential?.identity,
    ])).digest('hex')

    if ((this.generations.get(key) ?? 0) !== generationAtLookup && this.identities.get(key) !== identity) {
      if (retryDepth < USTORE_MAX_GENERATION_RETRIES) return this.refresh(key, options, retryDepth + 1)
      return this.fail(target, { kind: 'unknown', detail: 'credential identity changed repeatedly during refresh' }, this.readings.get(key))
    }
    if (this.identities.get(key) !== identity) {
      this.invalidate(key)
      this.identities.set(key, identity)
    }
    if (credential === undefined) {
      return this.fail(
        target,
        { kind: 'config', detail: target.mode === 'account' ? 'Sign in through Harness account settings' : 'no credential configured' },
        this.readings.get(key),
      )
    }

    const cached = this.readings.get(key)
    const lastSuccess = this.succeededAt.get(key)
    const policy = this.deps.policy()
    const minIntervalMs = policy.intervalMinutes > 0
      ? Math.min(policy.minIntervalSeconds * 1000, Math.max(15000, policy.intervalMinutes * 60000 - 15000))
      : policy.minIntervalSeconds * 1000
    if (
      options.force !== true &&
      cached !== undefined &&
      (options.onlyIfMissing === true || (
        cached.error === undefined &&
        lastSuccess !== undefined &&
        this.deps.clock.now() - lastSuccess < minIntervalMs
      ))
    ) {
      return cached
    }

    const running = this.inflight.get(key)
    if (running !== undefined) return running

    const generation = this.generations.get(key) ?? 0
    const request = new AbortController()
    this.requests.set(key, request)
    const promise = this.run(target, credential, source, generation, request.signal, signal, options, retryDepth).finally(() => {
      if (this.inflight.get(key) === promise) this.inflight.delete(key)
      if (this.requests.get(key) === request) this.requests.delete(key)
    })
    this.inflight.set(key, promise)
    return promise
  }

  async run(target, credential, source, generation, signal, lifetimeSignal, options, retryDepth) {
    const previous = this.readings.get(target.key)
    try {
      const reading = await this.deps.read(target, credential, source, signal)
      if (lifetimeSignal.aborted || !this.isEnabled()) return this.stoppedSnapshot(target.key)
      this.currentTargets()
      if (this.generations.get(target.key) !== generation) {
        if (retryDepth < USTORE_MAX_GENERATION_RETRIES) return this.refresh(target.key, options, retryDepth + 1)
        return this.fail(target, { kind: 'unknown', detail: 'reading invalidated repeatedly during refresh' }, previous)
      }
      const fetchedAt = this.deps.clock.now()
      const snapshot = {
        sourceId: target.sourceId,
        mode: target.mode,
        balances: reading.balances,
        windows: reading.windows,
        ...(reading.note === undefined ? {} : { note: reading.note }),
        ...(reading.accountLabel === undefined ? {} : { accountLabel: reading.accountLabel }),
        fetchedAt,
      }
      this.readings.set(target.key, snapshot)
      this.succeededAt.set(target.key, fetchedAt)
      return snapshot
    } catch (error) {
      if (lifetimeSignal.aborted || !this.isEnabled()) return this.stoppedSnapshot(target.key)
      this.currentTargets()
      if (this.generations.get(target.key) !== generation && retryDepth < USTORE_MAX_GENERATION_RETRIES) {
        return this.refresh(target.key, options, retryDepth + 1)
      }
      return this.fail(target, ustoreToSnapshotError(error, credential.apiKey), previous)
    }
  }

  stoppedSnapshot(key) {
    return {
      sourceId: String(key).split(':')[0] ?? '',
      mode: ustoreModeFromKey(key),
      balances: [],
      windows: [],
      fetchedAt: this.deps.clock.now(),
      error: { kind: 'config', detail: 'refresh stopped' },
    }
  }

  fail(target, error, previous) {
    const snapshot = previous === undefined
      ? {
          sourceId: target.sourceId,
          mode: target.mode,
          balances: [],
          windows: [],
          fetchedAt: this.deps.clock.now(),
          error,
        }
      : { ...previous, stale: true, error }
    this.readings.set(target.key, snapshot)
    return snapshot
  }

  onTurnEnd() {
    if (this.stopped || !this.isEnabled()) return
    // intervalMinutes === 0 means manual-only: skip background turn-end refreshes too.
    if (this.deps.policy().intervalMinutes <= 0) return
    if (this.turnEndCancel !== undefined) return
    const cancel = this.deps.clock.after(this.deps.policy().turnEndDelayMs, () => {
      this.turnEndCancel = undefined
      void this.refreshAll()
    })
    this.turnEndCancel = cancel
  }

  stopTimers() {
    this.turnEndCancel?.()
    this.turnEndCancel = undefined
    this.idleCancel?.()
    this.idleCancel = undefined
    this.idleIntervalMs = undefined
  }

  reconfigure() {
    if (this.stopped) return
    if (!this.isEnabled()) {
      this.stopTimers()
      this.invalidateAll()
      return
    }
    this.currentTargets()
    const minutes = this.deps.policy().intervalMinutes
    if (minutes <= 0) {
      this.stopTimers()
      return
    }
    const nextMs = minutes * 60000
    if (this.idleCancel !== undefined && this.idleIntervalMs === nextMs) return
    this.idleCancel?.()
    this.idleCancel = undefined
    this.idleIntervalMs = nextMs
    this.idleCancel = this.deps.clock.every(nextMs, () => {
      void this.refreshAll()
    })
  }

  start() {
    this.stopped = false
    if (this.owner.signal.aborted) this.owner = new AbortController()
    this.reconfigure()
    return () => this.stop()
  }

  stop() {
    this.stopped = true
    this.owner.abort()
    this.invalidateAll()
    this.stopTimers()
  }
}

// --- src/host/home-stats.js ---
// Host-side incremental session usage collector for the New Session guide dashboard.
// Zero external dependencies; reads DSH session logs via native `sessionQuery` (falling back
// cleanly if unavailable), excludes subagent/side sessions, and caches folded daily/model/hour
// buckets atomically under `$DSH_HOME/state/illuminating-skin/home-stats-cache.json`.






const HS_CACHE_VERSION = 1
const HS_CACHE_FILE = 'home-stats-cache.json'
const HS_SESSION_LOG_RE = /^session(?:\.v([1-9][0-9]*))?\.jsonl(?:\.zstd)?$/i
const HS_HEX_ESCAPE_RE = /^[0-9A-F]{4}$/
const HS_CELL_KEYS = [...HS_BUCKET_KEYS, 'calls']
const HS_LIST_BATCH = 24
const HS_TTL_MS = 30_000
const HS_MAX_SLOTS = 24
const HS_MAX_LIVE_CURSORS = 48

function hsEncodeSessionDir(id) {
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

function hsDecodeSessionDir(name) {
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

function hsReadOsUsername() {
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

function hsReadCacheFile(filePath) {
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

function hsWriteCacheFile(filePath, sessions) {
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

function createHomeStatsCollector(ctx, options = {}) {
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

// --- src/host/index.js ---
// dsh-illuminating-skin — HOST entry point & zero-dependency `/api/illuminating-usage/*` RPC.
// Registers authenticated DSH Connection HTTP RPC routes (`connection.fetch.register`),
// manages atomic `$DSH_HOME/state/illuminating-skin/usage-config.json` persistence,
// and coordinates Host-only balance/quota polling with zero external npm dependencies.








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
