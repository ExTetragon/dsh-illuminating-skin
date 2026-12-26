// New Session guide dashboard (Overview + Models tabs, accent heatmap, bilingual time-of-day
// greetings, PixelWhale protection) & bottom-left sidebar signed-in account nickname sync.
import { DISABLED_ATTR, HOME_GUIDE_ATTR, PLUGIN_ATTR, PLUGIN_ID } from './constants.js'
import { resolveLocale, t } from './i18n.js'
import {
  HOME_RANGES,
  hsComputeView,
  hsDayKey,
  hsFormatCompact,
  hsFormatInt,
  hsNiceAxisMax,
} from '../shared/home-stats-core.js'

const HG_DOCK_SLOT = 'conversation.input.dock'
const HG_SLOT_ID = 'illuminating-home-guide'
const HG_RPC_PATH = '/api'
const HG_RPC_METHOD = 'illuminating-usage/getHomeStats'
const HG_POLL_MS = 1500
const HG_MAX_POLLS = 10
const HG_FOCUS_REFRESH_MS = 60_000
const HG_TOP_MODELS_DEFAULT = 6
const HG_CHART_PALETTE_SIZE = 8

// Approved bilingual time-of-day greetings (5 bands: morning / midday / afternoon / evening / late night)
const HG_TIME_GREETINGS = Object.freeze({
  zh: [
    {
      from: 5, to: 12,
      named: [
        '早上好，{name}，今天先从哪件事开始？',
        '上午好，{name}，准备推进什么？',
        '新的一天开始了，{name}。',
        '早安，{name}，今天有什么计划？',
      ],
      plain: [
        '早上好，今天先从哪件事开始？',
        '上午好，准备推进什么？',
        '新的一天开始了。',
        '早安，今天有什么计划？',
      ],
    },
    {
      from: 12, to: 14,
      named: [
        '中午好，{name}，接下来处理什么？',
        '午间好，{name}，有新想法要试试吗？',
        '午间片刻，接下来推进哪一项，{name}？',
      ],
      plain: [
        '中午好，接下来处理什么？',
        '午间好，有新想法要试试吗？',
        '午间片刻，接下来推进哪一项？',
      ],
    },
    {
      from: 14, to: 18,
      named: [
        '下午好，{name}，接下来做什么？',
        '下午好，{name}，手头在忙哪一块？',
        '午后专注时刻，{name}，从哪里继续？',
        '下午好，{name}，有什么要一起搞定？',
      ],
      plain: [
        '下午好，接下来做什么？',
        '下午好，手头在忙哪一块？',
        '午后专注时刻，从哪里继续？',
        '下午好，有什么要一起搞定？',
      ],
    },
    {
      from: 18, to: 23,
      named: [
        '晚上好，{name}，今晚准备做点什么？',
        '傍晚好，{name}，还有什么要收尾？',
        '晚上好，{name}，接下来看哪一项？',
        '晚间安静时段，{name}，从哪里开始？',
      ],
      plain: [
        '晚上好，今晚准备做点什么？',
        '傍晚好，还有什么要收尾？',
        '晚上好，接下来看哪一项？',
        '晚间安静时段，从哪里开始？',
      ],
    },
    {
      from: 23, to: 29,
      named: [
        '夜深了，{name}，注意休息。',
        '还在忙吗，{name}？接下来处理什么？',
        '深夜专注中，{name}，需要我帮什么？',
        '这么晚还在，{name}，一起把这件事收尾吧。',
      ],
      plain: [
        '夜深了，注意休息。',
        '还在忙吗？接下来处理什么？',
        '深夜专注中，需要我帮什么？',
        '这么晚还在，一起把这件事收尾吧。',
      ],
    },
  ],
  en: [
    {
      from: 5, to: 12,
      named: [
        'Good morning, {name}.',
        "Morning, {name}. What's first today?",
        'Fresh start, {name}. What shall we build?',
        'Ready for the day, {name}?',
      ],
      plain: [
        'Good morning.',
        "Morning. What's first today?",
        'Fresh start. What shall we build?',
        'Ready for the day?',
      ],
    },
    {
      from: 12, to: 14,
      named: [
        'Good afternoon, {name}.',
        "Midday check-in, {name}. What's next?",
        "What's on the agenda, {name}?",
      ],
      plain: [
        'Good afternoon.',
        "Midday check-in. What's next?",
        "What's on the agenda?",
      ],
    },
    {
      from: 14, to: 18,
      named: [
        'Good afternoon, {name}.',
        "Afternoon, {name}. What's up next?",
        "How's the day going, {name}?",
        'What shall we tackle next, {name}?',
      ],
      plain: [
        'Good afternoon.',
        "Afternoon. What's up next?",
        "How's the day going?",
        'What shall we tackle next?',
      ],
    },
    {
      from: 18, to: 23,
      named: [
        'Good evening, {name}.',
        "Evening, {name}. What's up next?",
        'Wrapping up, or just getting started, {name}?',
        'What are we working on tonight, {name}?',
      ],
      plain: [
        'Good evening.',
        "Evening. What's up next?",
        'Wrapping up, or just getting started?',
        'What are we working on tonight?',
      ],
    },
    {
      from: 23, to: 29,
      named: [
        'Still up, {name}?',
        "Working late, {name}? What's next?",
        'Quiet hours, {name}. What shall we finish?',
        'Burning the midnight oil, {name}?',
      ],
      plain: [
        'Still up?',
        "Working late? What's next?",
        'Quiet hours. What shall we finish?',
        'Burning the midnight oil?',
      ],
    },
  ],
})

export function hgPickGreeting(mode, lang, rawName, nowDate = new Date(), seed = 0) {
  if (mode === 'native') return null
  const locale = lang === 'en' ? 'en' : 'zh'
  const name = typeof rawName === 'string' ? rawName.trim() : ''
  if (mode === 'fixed') {
    if (locale === 'en') return name ? `What's up next, ${name}?` : "What's up next?"
    return name ? `接下来做什么，${name}？` : '接下来做什么？'
  }
  const hour = nowDate instanceof Date ? nowDate.getHours() : new Date(nowDate).getHours()
  const shifted = hour < 5 ? hour + 24 : hour
  const bands = HG_TIME_GREETINGS[locale]
  const band = bands.find((b) => shifted >= b.from && shifted < b.to) || bands[0]
  const list = name ? band.named : band.plain
  const clamped = Number.isFinite(seed) ? Math.max(0, Math.min(0.999999, seed)) : 0
  const line = list[Math.min(list.length - 1, Math.floor(clamped * list.length))]
  return name ? line.replace('{name}', name) : line
}

function hgFmt(key, lang, vars) {
  let out = t(key, lang)
  if (!vars) return out
  for (const [k, v] of Object.entries(vars)) {
    out = out.split('{' + k + '}').join(String(v))
  }
  return out
}

export function hgFormatPeakHour(hour, lang) {
  if (typeof hour !== 'number' || !Number.isInteger(hour) || hour < 0 || hour > 23) return '—'
  const h12 = hour % 12 === 0 ? 12 : hour % 12
  return hgFmt(hour < 12 ? 'homeHourAm' : 'homeHourPm', lang, { hour: h12 })
}

function hgHashModel(id) {
  let h = 2166136261
  for (let i = 0; i < id.length; i += 1) {
    h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  }
  return h >>> 0
}

export function hgAssignModelColors(modelIds) {
  const map = Object.create(null)
  if (!Array.isArray(modelIds) || modelIds.length === 0) return map
  const used = new Set()
  // Primary (top) model gets slot 0 (var(--is-accent))
  const unique = []
  for (const id of modelIds) {
    if (typeof id === 'string' && id !== '' && map[id] === undefined) {
      map[id] = -1
      unique.push(id)
    }
  }
  if (unique.length === 0) return map
  map[unique[0]] = 0
  used.add(0)
  for (let i = 1; i < unique.length; i += 1) {
    const id = unique[i]
    let slot = 1 + (hgHashModel(id) % (HG_CHART_PALETTE_SIZE - 1))
    if (used.size < HG_CHART_PALETTE_SIZE) {
      while (used.has(slot)) slot = 1 + (slot % (HG_CHART_PALETTE_SIZE - 1))
    }
    map[id] = slot
    used.add(slot)
  }
  return map
}

export function hgSelectAxisLabels(count, plotWidth, minStepPx = 56) {
  if (count <= 0 || !(plotWidth > 0)) return []
  const maxLabels = Math.max(1, Math.floor(plotWidth / minStepPx))
  const step = Math.max(1, Math.ceil(count / maxLabels))
  const indices = []
  for (let i = count - 1; i >= 0; i -= step) indices.unshift(i)
  return indices
}

export function hgBuildClientFallback(sessionsSnap) {
  const byId = sessionsSnap?.byId
  if (!byId || typeof byId !== 'object') return null
  const entries = []
  const dayTotals = Object.create(null)
  for (const item of Object.values(byId)) {
    if (!item || typeof item !== 'object') continue
    const origin = item.origin ?? item.header?.origin
    if (origin === 'subagent' || origin === 'side') continue
    const vals = item.projections?.values
    const meta = vals?.sessionListMetadata
    if (meta?.blank === true) continue
    const usage = vals?.tokenUsage
    const tokens = usage
      ? (Number(usage.uncachedInputTokens) || 0) +
        (Number(usage.outputTokens) || 0) +
        (Number(usage.cacheReadTokens) || 0) +
        (Number(usage.cacheWriteTokens) || 0)
      : 0
    const at = typeof meta?.lastPromptAt === 'number' ? meta.lastPromptAt : (typeof item.updatedAt === 'number' ? item.updatedAt : 0)
    const sel = vals?.modelSelection
    const picked = sel?.next || sel?.lastUsed
    const model = typeof picked?.model === 'string' ? picked.model : null
    entries.push({ at, tokens, model })
    if (at > 0) {
      const day = hsDayKey(at)
      if (day) dayTotals[day] = (dayTotals[day] || 0) + tokens
    }
  }
  const days = Object.entries(dayTotals)
    .map(([date, total]) => ({ date, total }))
    .sort((a, b) => (a.date < b.date ? -1 : 1))
  return { entries, days }
}

function hgFormatShortDate(isoDate, lang) {
  const parts = String(isoDate).split('-')
  if (parts.length !== 3) return isoDate
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
  if (!Number.isFinite(d.getTime())) return isoDate
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'zh-CN', { month: 'short', day: 'numeric' }).format(d)
  } catch {
    return `${Number(parts[1])}/${Number(parts[2])}`
  }
}

function hgSafeService(scope, key) {
  if (!scope) return null
  try {
    if (typeof scope.get === 'function') {
      const val = scope.get(key, false)
      if (val) return val
    }
  } catch { /* ignore */ }
  try {
    return scope[key] ?? null
  } catch {
    return null
  }
}

function hgFindTextNode(el) {
  if (!el || !el.childNodes) return null
  for (let i = 0; i < el.childNodes.length; i += 1) {
    const node = el.childNodes[i]
    if (node.nodeType === 3) return node
  }
  return null
}

// Non-destructive single Text-node tracker (preserves React reconciliation & DOM tree)
function hgCreateTextPatcher() {
  const saved = new Map() // Text -> { host, written }

  function prune() {
    for (const node of saved.keys()) {
      if (!node.isConnected) saved.delete(node)
    }
  }

  function apply(el, text) {
    const node = hgFindTextNode(el)
    if (node === null) return
    const rec = saved.get(node)
    if (node.data === text && rec !== undefined && rec.written === text) return
    const host = rec === undefined || node.data !== rec.written ? node.data : rec.host
    node.data = text
    saved.set(node, { host, written: text })
  }

  function restoreElement(el) {
    const node = hgFindTextNode(el)
    if (node === null) return
    const rec = saved.get(node)
    if (rec === undefined) return
    if (node.isConnected && node.data === rec.written) node.data = rec.host
    saved.delete(node)
  }

  function restoreAll() {
    for (const [node, rec] of saved) {
      if (node.isConnected && node.data === rec.written) node.data = rec.host
    }
    saved.clear()
  }

  return { prune, apply, restoreElement, restoreAll }
}

export function createHomeGuideController({ React, ReactDOM, ReactDOMClient, ctx, bus, prefStore }) {
  const headlinePatcher = hgCreateTextPatcher()
  const accountPatcher = hgCreateTextPatcher()

  let disposed = false
  let activeScope = null
  let rpcRef = null
  let hostUsername = ''
  let wasHeroVisible = false
  let visitSeed = Math.random()
  let bookSeed = Math.random()

  // Client stats cache (scoped by `scope` + `workspaceId`)
  const statsListeners = new Set()
  let statsState = {
    scope: 'active',
    workspaceId: '',
    value: null,
    computing: false,
    loading: false,
    error: null,
    answeredAt: 0,
  }
  let pollTimer = null
  let pollCount = 0
  let fallbackMount = null // { host, element, root }
  let inFlightKey = ''

  function emitStats() {
    for (const fn of [...statsListeners]) {
      try { fn() } catch { /* ignore */ }
    }
  }

  function clearPoll() {
    if (pollTimer !== null) {
      clearTimeout(pollTimer)
      pollTimer = null
    }
  }

  function isSkinActive() {
    const root = document.documentElement
    const body = document.body
    if (!root || !body) return false
    if (root.hasAttribute(DISABLED_ATTR) || root.hasAttribute('data-is-yielded') || root.hasAttribute('data-dsh-skin')) return false
    const mode = body.getAttribute('data-is-mode')
    return mode === 'standalone'
  }

  function findTopLevelHero() {
    if (!isSkinActive()) return null
    const heroes = document.querySelectorAll('[data-phase="hero"] [data-conversation-content]:not([data-conversation-variant="embedded"])')
    for (let i = 0; i < heroes.length; i += 1) {
      const el = heroes[i]
      if (el.closest('[hidden],[aria-hidden="true"]') !== null) continue
      return el
    }
    return null
  }

  function resolveWorkspaceId() {
    const workspaces = hgSafeService(activeScope, 'workspaces')
    const sessions = hgSafeService(activeScope, 'sessions')
    const wsSnap = typeof workspaces?.list?.getSnapshot === 'function' ? workspaces.list.getSnapshot() : null
    const items = Array.isArray(wsSnap?.items) ? wsSnap.items : []
    if (items.length === 0) return ''
    const heroEl = findTopLevelHero()
    const currentSid = heroEl?.getAttribute('data-conversation-session') || ''
    if (currentSid) {
      const hit = items.find((w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(currentSid))
      if (hit) return hit.workspaceId || hit.id || ''
    }
    const archived = new Set(Array.isArray(wsSnap?.archivedSessionIds) ? wsSnap.archivedSessionIds : [])
    const sById = typeof sessions?.list?.getSnapshot === 'function' ? sessions.list.getSnapshot()?.byId : null
    let bestAt = -1
    let bestWs = items[0]?.workspaceId || items[0]?.id || ''
    for (const w of items) {
      for (const sid of w.sessionIds || []) {
        if (archived.has(sid)) continue
        const at = sById?.[sid]?.updatedAt ?? 0
        if (at > bestAt) {
          bestAt = at
          bestWs = w.workspaceId || w.id || ''
        }
      }
    }
    return bestWs
  }

  function readClientFallback() {
    const sessions = hgSafeService(activeScope, 'sessions')
    const snap = typeof sessions?.list?.getSnapshot === 'function' ? sessions.list.getSnapshot() : null
    return hgBuildClientFallback(snap)
  }

  async function loadStats(force = false) {
    if (disposed) return
    const pref = prefStore.getSnapshot()
    if (!pref.enabled || !pref.homeGuide || !isSkinActive()) return
    const scope = pref.homeScope
    const workspaceId = scope === 'workspace' ? resolveWorkspaceId() : ''
    const scopeChanged = statsState.scope !== scope || statsState.workspaceId !== workspaceId
    if (scopeChanged) {
      clearPoll()
      pollCount = 0
      statsState = {
        scope,
        workspaceId,
        value: null,
        computing: false,
        loading: false,
        error: null,
        answeredAt: 0,
      }
      emitStats()
    }
    const rpc = rpcRef
    if (!rpc || typeof rpc.call !== 'function') return
    if (!force && !scopeChanged && statsState.value !== null && !statsState.computing && Date.now() - statsState.answeredAt < 30_000) {
      return
    }
    const reqKey = `${scope}:${workspaceId}`
    if (statsState.loading && inFlightKey === reqKey) return
    inFlightKey = reqKey
    statsState = { ...statsState, loading: true }
    emitStats()

    try {
      const res = await rpc.call(HG_RPC_PATH, HG_RPC_METHOD, { scope, workspaceId, force })
      if (disposed || statsState.scope !== scope || statsState.workspaceId !== workspaceId) return
      if (res && res.ok === true && res.value) {
        const val = res.value
        if (typeof val.username === 'string' && val.username.trim() !== '' && val.username !== hostUsername) {
          hostUsername = val.username.trim()
          syncHeadline()
        }
        statsState = {
          scope,
          workspaceId,
          value: val.value ?? null,
          computing: val.computing === true,
          loading: false,
          error: val.error ?? null,
          answeredAt: Date.now(),
        }
        emitStats()
        if (statsState.computing && pollCount < HG_MAX_POLLS && findTopLevelHero() !== null) {
          pollCount += 1
          clearPoll()
          pollTimer = setTimeout(() => {
            pollTimer = null
            void loadStats(false)
          }, HG_POLL_MS)
        }
      } else {
        statsState = { ...statsState, loading: false, computing: false, error: 'unavailable', answeredAt: Date.now() }
        emitStats()
      }
    } catch {
      if (disposed) return
      statsState = { ...statsState, loading: false, computing: false, error: 'unavailable', answeredAt: Date.now() }
      emitStats()
    }
  }

  function syncAccountNickname() {
    accountPatcher.prune()
    const pref = prefStore.getSnapshot()
    const active = isSkinActive() && pref.enabled
    const nickname = active ? pref.nickname : ''
    const buttons = document.querySelectorAll('[data-slot="sidebar"] [class*="_settingsArea"] button[aria-haspopup="menu"]')
    for (let i = 0; i < buttons.length; i += 1) {
      const btn = buttons[i]
      const labelEl = btn.querySelector(':scope > [class*="_label"]')
      if (!labelEl) continue
      const signedIn = btn.getAttribute('data-signed-out') === 'false'
      if (nickname !== '' && signedIn) {
        accountPatcher.apply(labelEl, nickname)
      } else {
        accountPatcher.restoreElement(labelEl)
      }
    }
  }

  function syncHeadline() {
    headlinePatcher.prune()
    const pref = prefStore.getSnapshot()
    const hero = pref.enabled && pref.homeGuide ? findTopLevelHero() : null
    if (hero === null || pref.homeGreetingMode === 'native') {
      headlinePatcher.restoreAll()
      return
    }
    const lang = resolveLocale()
    const displayName = pref.nickname || hostUsername
    const greeting = hgPickGreeting(pref.homeGreetingMode, lang, displayName, new Date(), visitSeed)
    if (greeting === null) {
      headlinePatcher.restoreAll()
      return
    }
    const groups = hero.querySelectorAll('[class*="_titleGroup"]')
    for (let i = 0; i < groups.length; i += 1) {
      const children = groups[i].children
      for (let j = 0; j < children.length; j += 1) {
        const child = children[j]
        if ((child.getAttribute('class') || '').includes('previewBadge')) continue
        headlinePatcher.apply(child, greeting)
        break
      }
    }
  }

  function syncGuideAttr() {
    const pref = prefStore.getSnapshot()
    const on = isSkinActive() && pref.enabled && pref.homeGuide
    if (on) document.documentElement.setAttribute(HOME_GUIDE_ATTR, 'on')
    else document.documentElement.removeAttribute(HOME_GUIDE_ATTR)
  }

  function unmountFallback() {
    if (fallbackMount === null) return
    try {
      if (fallbackMount.root && typeof fallbackMount.root.unmount === 'function') {
        fallbackMount.root.unmount()
      } else if (ReactDOM && typeof ReactDOM.unmountComponentAtNode === 'function') {
        ReactDOM.unmountComponentAtNode(fallbackMount.element)
      }
    } catch { /* ignore */ }
    if (fallbackMount.element.parentNode !== null) {
      fallbackMount.element.parentNode.removeChild(fallbackMount.element)
    }
    fallbackMount = null
  }

  function buildComponents() {
    const h = React.createElement

    function usePrefSnap() {
      return React.useSyncExternalStore(prefStore.subscribe, prefStore.getSnapshot, prefStore.getSnapshot)
    }

    function useStatsSnap() {
      const [, bump] = React.useState(0)
      React.useEffect(() => {
        const listener = () => bump((n) => n + 1)
        statsListeners.add(listener)
        return () => { statsListeners.delete(listener) }
      }, [])
      return statsState
    }

    function ModelsChart({ modelDays, colors, lang }) {
      const plotRef = React.useRef(null)
      const [plotWidth, setPlotWidth] = React.useState(0)

      React.useEffect(() => {
        const el = plotRef.current
        if (!el) return undefined
        const measure = () => setPlotWidth(el.clientWidth || 0)
        measure()
        if (typeof ResizeObserver === 'function') {
          const ro = new ResizeObserver(measure)
          ro.observe(el)
          return () => ro.disconnect()
        }
        return undefined
      }, [])

      if (!Array.isArray(modelDays) || modelDays.length === 0) return null

      let maxDay = 0
      const cols = modelDays.map((day) => {
        const segs = []
        let total = 0
        for (const [id, tokens] of Object.entries(day.models || {})) {
          total += tokens
          segs.push({ id, tokens })
        }
        segs.sort((a, b) => b.tokens - a.tokens || a.id.localeCompare(b.id))
        if (total > maxDay) maxDay = total
        return { date: day.date, total, segs }
      })

      const axisMax = hsNiceAxisMax(maxDay)
      const ticks = [1, 0.75, 0.5, 0.25, 0]
      const labelIndices = hgSelectAxisLabels(cols.length, plotWidth, lang === 'zh' ? 88 : 72)

      return h(
        'div',
        { className: 'is-home__chart' },
        h(
          'div',
          { className: 'is-home__plot', ref: plotRef },
          ticks.map((ratio) =>
            h(
              React.Fragment,
              { key: ratio },
              ratio > 0 ? h('span', { className: 'is-home__gridline', style: { bottom: `${ratio * 100}%` } }) : null,
              h(
                'span',
                { className: 'is-home__tick', style: { bottom: `${ratio * 100}%` } },
                axisMax > 0 ? hsFormatCompact(axisMax * ratio) : '',
              ),
            ),
          ),
          h(
            'div',
            { className: 'is-home__bars' },
            cols.map((col) =>
              h(
                'span',
                {
                  key: col.date,
                  className: 'is-home__col',
                  title: `${hgFormatShortDate(col.date, lang)} · ${hsFormatCompact(col.total)}`,
                  style: { height: `${axisMax > 0 ? (col.total / axisMax) * 100 : 0}%` },
                },
                col.segs.map((seg) =>
                  h('span', {
                    key: seg.id,
                    className: 'is-home__seg',
                    'data-is-color': String(colors[seg.id] ?? 0),
                    style: { height: `${col.total > 0 ? (seg.tokens / col.total) * 100 : 0}%` },
                  }),
                ),
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'is-home__axis' },
          labelIndices.map((idx, pos) => {
            const leftPct = cols.length > 1 ? (idx / (cols.length - 1)) * 100 : 0
            const align = (idx === 0 || (pos === 0 && leftPct <= 16)) ? '0%' : idx === cols.length - 1 ? '-100%' : '-50%'
            return h(
              'span',
              {
                key: cols[idx].date,
                className: 'is-home__axis-label',
                style: { left: `${leftPct}%`, transform: `translateX(${align})` },
              },
              hgFormatShortDate(cols[idx].date, lang),
            )
          }),
        ),
      )
    }

    function ModelsTab({ view, lang }) {
      const [expanded, setExpanded] = React.useState(false)
      const models = Array.isArray(view.models) ? view.models : []
      if (models.length === 0) {
        return h('div', { className: 'is-home__empty' }, t('homeModelsEmpty', lang))
      }
      const totalTokens = models.reduce((sum, m) => sum + (Number(m.tokens) || 0), 0)
      const allIds = models.map((m) => m.id)
      for (const day of view.modelDays || []) {
        for (const id of Object.keys(day.models || {})) allIds.push(id)
      }
      const colors = hgAssignModelColors(allIds)
      const shown = expanded ? models : models.slice(0, HG_TOP_MODELS_DEFAULT)
      const rest = models.length - shown.length

      return h(
        React.Fragment,
        null,
        h(ModelsChart, { modelDays: view.modelDays, colors, lang }),
        h(
          'div',
          { className: 'is-home__models' },
          shown.map((m) => {
            const hasSplit = m.input !== undefined || m.output !== undefined || m.cacheRead !== undefined || m.cacheWrite !== undefined
            const inTotal = (Number(m.input) || 0) + (Number(m.cacheRead) || 0) + (Number(m.cacheWrite) || 0)
            const outTotal = Number(m.output) || 0
            const share = totalTokens > 0 ? `${((m.tokens / totalTokens) * 100).toFixed(1)}%` : '—'
            const tip = m.sessions !== undefined
              ? hgFmt('homeModelSessionsTip', lang, { model: m.id, count: hsFormatInt(m.sessions) })
              : m.id
            return h(
              'div',
              { key: m.id, className: 'is-home__model', title: tip },
              h('span', { className: 'is-home__swatch', 'data-is-color': String(colors[m.id] ?? 0), 'aria-hidden': true }),
              h('span', { className: 'is-home__model-name' }, m.id),
              h(
                'span',
                { className: 'is-home__model-split' },
                hasSplit
                  ? hgFmt('homeModelSplit', lang, { in: hsFormatCompact(inTotal), out: hsFormatCompact(outTotal) })
                  : hsFormatCompact(m.tokens),
              ),
              h('span', { className: 'is-home__model-share' }, share),
            )
          }),
        ),
        models.length > HG_TOP_MODELS_DEFAULT
          ? h(
              'button',
              {
                type: 'button',
                className: 'is-home__more',
                'aria-expanded': expanded ? 'true' : 'false',
                onClick: () => setExpanded((v) => !v),
              },
              expanded ? t('homeModelsLess', lang) : hgFmt('homeModelsMore', lang, { count: rest }),
            )
          : null,
      )
    }

    function OverviewTab({ view, lang, showBook }) {
      const tipRef = React.useRef(null)
      const heatRef = React.useRef(null)
      const skeleton = !view.known

      const onHeatOver = (event) => {
        if (skeleton) return
        const cell = event.target && typeof event.target.closest === 'function' ? event.target.closest('.is-home__cell') : null
        const tip = tipRef.current
        const grid = heatRef.current
        if (!cell || !tip || !grid) return
        const label = cell.getAttribute('data-tip')
        if (!label) return
        tip.textContent = label
        tip.setAttribute('data-show', '1')
        const gRect = grid.getBoundingClientRect()
        const cRect = cell.getBoundingClientRect()
        const tW = tip.offsetWidth || 120
        const tH = tip.offsetHeight || 24
        const rawX = cRect.left - gRect.left + cRect.width / 2 - tW / 2
        const x = Math.max(0, Math.min(rawX, Math.max(0, gRect.width - tW)))
        const spaceAbove = cRect.top - gRect.top
        const y = spaceAbove >= tH + 6 ? cRect.top - gRect.top - tH - 6 : cRect.bottom - gRect.top + 6
        tip.style.setProperty('--is-tip-x', `${Math.round(x)}px`)
        tip.style.setProperty('--is-tip-y', `${Math.round(y)}px`)
      }

      const onHeatLeave = () => {
        if (tipRef.current) tipRef.current.removeAttribute('data-show')
      }

      const kpis = [
        {
          id: 'sessions',
          label: t('homeStatSessions', lang),
          value: view.sessions === null ? '—' : hsFormatInt(view.sessions),
        },
        {
          id: 'calls',
          label: t('homeStatCalls', lang),
          value: view.calls === null ? '—' : hsFormatInt(view.calls),
        },
        {
          id: 'tokens',
          label: t('homeStatTokens', lang),
          value: hsFormatCompact(view.tokens),
          title: hsFormatInt(view.tokens),
        },
        {
          id: 'days',
          label: t('homeStatActiveDays', lang),
          value: view.activeDays === null ? '—' : hsFormatInt(view.activeDays),
        },
        {
          id: 'peak',
          label: t('homeStatPeakHour', lang),
          value: hgFormatPeakHour(view.peakHour, lang),
        },
        {
          id: 'model',
          label: t('homeStatTopModel', lang),
          value: view.topModel || '—',
          title: view.topModel || undefined,
        },
      ]

      const bookText = showBook && view.book
        ? hgFmt('homeFunBook', lang, {
            count: hsFormatInt(view.book.count),
            book: t('homeBook.' + view.book.key, lang),
          })
        : null

      return h(
        React.Fragment,
        null,
        h(
          'div',
          { className: 'is-home__stats' },
          kpis.map((item) =>
            h(
              'div',
              { key: item.id, className: 'is-home__stat', 'data-stat': item.id, 'data-skeleton': skeleton ? '' : undefined },
              h('span', { className: 'is-home__stat-label' }, item.label),
              h('span', { className: 'is-home__stat-value', title: skeleton ? undefined : (item.title ?? item.value) }, skeleton ? '' : item.value),
            ),
          ),
        ),
        h(
          'div',
          {
            ref: heatRef,
            className: 'is-home__heat',
            'data-skeleton': skeleton ? '' : undefined,
            onMouseOver: onHeatOver,
            onMouseLeave: onHeatLeave,
          },
          (view.heatmap?.cells || []).map((cell) => {
            const label = skeleton
              ? undefined
              : hgFmt('homeHeatTip', lang, {
                  date: hgFormatShortDate(cell.date, lang),
                  tokens: hsFormatCompact(cell.tokens),
                })
            return h('span', {
              key: cell.date,
              className: 'is-home__cell',
              'data-level': String(cell.level),
              'data-tip': label,
              'aria-label': label,
            })
          }),
          h('span', { ref: tipRef, className: 'is-home__tip', 'aria-hidden': true }),
        ),
        bookText ? h('div', { className: 'is-home__fun' }, bookText) : null,
      )
    }

    function HomeGuidePanel() {
      const pref = usePrefSnap()
      const st = useStatsSnap()
      const [tab, setTab] = React.useState('overview')
      const [rangeId, setRangeId] = React.useState('all')
      const lang = resolveLocale()

      const heroVisible = pref.enabled && pref.homeGuide && findTopLevelHero() !== null

      React.useEffect(() => {
        if (heroVisible) void loadStats(false)
      }, [heroVisible, pref.homeScope])

      const fallback = React.useMemo(
        () => (heroVisible && st.value === null && pref.homeScope === 'all' ? readClientFallback() : null),
        [heroVisible, st.value, pref.homeScope],
      )

      const view = React.useMemo(
        () => hsComputeView(st.value, fallback, rangeId, Date.now(), bookSeed),
        [st.value, fallback, rangeId],
      )

      if (!heroVisible) return null

      const rangeLabels = {
        all: t('homeRangeAll', lang),
        '30d': t('homeRange30d', lang),
        '7d': t('homeRange7d', lang),
      }

      return h(
        'section',
        {
          className: 'is-home',
          [PLUGIN_ATTR]: PLUGIN_ID,
          'data-computing': st.computing || st.loading ? '' : undefined,
          'aria-busy': st.computing || !view.known ? 'true' : 'false',
          // Isolate card clicks from DSH's PixelWhale blank-click listener while letting pointerdown bubble.
          onClick: (event) => event.stopPropagation(),
        },
        h(
          'div',
          { className: 'is-home__head' },
          h(
            'div',
            { className: 'is-home__tabs', role: 'tablist' },
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                className: 'is-home__tab',
                'data-active': tab === 'overview' ? '' : undefined,
                'aria-selected': tab === 'overview' ? 'true' : 'false',
                onClick: () => setTab('overview'),
              },
              t('homeTabOverview', lang),
            ),
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                className: 'is-home__tab',
                'data-active': tab === 'models' ? '' : undefined,
                'aria-selected': tab === 'models' ? 'true' : 'false',
                onClick: () => setTab('models'),
              },
              t('homeTabModels', lang),
            ),
          ),
          h(
            'div',
            { className: 'is-home__ranges', role: 'group' },
            HOME_RANGES.map((r) =>
              h(
                'button',
                {
                  key: r.id,
                  type: 'button',
                  className: 'is-home__range',
                  'data-active': rangeId === r.id ? '' : undefined,
                  'aria-pressed': rangeId === r.id ? 'true' : 'false',
                  onClick: () => setRangeId(r.id),
                },
                rangeLabels[r.id],
              ),
            ),
          ),
        ),
        tab === 'models'
          ? h(ModelsTab, { view, lang })
          : h(OverviewTab, { view, lang, showBook: pref.homeBookFun }),
      )
    }

    return { HomeGuidePanel }
  }

  function mount() {
    const components = React ? buildComponents() : null

    function syncFallbackSeat() {
      if (!components) return
      const pref = prefStore.getSnapshot()
      const hero = pref.enabled && pref.homeGuide ? findTopLevelHero() : null
      const stack = hero ? hero.querySelector('[class*="_composerHero"]') : null
      if (stack === null || stack.querySelector('[data-slot="' + HG_DOCK_SLOT + '"]') !== null) {
        unmountFallback()
        return
      }
      if (fallbackMount !== null && fallbackMount.host === stack && fallbackMount.element.parentNode === stack) {
        return
      }
      unmountFallback()
      const el = document.createElement('div')
      el.className = 'is-home-seat'
      el.setAttribute(PLUGIN_ATTR, PLUGIN_ID)
      stack.appendChild(el)
      let root = null
      if (ReactDOMClient && typeof ReactDOMClient.createRoot === 'function') {
        root = ReactDOMClient.createRoot(el)
        root.render(React.createElement(components.HomeGuidePanel))
      } else if (ReactDOM && typeof ReactDOM.render === 'function') {
        ReactDOM.render(React.createElement(components.HomeGuidePanel), el)
      }
      fallbackMount = { host: stack, element: el, root }
    }

    function syncDom() {
      if (disposed) return
      syncGuideAttr()
      syncAccountNickname()
      const heroNow = prefStore.getSnapshot().enabled && prefStore.getSnapshot().homeGuide && findTopLevelHero() !== null
      const visibilityChanged = heroNow !== wasHeroVisible
      if (heroNow && !wasHeroVisible) {
        visitSeed = Math.random()
        bookSeed = Math.random()
        pollCount = 0
        void loadStats(false)
      }
      if (!heroNow && wasHeroVisible) {
        clearPoll()
      }
      wasHeroVisible = heroNow
      syncHeadline()
      syncFallbackSeat()
      if (visibilityChanged) emitStats()
    }

    const unsubBus = bus.subscribe(['mode', 'yield', 'shell', 'composer', 'lang'], syncDom, 62)
    const unsubPref = prefStore.subscribe(() => {
      syncDom()
      emitStats()
    })

    const onFocus = () => {
      if (disposed || document.hidden) return
      const pref = prefStore.getSnapshot()
      if (!pref.enabled || !pref.homeGuide || findTopLevelHero() === null) return
      if (Date.now() - statsState.answeredAt >= HG_FOCUS_REFRESH_MS) {
        void loadStats(true)
      }
    }
    window.addEventListener('focus', onFocus)

    let offConn = null
    let offSlots = null
    let offSlotReg = null
    let offInner = null
    const disposeHandle = (handle) => {
      if (!handle) return
      try {
        if (typeof handle.dispose === 'function') handle.dispose()
        else if (typeof handle === 'function') handle()
      } catch { /* ignore */ }
    }

    if (ctx && typeof ctx.inject === 'function') {
      offConn = ctx.inject(['connection'], (scope) => {
        const conn = hgSafeService(scope, 'connection')
        rpcRef = conn?.rpc ?? null
        if (rpcRef && findTopLevelHero() !== null) void loadStats(false)
        return () => {
          if (rpcRef === (conn?.rpc ?? null)) rpcRef = null
        }
      })

      if (components) {
        const registerDock = (scope) => {
          activeScope = scope
          const slots = hgSafeService(scope, 'slots')
          if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return undefined
          const stop = slots.inject(HG_DOCK_SLOT, () => {
            try {
              return slots.register(
                { name: HG_DOCK_SLOT, id: HG_SLOT_ID, order: 40 },
                components.HomeGuidePanel,
              )
            } catch {
              return () => {}
            }
          })
          offSlotReg = stop
          syncDom()
          return () => {
            if (activeScope === scope) activeScope = null
            disposeHandle(stop)
            if (offSlotReg === stop) offSlotReg = null
          }
        }

        offSlots = ctx.inject(['slots'], (outer) => {
          const opts = []
          for (const k of ['sessions', 'workspaces']) {
            if (hgSafeService(outer, k)) opts.push(k)
          }
          if (opts.length > 0 && typeof outer.inject === 'function') {
            offInner = outer.inject(opts, (inner) => registerDock(inner))
            return () => disposeHandle(offInner)
          }
          return registerDock(outer)
        })
      }
    }

    syncDom()

    return () => {
      disposed = true
      clearPoll()
      window.removeEventListener('focus', onFocus)
      unsubBus()
      unsubPref()
      unmountFallback()
      headlinePatcher.restoreAll()
      accountPatcher.restoreAll()
      document.documentElement.removeAttribute(HOME_GUIDE_ATTR)
      disposeHandle(offSlotReg)
      disposeHandle(offInner)
      disposeHandle(offSlots)
      disposeHandle(offConn)
      statsListeners.clear()
      activeScope = null
      rpcRef = null
    }
  }

  return { mount }
}
