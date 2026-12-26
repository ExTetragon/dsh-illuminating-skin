// Host-side HTTP & virtual usage source adapters + resilient HTTP reader.
// Zero external dependencies; uses Node's built-in fetch and AbortSignal.
import { ubAsRecord, ubOriginOf } from '../shared/usage-core.js'

export class SourceError extends Error {
  constructor(kind, message) {
    super(message)
    this.name = 'SourceError'
    this.kind = kind
  }
}

export function toFiniteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return undefined
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

export function clampPercent(value) {
  if (!Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10))
}

export function normalizePercent(value) {
  const parsed = toFiniteNumber(value)
  if (parsed === undefined || parsed < 0) return null
  return clampPercent(parsed <= 1 ? parsed * 100 : parsed)
}

function fromNumericInstant(value) {
  if (!Number.isFinite(value) || value <= 0) return undefined
  return value > 1e12 ? Math.round(value) : Math.round(value * 1000)
}

export function normalizeResetAt(value) {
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

export function normalizeBaseUrl(value) {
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

export function parseDeepSeekAccountBalance(payload) {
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

export const sourceDeepSeek = {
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

export const sourceOpenCode = {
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

export const sourceZai = {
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

export const sourceKimi = {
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

export const sourceMiniMax = {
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

export const sourceSub2Api = {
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

export const sourceRouterHub = {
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

export const sourceOpenAI = {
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

export const DEFAULT_HTTP_TIMEOUT_MS = 15000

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

export async function readHttpUsage(input, deps) {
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

export function createTargetReader(deps) {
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
