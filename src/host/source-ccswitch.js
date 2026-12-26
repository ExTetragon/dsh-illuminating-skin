// Host-side CCSwitch Claude Code balance adapter.
// Reads local ~/.cc-switch/cc-switch.db via Node's built-in `node:sqlite`
// (with WAL-safe read-only temp snapshot fallback & legacy config.json fallback)
// and executes provider `usage_script` inside a hardened null-prototype `node:vm` sandbox.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'
import { ubAsRecord, ubIsLocalClaudeCodeProvider, ubOriginOf } from '../shared/usage-core.js'
import { SourceError, clampPercent, toFiniteNumber } from './usage-sources.js'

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

export function isSafeCcSwitchDbPath(filePath) {
  if (typeof filePath !== 'string' || ccsHasControlChars(filePath)) return false
  const trimmed = filePath.trim()
  if (trimmed === '') return false
  if (/^(?:\\\\|\/\/)/.test(trimmed)) return false
  return /\.(?:db|sqlite3?)$/i.test(trimmed)
}

export function resolveCcSwitchPaths(options = {}) {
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

export async function loadCcSwitchProviders(options = {}) {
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

export function toCcSwitchProviderSummaries(providers) {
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

export function matchCcSwitchProvider(input) {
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

export function normalizeCcSwitchUsageData(extracted, providerName) {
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

export async function executeCcSwitchUsageScript(input) {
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

export async function resolveCcSwitchSelection(input) {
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

export const sourceCcSwitch = {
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
