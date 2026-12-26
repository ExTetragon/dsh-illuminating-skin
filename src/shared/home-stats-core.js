// Pure home-guide usage folding, aggregation, window slicing & formatting helpers.
// Shared between Host incremental collector and Client view/fallback; zero Node or DOM deps.

export const HOME_SCOPES = ['active', 'workspace', 'all']
export const HOME_GREETING_MODES = ['time', 'fixed', 'native']
export const HOME_RANGES = Object.freeze([
  { id: 'all', days: 0 },
  { id: '30d', days: 30 },
  { id: '7d', days: 7 },
])
export const HS_BUCKET_KEYS = Object.freeze(['input', 'output', 'cacheRead', 'cacheWrite'])
export const HS_HEATMAP_WEEKS = 26
export const HS_HEATMAP_LEVELS = 4
export const HS_CHART_MAX_DAYS = 30

// Curated classic book token equivalents (ascending by estimated token volume).
export const HS_BOOKS = Object.freeze([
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

export function hsIsIsoDate(value) {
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

export function hsDayKey(time) {
  const date = time instanceof Date ? time : new Date(time)
  if (!Number.isFinite(date.getTime())) return null
  const m = date.getMonth() + 1
  const d = date.getDate()
  return `${date.getFullYear()}-${m < 10 ? '0' : ''}${m}-${d < 10 ? '0' : ''}${d}`
}

export function hsRangeCutoff(days, nowMs = Date.now()) {
  if (!days || days <= 0) return null
  const date = new Date(nowMs)
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - (days - 1))
  return hsDayKey(date)
}

export function hsEmptyBuckets() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 }
}

export function hsAddBuckets(target, buckets, sign = 1) {
  if (!buckets || typeof buckets !== 'object') return
  for (const key of HS_BUCKET_KEYS) {
    const val = Number(buckets[key])
    if (Number.isFinite(val) && val > 0) target[key] = Math.max(0, target[key] + sign * val)
  }
  const calls = Number(buckets.calls)
  if (Number.isFinite(calls) && calls > 0) target.calls = Math.max(0, target.calls + sign * calls)
}

export function hsBucketTotal(buckets) {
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

export function hsCreateFoldCursor() {
  return {
    days: new Map(),
    hours: new Array(24).fill(0),
    last: null,
    nextSeq: 0,
  }
}

export function hsCloneDays(days) {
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

export function hsAdvanceFold(cursor, events) {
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

export function hsFoldSession(events) {
  const cursor = hsCreateFoldCursor()
  hsAdvanceFold(cursor, events)
  return { days: cursor.days, hours: cursor.hours }
}

export function hsMergeSessionDays(sessions) {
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

export function hsMergeLedgerAndFold(ledgerDays, sessions) {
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

export function hsSummarizeDays(days, sessionCount, source, hours, windowMeta) {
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

export function hsBuildHeatmap(daysList, nowMs = Date.now(), weeks = HS_HEATMAP_WEEKS) {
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

export function hsPickBook(tokens, seed = 0.5) {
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

export function hsNiceAxisMax(maxVal) {
  if (!(maxVal > 0)) return 0
  const exp = Math.pow(10, Math.floor(Math.log10(maxVal)))
  const norm = maxVal / exp
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10
  return step * exp
}

export function hsFormatInt(value) {
  const n = Math.round(Number(value) || 0)
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

export function hsFormatCompact(value) {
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

export function hsComputeView(rawSummary, clientFallback, rangeId = 'all', nowMs = Date.now(), bookSeed = 0.5) {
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
