// Standalone unified model selector & physical reasoning effort slider.
// Architecture A (Hybrid Base):
// - Anchors invisibly in `conversation.input.right` to resolve every composer's
//   exact `sessionId` and `[data-composer-card]` without taking over the single
//   `conversation.input.model` slot (preserving native child slots .label / .options / .pane
//   and DS-Bot's priority -100 shadowing cleanly).
// - Drives model catalog & selection through official `ctx.modelDirectories`.
// - Zero-idle overhead: 0 rAF / 0 Canvas / 0 star animations when popover is closed.
import { DISABLED_ATTR, PLUGIN_ATTR, PLUGIN_ID } from './constants.js'
import { ES_CLAUDE_SWEEP_MS, ES_DRAG_THRESHOLD_PX, ES_KNOB_RADIUS, ES_PARTICLES, ES_POINTER_SPEED_EMA, ES_TRACK_HEIGHT, esBuildEffortChoices, esClamp01, esClaudeIntensityFor, esClaudeSpeedFor, esDetentTargetIndex, esEnergyForPct, esEnergyStopsFor, esFillBackgroundFor, esFilterModelGroups, esGlowPaletteFromRgb, esIndexFromPct, esIndexOfEffort, esIsAutoLevel, esIsNeutralStartLevel, esIsOffLevel, esKnobOffsetOf, esModelKey, esMotionParamsForMode, esMotionSettled, esMotionStep, esPaintClaudeDither, esPctFromIndex, esReleaseIndexFor, esResolveSliderTheme, esResolveTargetEffort, esSpeedFor, esStarBrightnessFor, esStarCountFor, esStarDelayFor, esStarDurationFor, esStarHash01, esStarLayerOpacityFor, esValueColorFor } from './effort-engine.js'
import { t } from './i18n.js'
import { DSW_ICONS } from './icons.js'
import { MODEL_DIR_EMPTY_SNAPSHOT, createPerModelEffortMemory, findCatalogModel, formatModelSelectError, resolveEffectiveEffortId, resolveModelDirectory, sameModelSelection } from './model-directory.js'
import { prefs } from './prefs.js'

const MP_ANCHOR_SLOT = 'conversation.input.right'
const MP_ANCHOR_ID = 'illuminating-model-picker'
const MP_ANCHOR_ORDER = 90
const MP_EXTERNAL_SLIDER_ID = 'codex-effort-slider'
const MP_OPTIONS_SLOT = 'conversation.input.model.options'
const MP_PANE_SLOT = 'conversation.input.model.pane'
const MP_AGENT_TEAM_ID = 'agent-team'
const MP_EMPTY_STORE = Object.freeze({ getSnapshot: () => undefined, subscribe: () => () => {} })

function mpPrefersReducedMotion() {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch (error) {
    return false
  }
}

function mpIsDarkTheme() {
  return typeof document !== 'undefined' && document.body ? document.body.hasAttribute('data-ds-dark-theme') : true
}

function mpResolveLang() {
  return typeof document !== 'undefined' && document.documentElement ? document.documentElement.lang : 'zh'
}

function mpIsStandaloneActive() {
  if (typeof document === 'undefined' || !document.documentElement || !document.body) return false
  return (
    document.body.getAttribute('data-is-mode') === 'standalone' &&
    !document.documentElement.hasAttribute('data-is-yielded') &&
    !document.documentElement.hasAttribute(DISABLED_ATTR) &&
    !document.documentElement.hasAttribute('data-dsh-skin')
  )
}

function mpSafeService(target, key) {
  if (!target) return null
  if (typeof target.get === 'function') {
    try {
      const svc = target.get(key)
      if (svc) return svc
    } catch (error) { /* ignore */ }
  }
  try {
    return target[key] || null
  } catch (error) {
    return null
  }
}

export function detectExternalEffortSlider(ctx, doc) {
  try {
    const slots = mpSafeService(ctx, 'slots')
    if (slots && typeof slots.entries === 'function') {
      const entries = slots.entries(MP_ANCHOR_SLOT)
      if (Array.isArray(entries) && entries.some((e) => e && e.options && e.options.id === MP_EXTERNAL_SLIDER_ID)) {
        return true
      }
    }
  } catch (error) { /* ignore */ }
  const d = doc || (typeof document !== 'undefined' ? document : null)
  if (d && typeof d.querySelector === 'function') {
    if (d.querySelector('[data-ces-part="anchor"], [data-ces-part="root"]') !== null) return true
  }
  return false
}

function mpSlotEntries(slots, slotName) {
  if (!slots) return []
  try {
    const list = typeof slots.entriesOfSlot === 'function'
      ? slots.entriesOfSlot(slotName)
      : typeof slots.entries === 'function'
        ? slots.entries(slotName)
        : null
    return Array.isArray(list) ? list : []
  } catch (error) {
    return []
  }
}

export function getThirdPartyModelOptionEntries(ctx) {
  const entries = mpSlotEntries(mpSafeService(ctx, 'slots'), MP_OPTIONS_SLOT)
  return entries.filter((entry) => {
    if (!entry || typeof entry.component !== 'function') return false
    const id = entry.options && entry.options.id
    return id !== MP_AGENT_TEAM_ID
  })
}

export function getModelPaneEntry(ctx, paneKey) {
  if (typeof paneKey !== 'string' || !paneKey) return null
  const entries = mpSlotEntries(mpSafeService(ctx, 'slots'), MP_PANE_SLOT)
  return entries.find((entry) => entry && typeof entry.component === 'function' && entry.options && entry.options.key === paneKey) || null
}

function mpGetAgentTeamsService(ctx) {
  const direct = mpSafeService(ctx, 'remote.agentTeams') || mpSafeService(ctx, 'remote:agentTeams')
  if (direct && typeof direct.setEnabled === 'function') return direct
  const remote = mpSafeService(ctx, 'remote')
  if (remote && remote.agentTeams && typeof remote.agentTeams.setEnabled === 'function') return remote.agentTeams
  return null
}

function mpHostHasVisibleContent(el) {
  if (!el || !el.childNodes) return false
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && !n.hidden) return true
    if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim().length > 0) return true
  }
  return false
}

function mpCapHookName(name) {
  return 'use' + (name ? name[0].toUpperCase() + name.slice(1) : '')
}

function mpCreateSlotEntrySupport(React) {
  const hookCache = new WeakMap()
  const keyedHookCache = new WeakMap()
  const injectCache = new WeakMap()
  const localeCache = new WeakMap()

  function makeStoreHook(storeLike) {
    const src = storeLike && typeof storeLike.subscribe === 'function' && typeof storeLike.getSnapshot === 'function'
      ? storeLike
      : MP_EMPTY_STORE
    const cached = hookCache.get(src)
    if (cached) return cached
    const subscribe = (fn) => src.subscribe(fn)
    const getSnapshot = () => src.getSnapshot()
    const useBound = (selector, isEqual = Object.is) => {
      const memoRef = React.useRef({ has: false, value: undefined })
      const read = () => {
        const snap = getSnapshot()
        const next = typeof selector === 'function' ? selector(snap) : snap
        if (memoRef.current.has && isEqual(memoRef.current.value, next)) return memoRef.current.value
        memoRef.current.has = true
        memoRef.current.value = next
        return next
      }
      return React.useSyncExternalStore(subscribe, read, read)
    }
    hookCache.set(src, useBound)
    return useBound
  }

  function makeKeyedHook(getter) {
    const cached = keyedHookCache.get(getter)
    if (cached) return cached
    const useKeyed = (key, selector, isEqual) => {
      const target = typeof selector === 'string' ? getter(key, selector) : getter(key)
      const useBound = makeStoreHook(target)
      return typeof selector === 'function' ? useBound(selector, isEqual) : useBound()
    }
    keyedHookCache.set(getter, useKeyed)
    return useKeyed
  }

  function transformInjected(raw) {
    if (!raw || typeof raw !== 'object') return {}
    const { hooks, keyedHooks, ...rest } = raw
    if (hooks && typeof hooks === 'object') {
      for (const [k, v] of Object.entries(hooks)) rest[mpCapHookName(k)] = makeStoreHook(v)
    }
    if (keyedHooks && typeof keyedHooks === 'object') {
      for (const [k, v] of Object.entries(keyedHooks)) {
        if (typeof v === 'function') rest[mpCapHookName(k)] = makeKeyedHook(v)
      }
    }
    return rest
  }

  function resolveEntryInject(entry, sessionId) {
    if (!entry) return {}
    const injectFn = typeof entry.inject === 'function'
      ? entry.inject
      : (entry.options && typeof entry.options.inject === 'function' ? entry.options.inject : null)
    const storeDecl = entry.store !== undefined ? entry.store : (entry.options && entry.options.store)
    if (!injectFn && !storeDecl) return {}
    let bySession = injectCache.get(entry)
    if (!bySession) {
      bySession = new Map()
      injectCache.set(entry, bySession)
    }
    const cacheKey = sessionId == null ? '' : String(sessionId)
    if (bySession.has(cacheKey)) {
      const hit = bySession.get(cacheKey)
      bySession.delete(cacheKey)
      bySession.set(cacheKey, hit)
      return hit
    }
    let out = {}
    if (injectFn) {
      try {
        out = transformInjected(injectFn(sessionId))
      } catch (error) {
        out = {}
      }
    }
    if (storeDecl) {
      try {
        const handle = typeof storeDecl === 'function' ? storeDecl(sessionId) : storeDecl
        if (handle && typeof handle === 'object') {
          if (typeof handle.subscribe === 'function' && typeof handle.getSnapshot === 'function') {
            out.useStore = makeStoreHook(handle)
          }
          if (handle.actions !== undefined) out.actions = handle.actions
        }
      } catch (error) { /* ignore */ }
    }
    if (bySession.size >= 32) {
      const oldest = bySession.keys().next().value
      if (oldest !== undefined) bySession.delete(oldest)
    }
    bySession.set(cacheKey, out)
    return out
  }

  function resolveEntryLocale(seatCtx, ns, lang) {
    if (typeof ns !== 'string' || !ns) return undefined
    const loc = mpSafeService(seatCtx, 'locale')
    if (!loc || typeof loc.bind !== 'function') return undefined
    let byNs = localeCache.get(loc)
    if (!byNs) {
      byNs = new Map()
      localeCache.set(loc, byNs)
    }
    const hit = byNs.get(ns)
    if (hit && hit.lang === lang) return hit.t
    try {
      const bound = loc.bind(ns)
      const wrapped = (key, params) => bound(key, params)
      byNs.set(ns, { lang, t: wrapped })
      return wrapped
    } catch (error) {
      return undefined
    }
  }

  const SlotEntryBoundary = typeof React.Component === 'function'
    ? class SlotEntryBoundary extends React.Component {
        constructor(props) {
          super(props)
          this.state = { failed: false }
        }
        static getDerivedStateFromError() {
          return { failed: true }
        }
        componentDidCatch(error) {
          try { console.warn('[illuminating-skin][model-picker] hosted slot entry failed:', this.props.entryId, error) } catch (_) { /* ignore */ }
        }
        render() {
          return this.state.failed ? null : this.props.children
        }
      }
    : (p) => (p ? p.children : null)

  function SlotEntryRendererRaw({ entry, seatCtx, standardProps, sessionId, lang, ownerProps }) {
    if (!entry || typeof entry.component !== 'function') return null
    const injected = resolveEntryInject(entry, sessionId)
    const ns = typeof entry.locale === 'string' ? entry.locale : (entry.options && entry.options.locale)
    const boundT = resolveEntryLocale(seatCtx, ns, lang)
    const merged = Object.assign({}, standardProps, injected, ownerProps, boundT ? { t: boundT } : null)
    return React.createElement(entry.component, merged)
  }
  const SlotEntryRenderer = typeof React.memo === 'function' ? React.memo(SlotEntryRendererRaw) : SlotEntryRendererRaw

  return { resolveEntryInject, resolveEntryLocale, SlotEntryBoundary, SlotEntryRenderer }
}

function mpResolveBadgeText(ctx, text) {
  if (text == null) return ''
  if (typeof text === 'string') return text
  try {
    const loc = mpSafeService(ctx, 'locale')
    if (loc && typeof loc.resolveText === 'function') {
      const resolved = loc.resolveText(text)
      if (typeof resolved === 'string') return resolved
    }
  } catch (error) { /* fallback */ }
  if (typeof text === 'object') {
    const lang = mpResolveLang()
    const isEn = /^en(?:\b|-|_)/i.test(String(lang || '').trim())
    return (isEn ? text.en || text.zh : text.zh || text.en) || Object.values(text).find((v) => typeof v === 'string') || ''
  }
  return String(text)
}

function mpFindNativeTrigger(slot) {
  if (!slot || typeof slot.querySelector !== 'function') return null
  return slot.querySelector(':scope > button[aria-haspopup="menu"]:not(.is-mp-trigger), :scope > :not(.is-mp-host) button[aria-haspopup="menu"]')
}

function mpSpriteEl(React, iconKey, size, className) {
  const sym = DSW_ICONS[iconKey]
  return React.createElement(
    'svg',
    { className, width: size, height: size, viewBox: '0 0 16 16', 'aria-hidden': true },
    React.createElement('use', { href: '#' + sym }),
  )
}

function mpUseSyncStore(React, subscribe, getSnapshot) {
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

function mpSetStarPlaybackRate(meta, rate) {
  if (!meta || !meta.el || typeof meta.el.getAnimations !== 'function') return
  try {
    if (!meta.animations || !meta.animations.length) {
      meta.animations = meta.el.getAnimations()
    }
    const anims = meta.animations
    for (let i = 0; i < anims.length; i++) {
      if (anims[i] && Math.abs((anims[i].playbackRate || 1) - rate) > 0.02) {
        anims[i].playbackRate = rate
      }
    }
  } catch (error) { /* ignore browsers without Web Animations */ }
}

// Re-sample vertical lane (4 bands, least-populated preference) on each star pass.
function mpOnStarIteration(event, starMeta) {
  if (!event || event.animationName !== 'is-es-star-sweep' || !Array.isArray(starMeta)) return
  const slot = starMeta.find((s) => s && s.el === event.target)
  if (!slot) return
  slot.lap += 1
  const turn = slot.id + slot.lap * starMeta.length
  const pop = [0, 0, 0, 0]
  for (let i = 0; i < starMeta.length; i++) {
    if (starMeta[i]) pop[starMeta[i].band] += 1 + (starMeta[i].visible ? 1 : 0)
  }
  const first = (slot.band + 1 + Math.floor(esStarHash01(turn, 73) * 3)) % 4
  let band = first
  for (let j = 1; j < 4; j++) {
    const cand = (first + j) % 4
    if (cand !== slot.band && pop[cand] < pop[band]) band = cand
  }
  slot.band = band
  slot.el.style.top = (8 + 21 * (band + esStarHash01(turn, 113))).toFixed(2) + '%'
  const b = ((esStarBrightnessFor(slot.id) + esStarBrightnessFor(turn)) / 2).toFixed(3)
  slot.bStr = b
  if (slot.dot) {
    slot.dot.style.setProperty('--is-es-b', b)
    if (slot.visible) slot.dot.style.opacity = b
  }
}

export function createModelPickerController({ React, ReactDOM, ctx, bus, prefStore }) {
  const store = prefStore || prefs
  const statusListeners = new Set()
  const perModelMemory = createPerModelEffortMemory(store)
  let statusSnap = Object.freeze({ status: 'paused', externalDetected: false })
  let activeScope = null
  let disposed = false

  function serviceCtx() {
    return activeScope || ctx
  }

  function updateStatus(nextStatus, externalDetected) {
    if (statusSnap.status === nextStatus && statusSnap.externalDetected === externalDetected) return
    statusSnap = Object.freeze({ status: nextStatus, externalDetected })
    for (const fn of [...statusListeners]) {
      try { fn(statusSnap) } catch (error) { /* isolate */ }
    }
  }

  function evaluateActiveState(prefSnap) {
    const ext = detectExternalEffortSlider(serviceCtx())
    if (!mpIsStandaloneActive() || !prefSnap.enabled || !prefSnap.modelPicker) {
      return { active: false, status: 'paused', externalDetected: ext }
    }
    if (ext && !prefSnap.effortForceTakeover) {
      return { active: false, status: 'coexist-yielded', externalDetected: true }
    }
    return { active: true, status: 'ok', externalDetected: ext }
  }

  function syncStatus(prefSnap) {
    const res = evaluateActiveState(prefSnap)
    updateStatus(res.status, res.externalDetected)
    return res
  }

  function buildComponents() {
    const h = React.createElement

    function EffortSliderSectionRaw({
      modelKey,
      choices,
      currentEffort,
      isAuto,
      sliderTheme,
      glowRgb,
      isDark,
      motionPref,
      ticksPref,
      shakeEnabled,
      lightRender,
      locked,
      errorText,
      lang,
      panelRef,
      onPreviewEffort,
      onCommitEffort,
      onToggleAuto,
    }) {
      const manual = choices.manual
      const count = manual.length
      const singleLocked = !choices.autoOption && count <= 1
      const sliderDisabled = locked || singleLocked || (choices.autoOnly && count === 0)
      const stops = React.useMemo(() => esEnergyStopsFor(manual), [manual])
      const glowPal = React.useMemo(() => (sliderTheme === 'glow' ? esGlowPaletteFromRgb(glowRgb) : null), [sliderTheme, glowRgb])
      const glowRgbVar = sliderTheme === 'glow'
        ? glowPal.glowRgb
        : sliderTheme === 'claude'
          ? '167, 139, 250'
          : '168, 85, 247'

      const committedIdx = isAuto ? -1 : esIndexOfEffort(manual, currentEffort)
      const prevModelKeyRef = React.useRef(modelKey)
      const lastValidIdxRef = React.useRef(Math.max(0, Math.floor((count - 1) / 2)))
      const draftIndexRef = React.useRef(null)
      const detentIndexRef = React.useRef(-1)
      if (prevModelKeyRef.current !== modelKey) {
        prevModelKeyRef.current = modelKey
        lastValidIdxRef.current = committedIdx >= 0 ? committedIdx : Math.max(0, Math.floor((count - 1) / 2))
        draftIndexRef.current = null
        detentIndexRef.current = -1
      }
      if (committedIdx >= 0) lastValidIdxRef.current = committedIdx
      const fallbackIdx = lastValidIdxRef.current >= 0 && lastValidIdxRef.current < count
        ? lastValidIdxRef.current
        : Math.max(0, Math.floor((count - 1) / 2))
      const officialIdx = committedIdx >= 0 ? committedIdx : fallbackIdx
      const officialPct = isAuto && count > 1 ? 0.5 : esPctFromIndex(officialIdx, count)

      const trackRef = React.useRef(null)
      const trackGlowRef = React.useRef(null)
      const visualsRef = React.useRef(null)
      const fillRef = React.useRef(null)
      const energyRef = React.useRef(null)
      const starsRef = React.useRef(null)
      const starsStageRef = React.useRef(null)
      const knobCarrierRef = React.useRef(null)
      const canvasRef = React.useRef(null)
      const valueRef = React.useRef(null)
      const rowRef = React.useRef(null)
      const tickRefs = React.useRef([])
      const starMetaRef = React.useRef([])

      const draggingRef = React.useRef(false)
      const hasDraggedRef = React.useRef(false)
      const downXRef = React.useRef(null)
      const activePointerIdRef = React.useRef(null)
      const cachedRectRef = React.useRef(null)
      const dragCleanupRef = React.useRef(null)
      const dragPaintRafRef = React.useRef(null)
      const lastPtrPctRef = React.useRef(null)
      const lastPtrMsRef = React.useRef(0)
      const ptrSpeedRef = React.useRef(0)
      const motionRef = React.useRef({ x: officialPct, v: 0, a: 0, target: officialPct })
      const rafRef = React.useRef(null)
      const lastFrameRef = React.useRef(0)
      const lastStarPaintRef = React.useRef(0)
      const claudeRafRef = React.useRef(null)
      const claudeStartRef = React.useRef(0)
      const claudeFlowRef = React.useRef(0)
      const claudeLastRef = React.useRef(0)
      const claudeLastPaintRef = React.useRef(0)
      const claudeLastTwRef = React.useRef(-1)
      const claudeStateRef = React.useRef({ active: false, intensity: 0, speed: 0 })
      const lastVisRef = React.useRef({})
      const lastLabelRef = React.useRef('')

      const reducedMotion = mpPrefersReducedMotion()
      const effectiveMotion = reducedMotion ? 'quick' : motionPref

      const latestRef = React.useRef({})
      latestRef.current = {
        choices, manual, count, isAuto, sliderTheme, glowRgb, glowPal, isDark,
        stops, effectiveMotion, ticksPref, shakeEnabled, lightRender, sliderDisabled,
        officialIdx, officialPct, onPreviewEffort, onCommitEffort,
      }

      // Pure compositor WAAPI label rise (zero offsetWidth forced reflow; skipped under lightRender)
      const triggerRise = React.useCallback((nextText) => {
        const valEl = valueRef.current
        if (!valEl || lastLabelRef.current === nextText) return
        const hadPrev = lastLabelRef.current !== ''
        lastLabelRef.current = nextText
        valEl.textContent = nextText
        if (!hadPrev || latestRef.current.lightRender || mpPrefersReducedMotion() || typeof valEl.animate !== 'function') return
        try {
          valEl.animate(
            [
              { transform: 'translate3d(0,55%,0) scale(.97)', opacity: 0 },
              { transform: 'translate3d(0,-4%,0) scale(1.01)', opacity: 1, offset: 0.72 },
              { transform: 'translate3d(0,0,0) scale(1)', opacity: 1 },
            ],
            { duration: 220, easing: 'cubic-bezier(.2,.85,.25,1)' },
          )
        } catch (error) { /* ignore */ }
      }, [])

      // Pure compositor WAAPI max-tier feedback (zero offsetWidth reflow & zero filter:blur; skipped under lightRender)
      const triggerMaxFeedback = React.useCallback(() => {
        const cur = latestRef.current
        if (!cur.shakeEnabled || cur.lightRender || cur.effectiveMotion === 'quick' || mpPrefersReducedMotion()) return
        const panel = panelRef && panelRef.current
        if (panel && typeof panel.animate === 'function') {
          try {
            panel.animate(
              [
                { transform: 'translate3d(0,0,0)' },
                { transform: 'translate3d(2px,0,0)', offset: 0.25 },
                { transform: 'translate3d(-1.5px,0,0)', offset: 0.55 },
                { transform: 'translate3d(1px,0,0)', offset: 0.8 },
                { transform: 'translate3d(0,0,0)' },
              ],
              { duration: 160, easing: 'cubic-bezier(.36,.07,.19,.97)' },
            )
          } catch (error) { /* ignore */ }
        }
        const valEl = valueRef.current
        if (valEl && typeof valEl.animate === 'function') {
          try {
            valEl.animate(
              [
                { transform: 'scale(1)' },
                { transform: 'scale(1.09)', offset: 0.35 },
                { transform: 'scale(1)' },
              ],
              { duration: 260, easing: 'cubic-bezier(.16,1,.3,1)' },
            )
          } catch (error) { /* ignore */ }
        }
      }, [panelRef])

      const stopClaudeLoop = React.useCallback(() => {
        if (claudeRafRef.current !== null) {
          cancelAnimationFrame(claudeRafRef.current)
          claudeRafRef.current = null
        }
      }, [])

      const stepClaude = React.useCallback((ts) => {
        claudeRafRef.current = null
        const cState = claudeStateRef.current
        const canvas = canvasRef.current
        const track = trackRef.current
        if (!cState.active || cState.intensity <= 0 || !canvas || !track) return
        const now = typeof ts === 'number' && ts > 0 ? ts : performance.now()
        const rect = cachedRectRef.current || (cachedRectRef.current = track.getBoundingClientRect())
        const cw = Math.max(1, Math.round(rect.width || 240))
        const ch = Math.max(1, Math.round(rect.height || ES_TRACK_HEIGHT))
        const tw = Math.max(1, Math.round(ES_KNOB_RADIUS + (cw - ES_KNOB_RADIUS * 2) * esClamp01(motionRef.current.x)))
        const widthMoved = Math.abs(tw - claudeLastTwRef.current) >= 1
        // Cap ambient dither refresh to ~30fps while keeping drag width updates responsive
        if (!widthMoved && claudeLastPaintRef.current > 0 && now - claudeLastPaintRef.current < 32) {
          claudeRafRef.current = requestAnimationFrame(stepClaude)
          return
        }
        claudeLastPaintRef.current = now
        claudeLastTwRef.current = tw
        const progress = Math.min(1, Math.max(0, (now - claudeStartRef.current) / ES_CLAUDE_SWEEP_MS))
        const dt = claudeLastRef.current > 0 ? Math.min(0.05, Math.max(0, (now - claudeLastRef.current) / 1000)) : 0
        claudeLastRef.current = now
        claudeFlowRef.current += dt * cState.speed
        const dpr = Math.min(1.5, Math.max(1, (typeof window !== 'undefined' && window.devicePixelRatio) || 1))
        const bw = Math.round(cw * dpr)
        const bh = Math.round(ch * dpr)
        if (canvas.width !== bw) canvas.width = bw
        if (canvas.height !== bh) canvas.height = bh
        const ctx2d = canvas.getContext && canvas.getContext('2d')
        if (ctx2d) {
          if (typeof ctx2d.setTransform === 'function') ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0)
          if (tw < cw) ctx2d.clearRect(0, 0, cw, ch)
          esPaintClaudeDither(ctx2d, tw, ch, latestRef.current.isDark, progress, claudeFlowRef.current, cState.intensity)
        }
        // Under global lightRender, paint static dither once on position change with 0 ambient rAF ticks
        if (!latestRef.current.lightRender) {
          claudeRafRef.current = requestAnimationFrame(stepClaude)
        }
      }, [])

      const paintVisual = React.useCallback((pct, showIdx, isPreview, frameTime) => {
        const cur = latestRef.current
        const track = trackRef.current
        if (!track) return
        const vis = lastVisRef.current
        const p = esClamp01(pct)
        const showAuto = cur.isAuto && !isPreview
        const safeIdx = cur.count > 0 ? Math.max(0, Math.min(cur.count - 1, showIdx)) : 0
        const lvl = showAuto ? cur.choices.autoOption : cur.manual[safeIdx]
        const isMax = !showAuto && !cur.sliderDisabled && cur.count > 1 && safeIdx === cur.count - 1 && !esIsOffLevel(lvl)
        const energy = (cur.sliderDisabled || showAuto) ? 0 : esEnergyForPct(p, cur.stops.start)
        const offsetCss = esKnobOffsetOf(p, ES_KNOB_RADIUS)
        const energyStr = String(Math.round(energy * 50) / 50)
        const energyFlag = energy > 0 ? '1' : '0'
        const energyChanged = vis.energyFlag !== energyFlag
        const idxStr = String(safeIdx)
        const nameStr = lvl ? lvl.name : ''

        // Direct compositor writes on target layers only (ZERO inherited CSS vars on .is-es-track;
        // skip hidden star-stage mutations when starfield is inactive or under lightRender)
        const starsActive = !cur.lightRender && cur.sliderTheme !== 'claude' && energy > 0
        if (vis.fill !== offsetCss) {
          vis.fill = offsetCss
          if (visualsRef.current) visualsRef.current.style.clipPath = 'inset(0 calc(100% - ' + offsetCss + ') 0 0)'
        }
        if (starsActive && vis.starsOffset !== offsetCss) {
          vis.starsOffset = offsetCss
          if (starsStageRef.current) starsStageRef.current.style.transform = 'translate3d(calc(' + offsetCss + ' - 100%),0,0)'
        }
        const knobTx = 'translate3d(' + (p * 100).toFixed(3) + '%,0,0)'
        if (vis.knobTx !== knobTx) {
          vis.knobTx = knobTx
          if (knobCarrierRef.current) knobCarrierRef.current.style.transform = knobTx
        }
        if (vis.energy !== energyStr) {
          vis.energy = energyStr
          if (energyRef.current) energyRef.current.style.opacity = energyStr
          if (trackGlowRef.current) trackGlowRef.current.style.opacity = energyStr
        }
        if (energyChanged) { vis.energyFlag = energyFlag; track.setAttribute('data-energy', energyFlag) }
        if (vis.idxStr !== idxStr) { vis.idxStr = idxStr; track.setAttribute('aria-valuenow', idxStr) }
        if (vis.nameStr !== nameStr) { vis.nameStr = nameStr; track.setAttribute('aria-valuetext', nameStr) }

        const maxFlag = isMax ? '1' : '0'
        if (rowRef.current && vis.maxFlag !== maxFlag) {
          vis.maxFlag = maxFlag
          rowRef.current.setAttribute('data-es-max', maxFlag)
        }

        if (fillRef.current) {
          const fillBg = esFillBackgroundFor(p, cur.stops.start, cur.stops.end, cur.sliderTheme, cur.glowRgb)
          if (vis.fillBg !== fillBg) { vis.fillBg = fillBg; fillRef.current.style.background = fillBg }
        }
        if (energyRef.current) {
          const glowBg = cur.sliderTheme === 'glow' && cur.glowPal
            ? 'linear-gradient(90deg, ' + cur.glowPal.endHex + ' 0%, ' + cur.glowPal.midHex + ' 55%, ' + cur.glowPal.startHex + ' 100%)'
            : ''
          if (vis.glowBg !== glowBg) {
            vis.glowBg = glowBg
            if (glowBg) energyRef.current.style.setProperty('--is-es-energy-bg', glowBg)
            else energyRef.current.style.removeProperty('--is-es-energy-bg')
          }
        }

        const color = (cur.sliderDisabled || showAuto)
          ? ''
          : esValueColorFor(lvl, safeIdx, cur.count, isMax, cur.stops.hasNeutralFirst, cur.sliderTheme, cur.glowRgb, cur.isDark)
        if (lvl) triggerRise(lvl.name)
        if (valueRef.current && valueRef.current.style.color !== color) {
          valueRef.current.style.color = color
        }

        // Update tick dot highlights via data-state (never clobbered by React re-renders)
        for (let i = 0; i < cur.count; i++) {
          const tn = tickRefs.current[i]
          if (!tn) continue
          const tickPct = esPctFromIndex(i, cur.count)
          const reached = p + 1e-4 >= tickPct
          const nextState = cur.ticksPref === 'dim' ? 'dim' : reached ? 'on' : 'off'
          if (tn.getAttribute('data-state') !== nextState) tn.setAttribute('data-state', nextState)
        }

        // Claude dither vs Codex/Glow starfield
        if (cur.sliderTheme === 'claude') {
          const intensity = (cur.sliderDisabled || showAuto || cur.count <= 1) ? 0 : esClaudeIntensityFor(p, cur.stops.start)
          const speed = esClaudeSpeedFor(p, cur.stops.start)
          const active = intensity > 0
          const wasActive = claudeStateRef.current.active
          claudeStateRef.current = { active, intensity, speed }
          if (active) {
            if (!wasActive) {
              claudeStartRef.current = performance.now()
              claudeLastRef.current = 0
              claudeLastPaintRef.current = 0
              claudeLastTwRef.current = -1
            }
            if (cur.lightRender) {
              stopClaudeLoop()
              const canvas = canvasRef.current
              const rect = cachedRectRef.current || (cachedRectRef.current = track.getBoundingClientRect())
              const cw = Math.max(1, Math.round(rect.width || 240))
              const ch = Math.max(1, Math.round(rect.height || ES_TRACK_HEIGHT))
              const tw = Math.max(1, Math.round(ES_KNOB_RADIUS + (cw - ES_KNOB_RADIUS * 2) * p))
              if (canvas && tw !== claudeLastTwRef.current) {
                claudeLastTwRef.current = tw
                const dpr = Math.min(1.5, Math.max(1, (typeof window !== 'undefined' && window.devicePixelRatio) || 1))
                const bw = Math.round(cw * dpr)
                const bh = Math.round(ch * dpr)
                if (canvas.width !== bw) canvas.width = bw
                if (canvas.height !== bh) canvas.height = bh
                const ctx2d = canvas.getContext && canvas.getContext('2d')
                if (ctx2d) {
                  if (typeof ctx2d.setTransform === 'function') ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0)
                  if (tw < cw) ctx2d.clearRect(0, 0, cw, ch)
                  esPaintClaudeDither(ctx2d, tw, ch, cur.isDark, 1, 0, intensity)
                }
              }
            } else if (claudeRafRef.current === null) {
              claudeRafRef.current = requestAnimationFrame(stepClaude)
            }
          } else {
            stopClaudeLoop()
          }
        } else {
          claudeStateRef.current = { active: false, intensity: 0, speed: 0 }
          stopClaudeLoop()
          if (cur.lightRender) {
            if (starsRef.current && vis.starOp !== '0') { vis.starOp = '0'; starsRef.current.style.opacity = '0' }
          } else {
            // Throttle particle opacity & cached playbackRate updates to 30Hz during continuous motion
            const allowParticleTick = frameTime === undefined || energyChanged || frameTime - lastStarPaintRef.current >= 33
            if (allowParticleTick) {
              if (frameTime !== undefined) lastStarPaintRef.current = frameTime
              if (starsRef.current) {
                const starOp = String(esStarLayerOpacityFor(energy))
                if (vis.starOp !== starOp) { vis.starOp = starOp; starsRef.current.style.opacity = starOp }
              }
              const visCount = esStarCountFor(p, cur.stops.start)
              const rateQ = Math.round((cur.effectiveMotion === 'quick' ? 0.45 : esSpeedFor(p, cur.stops.start)) * 10) / 10
              const metas = starMetaRef.current
              for (let i = 0; i < metas.length; i++) {
                const m = metas[i]
                if (!m || !m.el) continue
                const show = i < visCount
                if (show !== m.visible) {
                  m.visible = show
                  if (m.dot) m.dot.style.opacity = show ? m.bStr : '0'
                }
                if (show && m.rate !== rateQ) {
                  m.rate = rateQ
                  mpSetStarPlaybackRate(m, rateQ)
                }
              }
            }
          }
        }

        if (typeof cur.onPreviewEffort === 'function') {
          cur.onPreviewEffort(isPreview && lvl ? { text: lvl.name, color } : null)
        }
      }, [stepClaude, stopClaudeLoop, triggerRise])

      const stopMotionLoop = React.useCallback(() => {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current)
          rafRef.current = null
        }
        lastFrameRef.current = 0
      }, [])

      const stepMotion = React.useCallback((ts) => {
        rafRef.current = null
        const cur = latestRef.current
        const m = motionRef.current
        const params = esMotionParamsForMode(cur.effectiveMotion)
        const now = typeof ts === 'number' && ts > 0 ? ts : performance.now()
        const rawDt = lastFrameRef.current > 0 ? (now - lastFrameRef.current) / 1000 : 1 / 60
        lastFrameRef.current = now

        // Stability-safe wall-clock sub-stepping (cap 180ms in <=25ms slices) so a host hiccup
        // stays faithful to elapsed wall-clock time instead of stretching into multi-jump lag.
        let remaining = Math.min(0.18, Math.max(0, rawDt))
        if (remaining <= 0) {
          esMotionStep(m, 1 / 60, params)
        } else {
          while (remaining > 1e-4 && !esMotionSettled(m, params)) {
            const slice = Math.min(0.025, remaining)
            esMotionStep(m, slice, params)
            remaining -= slice
          }
        }
        const showIdx = draftIndexRef.current !== null ? draftIndexRef.current : cur.officialIdx
        const settled = esMotionSettled(m, params)
        paintVisual(m.x, showIdx, draggingRef.current, settled ? undefined : now)

        if (!settled) {
          rafRef.current = requestAnimationFrame(stepMotion)
        } else {
          m.x = esClamp01(m.target)
          m.v = 0
          m.a = 0
          lastFrameRef.current = 0
          if (!draggingRef.current) draftIndexRef.current = null
          paintVisual(m.x, draftIndexRef.current !== null ? draftIndexRef.current : cur.officialIdx, draggingRef.current)
        }
      }, [paintVisual])

      const stopDragPaint = React.useCallback(() => {
        if (dragPaintRafRef.current !== null) {
          cancelAnimationFrame(dragPaintRafRef.current)
          dragPaintRafRef.current = null
        }
      }, [])

      const scheduleDragPaint = React.useCallback(() => {
        if (dragPaintRafRef.current !== null) return
        dragPaintRafRef.current = requestAnimationFrame((ts) => {
          dragPaintRafRef.current = null
          if (!draggingRef.current) return
          const cur = latestRef.current
          const showIdx = draftIndexRef.current !== null ? draftIndexRef.current : cur.officialIdx
          paintVisual(motionRef.current.x, showIdx, true, typeof ts === 'number' && ts > 0 ? ts : performance.now())
        })
      }, [paintVisual])

      const startMotionLoop = React.useCallback(() => {
        if (rafRef.current === null) rafRef.current = requestAnimationFrame(stepMotion)
      }, [stepMotion])

      // Sync external model/effort/theme changes when idle
      React.useEffect(() => {
        if (draggingRef.current) return
        const m = motionRef.current
        m.target = officialPct
        if (effectiveMotion === 'quick' || esMotionSettled(m, esMotionParamsForMode(effectiveMotion))) {
          m.x = officialPct
          m.v = 0
          m.a = 0
          stopMotionLoop()
          paintVisual(m.x, officialIdx, false)
        } else {
          paintVisual(m.x, officialIdx, false)
          startMotionLoop()
        }
      }, [officialPct, officialIdx, sliderTheme, glowRgb, isDark, ticksPref, isAuto, effectiveMotion, lightRender, sliderDisabled, count, paintVisual, startMotionLoop, stopMotionLoop])

      // Track resize invalidation & full cleanup on unmount (0 rAF when popover closes)
      React.useEffect(() => {
        const track = trackRef.current
        let ro = null
        if (track && typeof ResizeObserver === 'function') {
          ro = new ResizeObserver(() => { cachedRectRef.current = null })
          ro.observe(track)
        }
        return () => {
          if (ro) ro.disconnect()
          if (dragCleanupRef.current) {
            dragCleanupRef.current()
            dragCleanupRef.current = null
          }
          stopDragPaint()
          stopMotionLoop()
          stopClaudeLoop()
          if (latestRef.current.onPreviewEffort) latestRef.current.onPreviewEffort(null)
        }
      }, [stopDragPaint, stopMotionLoop, stopClaudeLoop])

      function pctFromClientX(clientX) {
        const track = trackRef.current
        if (!track) return null
        const rect = cachedRectRef.current || (cachedRectRef.current = track.getBoundingClientRect())
        const usable = Math.max(1, rect.width - ES_KNOB_RADIUS * 2)
        return esClamp01((clientX - rect.left - ES_KNOB_RADIUS) / usable)
      }

      function detachWindowDrag() {
        if (dragCleanupRef.current) {
          dragCleanupRef.current()
          dragCleanupRef.current = null
        }
      }

      function onPointerDown(ev) {
        const cur = latestRef.current
        if (cur.sliderDisabled || cur.count <= 1 || (ev.button !== undefined && ev.button !== 0)) return
        ev.stopPropagation()
        ev.preventDefault()
        detachWindowDrag()
        cachedRectRef.current = trackRef.current ? trackRef.current.getBoundingClientRect() : null
        draggingRef.current = true
        hasDraggedRef.current = false
        downXRef.current = ev.clientX
        activePointerIdRef.current = ev.pointerId
        detentIndexRef.current = cur.officialIdx
        lastPtrPctRef.current = null
        lastPtrMsRef.current = 0
        ptrSpeedRef.current = 0
        const onWinMove = (e) => onPointerMove(e)
        const onWinUp = (e) => finishDrag(e, false)
        const onWinCancel = (e) => finishDrag(e, true)
        window.addEventListener('pointermove', onWinMove, true)
        window.addEventListener('pointerup', onWinUp, true)
        window.addEventListener('pointercancel', onWinCancel, true)
        dragCleanupRef.current = () => {
          window.removeEventListener('pointermove', onWinMove, true)
          window.removeEventListener('pointerup', onWinUp, true)
          window.removeEventListener('pointercancel', onWinCancel, true)
        }

        const ptrPct = pctFromClientX(ev.clientX)
        if (ptrPct === null) return
        const idx = esIndexFromPct(ptrPct, cur.count)
        draftIndexRef.current = idx
        const slotPct = esPctFromIndex(idx, cur.count)
        motionRef.current.target = slotPct
        if (cur.effectiveMotion === 'quick') {
          motionRef.current.x = slotPct
          motionRef.current.v = 0
          stopMotionLoop()
          paintVisual(slotPct, idx, true)
        } else {
          paintVisual(motionRef.current.x, idx, true)
          startMotionLoop()
        }
      }

      function onPointerMove(ev) {
        if (!draggingRef.current) return
        if (activePointerIdRef.current !== null && ev.pointerId !== undefined && ev.pointerId !== activePointerIdRef.current) return
        const cur = latestRef.current
        if (typeof ev.stopPropagation === 'function') ev.stopPropagation()
        if (!hasDraggedRef.current && downXRef.current !== null && Math.abs(ev.clientX - downXRef.current) < ES_DRAG_THRESHOLD_PX) {
          return
        }
        hasDraggedRef.current = true
        const ptrPct = pctFromClientX(ev.clientX)
        if (ptrPct === null) return
        const now = performance.now()
        if (lastPtrPctRef.current !== null && lastPtrMsRef.current > 0) {
          const dt = (now - lastPtrMsRef.current) / 1000
          if (dt > 1e-4 && dt < 0.25) {
            const inst = (ptrPct - lastPtrPctRef.current) / dt
            ptrSpeedRef.current = ptrSpeedRef.current * (1 - ES_POINTER_SPEED_EMA) + inst * ES_POINTER_SPEED_EMA
          }
        }
        lastPtrPctRef.current = ptrPct
        lastPtrMsRef.current = now

        let idx
        if (cur.effectiveMotion === 'fast') {
          idx = esDetentTargetIndex(detentIndexRef.current, ptrPct, cur.count)
          detentIndexRef.current = idx
        } else {
          idx = esIndexFromPct(ptrPct, cur.count)
        }
        draftIndexRef.current = idx
        motionRef.current.x = ptrPct
        motionRef.current.target = ptrPct
        motionRef.current.v = 0
        stopMotionLoop()
        // Coalesce high-polling (500Hz/1000Hz) mouse pointermove bursts to 1 paint per display frame
        scheduleDragPaint()
      }

      function finishDrag(ev, cancelled) {
        if (!draggingRef.current) return
        if (activePointerIdRef.current !== null && ev && ev.pointerId !== undefined && ev.pointerId !== activePointerIdRef.current) return
        const cur = latestRef.current
        const wasDragged = hasDraggedRef.current
        draggingRef.current = false
        hasDraggedRef.current = false
        downXRef.current = null
        activePointerIdRef.current = null
        cachedRectRef.current = null
        stopDragPaint()
        detachWindowDrag()

        if (cancelled) {
          draftIndexRef.current = null
          motionRef.current.target = cur.officialPct
          motionRef.current.x = cur.officialPct
          motionRef.current.v = 0
          stopMotionLoop()
          paintVisual(cur.officialPct, cur.officialIdx, false)
          return
        }

        let finalIdx = draftIndexRef.current !== null ? draftIndexRef.current : cur.officialIdx
        if (wasDragged) {
          const ptrPct = ev && typeof ev.clientX === 'number' ? pctFromClientX(ev.clientX) : motionRef.current.x
          const p = ptrPct !== null ? ptrPct : motionRef.current.x
          if (cur.effectiveMotion === 'fast') {
            finalIdx = esDetentTargetIndex(detentIndexRef.current, p, cur.count)
          } else if (cur.effectiveMotion === 'quick') {
            finalIdx = esIndexFromPct(p, cur.count)
          } else {
            const idleS = lastPtrMsRef.current > 0 ? Math.max(0, (performance.now() - lastPtrMsRef.current) / 1000) : 1
            finalIdx = esReleaseIndexFor(p, ptrSpeedRef.current, idleS, cur.count)
          }
        }
        finalIdx = Math.max(0, Math.min(cur.count - 1, finalIdx))
        const targetPct = esPctFromIndex(finalIdx, cur.count)
        draftIndexRef.current = finalIdx
        motionRef.current.target = targetPct

        if (cur.effectiveMotion === 'quick') {
          motionRef.current.x = targetPct
          motionRef.current.v = 0
          stopMotionLoop()
          paintVisual(targetPct, finalIdx, false)
        } else {
          paintVisual(motionRef.current.x, finalIdx, false)
          startMotionLoop()
        }

        const targetItem = cur.manual[finalIdx]
        if (targetItem && (cur.isAuto || finalIdx !== cur.officialIdx)) {
          if (finalIdx === cur.count - 1 && !esIsOffLevel(targetItem)) triggerMaxFeedback()
          // Release commits once; dragging while in Auto automatically exits Auto into the chosen manual level.
          cur.onCommitEffort(targetItem.effort, { reason: 'drag' })
        }
      }

      function onKeyDown(ev) {
        const cur = latestRef.current
        if (cur.sliderDisabled || cur.count <= 1) return
        const base = draftIndexRef.current !== null ? draftIndexRef.current : cur.officialIdx
        let next = null
        if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') next = Math.max(0, base - 1)
        else if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') next = Math.min(cur.count - 1, base + 1)
        else if (ev.key === 'Home') next = 0
        else if (ev.key === 'End') next = cur.count - 1
        else return
        ev.preventDefault()
        ev.stopPropagation()
        if (next === base && !cur.isAuto) return
        draftIndexRef.current = next
        const targetPct = esPctFromIndex(next, cur.count)
        motionRef.current.target = targetPct
        if (cur.effectiveMotion === 'quick') {
          motionRef.current.x = targetPct
          paintVisual(targetPct, next, false)
        } else {
          paintVisual(motionRef.current.x, next, false)
          startMotionLoop()
        }
        if (next === cur.count - 1 && !esIsOffLevel(cur.manual[next])) triggerMaxFeedback()
        cur.onCommitEffort(cur.manual[next].effort, { reason: 'key' })
      }

      const activeItem = isAuto ? choices.autoOption : manual[officialIdx]
      const initialLabel = activeItem ? activeItem.name : ''

      return h(
        'div',
        { className: 'is-es-section', 'data-is-es-section': '' },
        h(
          'div',
          { ref: rowRef, className: 'is-es-row', style: { '--is-es-glow-rgb': glowRgbVar } },
          h(
            'div',
            { className: 'is-es-head' },
            h('span', { className: 'is-es-title' }, t('effortTitle', lang)),
            h(
              'span',
              { className: 'is-es-headRight' },
              choices.autoOption
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'is-es-auto',
                      'aria-pressed': isAuto ? 'true' : 'false',
                      disabled: locked,
                      onClick: (ev) => {
                        ev.stopPropagation()
                        onToggleAuto()
                      },
                    },
                    choices.autoOption.name,
                  )
                : null,
              h('span', { ref: valueRef, className: 'is-es-value' }, initialLabel),
            ),
          ),
          count > 0
            ? h(
                'div',
                {
                  ref: trackRef,
                  className: 'is-es-track',
                  role: 'slider',
                  tabIndex: sliderDisabled ? -1 : 0,
                  'data-theme': sliderTheme,
                  'data-locked': sliderDisabled ? '1' : '0',
                  'data-auto': isAuto ? '1' : '0',
                  'data-energy': '0',
                  'aria-label': t('effortTitle', lang),
                  'aria-valuemin': 0,
                  'aria-valuemax': Math.max(0, count - 1),
                  'aria-valuenow': officialIdx,
                  'aria-valuetext': initialLabel,
                  'aria-disabled': sliderDisabled ? 'true' : 'false',
                  onPointerDown,
                  onKeyDown,
                  onClick: (ev) => ev.stopPropagation(),
                },
                h('div', { ref: trackGlowRef, className: 'is-es-track-glow' }),
                h(
                  'div',
                  { ref: visualsRef, className: 'is-es-visuals' },
                  h('div', { ref: fillRef, className: 'is-es-fill' }),
                  h('div', { ref: energyRef, className: 'is-es-energy' }, h('div', { className: 'is-es-energy__sweep' })),
                  h(
                    'div',
                    {
                      ref: starsRef,
                      className: 'is-es-stars',
                      onAnimationIteration: (ev) => mpOnStarIteration(ev, starMetaRef.current),
                    },
                    h(
                      'div',
                      { ref: starsStageRef, className: 'is-es-stars__stage' },
                      ES_PARTICLES.map((p, idx) => {
                        const dur = esStarDurationFor(idx)
                        const delay = esStarDelayFor(idx, dur)
                        const bInit = p.brightness.toFixed(3)
                        return h(
                          'span',
                          {
                            key: p.id,
                            className: 'is-es-star',
                            style: {
                              animationDuration: dur.toFixed(3) + 's',
                              animationDelay: delay.toFixed(3) + 's',
                            },
                            ref: (el) => {
                              const prev = starMetaRef.current[idx]
                              const dot = el ? el.firstChild : null
                              if (el && (!prev || prev.el !== el)) {
                                el.style.top = p.y + '%'
                              }
                              const bStr = prev && prev.bStr ? prev.bStr : bInit
                              const visNow = prev ? prev.visible : false
                              if (dot && (!prev || prev.dot !== dot)) {
                                dot.style.opacity = visNow ? bStr : '0'
                              }
                              starMetaRef.current[idx] = {
                                id: idx,
                                el,
                                dot,
                                band: prev ? prev.band : p.band,
                                lap: prev ? prev.lap : 0,
                                visible: visNow,
                                bStr,
                                rate: prev ? prev.rate : null,
                                animations: prev && prev.el === el ? prev.animations : null,
                              }
                            },
                          },
                          h('span', { className: 'is-es-star__dot', style: { '--is-es-b': bInit } }),
                        )
                      }),
                    ),
                  ),
                  h('canvas', { ref: canvasRef, className: 'is-es-claude-canvas', width: 240, height: ES_TRACK_HEIGHT }),
                ),
                ticksPref !== 'hidden' && count > 1
                  ? h(
                      'div',
                      { className: 'is-es-ticks' },
                      manual.map((lvl, idx) =>
                        h('span', {
                          key: lvl.key,
                          className: 'is-es-tick',
                          style: { left: esKnobOffsetOf(esPctFromIndex(idx, count), ES_KNOB_RADIUS) },
                          ref: (el) => { tickRefs.current[idx] = el },
                        }),
                      ),
                    )
                  : null,
                h(
                  'div',
                  { className: 'is-es-knob-rail' },
                  h(
                    'div',
                    { ref: knobCarrierRef, className: 'is-es-knob-carrier' },
                    h('div', { className: 'is-es-knob' }, h('div', { className: 'is-es-knob__notch' })),
                  ),
                ),
              )
            : null,
          errorText ? h('div', { className: 'is-mp-err', role: 'status' }, errorText) : null,
        ),
      )
    }

    const EffortSliderSection = typeof React.memo === 'function' ? React.memo(EffortSliderSectionRaw) : EffortSliderSectionRaw
    const slotSupport = mpCreateSlotEntrySupport(React)
    const useIsoLayoutEffect = typeof React.useLayoutEffect === 'function' ? React.useLayoutEffect : React.useEffect

    function AgentTeamSectionInner({ standardProps, seatCtx, sessionId, locked, lang, onDismiss, onError }) {
      const [pending, setPending] = React.useState(false)
      const [tipOpen, setTipOpen] = React.useState(false)
      const addressedChild = typeof standardProps.useSession === 'function'
        ? Boolean(standardProps.useSession((snap) => Boolean(snap && snap.subagent !== null)))
        : false
      const listedChild = typeof standardProps.useSessions === 'function'
        ? Boolean(standardProps.useSessions((state) => Boolean(state && state.byId && state.byId[sessionId] && state.byId[sessionId].origin === 'subagent')))
        : false
      const teamMode = standardProps.useProjection('agentTeam')
      const modelSelection = standardProps.useProjection('modelSelection')

      if (addressedChild || listedChild || teamMode === undefined) return null

      const paneEntry = getModelPaneEntry(seatCtx, MP_AGENT_TEAM_ID)
      const injected = paneEntry ? slotSupport.resolveEntryInject(paneEntry, sessionId) : null
      const agentTeamsSvc = mpGetAgentTeamsService(seatCtx)
      const selectTeamMode = injected && typeof injected.selectTeamMode === 'function'
        ? injected.selectTeamMode
        : agentTeamsSvc
          ? async (nextEnabled) => {
              const res = await agentTeamsSvc.setEnabled(sessionId, nextEnabled)
              return res && res.ok ? null : ((res && res.error && res.error.message) || 'unknown error')
            }
          : null
      if (!selectTeamMode) return null

      const teamT = slotSupport.resolveEntryLocale(seatCtx, MP_AGENT_TEAM_ID, lang)
      const readTeamText = (key, fallback, params) => {
        if (typeof teamT === 'function') {
          try {
            const val = teamT(key, params)
            if (typeof val === 'string' && val && val !== key) return val
          } catch (error) { /* fallback */ }
        }
        return params && params.message !== undefined ? fallback.replace('{message}', String(params.message)) : fallback
      }
      const labelText = readTeamText('mode.label', t('agentTeamLabel', lang))
      const descText = readTeamText('mode.description', t('agentTeamDesc', lang))
      const enabled = teamMode.enabled === true
      const disabled = Boolean(locked || pending || modelSelection === undefined)
      const started = modelSelection !== undefined && modelSelection.lastUsed !== null

      const handleToggle = () => {
        if (disabled) return
        const nextEnabled = !enabled
        if (!nextEnabled && started && injected && typeof injected.requestDisableConfirmation === 'function') {
          onDismiss()
          injected.requestDisableConfirmation()
          return
        }
        setPending(true)
        Promise.resolve(selectTeamMode(nextEnabled))
          .then((failure) => {
            if (failure !== null && failure !== undefined) {
              onError(readTeamText('mode.failed', t('agentTeamFailed', lang), { message: failure }))
            }
          })
          .catch((error) => {
            const msg = error instanceof Error ? error.message : String(error)
            onError(readTeamText('mode.failed', t('agentTeamFailed', lang), { message: msg }))
          })
          .finally(() => setPending(false))
      }

      const tipId = 'is-mp-team-tip-' + sessionId
      return h(
        'div',
        { className: 'is-mp-team', 'data-tip-open': tipOpen ? '1' : undefined },
        h('div', { id: tipId, className: 'is-mp-team__tip', role: 'tooltip' }, descText),
        h(
          'div',
          {
            className: 'is-mp-team__row',
            'data-disabled': disabled ? '1' : undefined,
            onClick: handleToggle,
          },
          h(
            'span',
            { className: 'is-mp-team__lead' },
            h('span', { className: 'is-mp-team__label' }, labelText),
            h(
              'button',
              {
                type: 'button',
                className: 'is-mp-team__info',
                'aria-label': t('agentTeamInfoAria', lang),
                'aria-describedby': tipId,
                onMouseEnter: () => setTipOpen(true),
                onMouseLeave: () => setTipOpen(false),
                onFocus: () => setTipOpen(true),
                onBlur: () => setTipOpen(false),
                onClick: (ev) => {
                  ev.stopPropagation()
                  setTipOpen((v) => !v)
                },
              },
              mpSpriteEl(React, 'info', 13),
            ),
          ),
          h(
            'button',
            {
              type: 'button',
              role: 'switch',
              className: 'is-mp-switch',
              'aria-label': labelText,
              'aria-checked': enabled ? 'true' : 'false',
              disabled,
              onClick: (ev) => {
                ev.stopPropagation()
                handleToggle()
              },
            },
            h('span', { className: 'is-mp-switch__knob', 'aria-hidden': true }),
          ),
        ),
      )
    }

    function AgentTeamSectionRaw(sectionProps) {
      const sp = sectionProps.standardProps
      if (!sectionProps.sessionId || !sp || typeof sp.useProjection !== 'function') return null
      return h(
        slotSupport.SlotEntryBoundary,
        { entryId: MP_AGENT_TEAM_ID },
        h(AgentTeamSectionInner, sectionProps),
      )
    }
    const AgentTeamSection = typeof React.memo === 'function' ? React.memo(AgentTeamSectionRaw) : AgentTeamSectionRaw

    function IlluminatingModelSeat(props) {
      const seatCtx = (props && props.__scope) || serviceCtx()
      const sessionId = props && props.sessionId ? String(props.sessionId) : null
      const standardProps = React.useMemo(() => {
        const out = {}
        if (props && typeof props === 'object') {
          for (const k of Object.keys(props)) {
            if (k !== '__scope') out[k] = props[k]
          }
        }
        return out
      }, [props])
      const anchorRef = React.useRef(null)
      const [portalHost, setPortalHost] = React.useState(null)
      const modelSlotRef = React.useRef(null)
      const [open, setOpen] = React.useState(false)
      const [menuView, setMenuView] = React.useState({ kind: 'root' })
      const [slotRev, setSlotRev] = React.useState(0)
      const [hasVisibleExt, setHasVisibleExt] = React.useState(false)
      const [extError, setExtError] = React.useState(null)
      const [query, setQuery] = React.useState('')
      const [highlightedIdx, setHighlightedIdx] = React.useState(null)
      const [shellTick, setShellTick] = React.useState(0)
      const [optimistic, setOptimistic] = React.useState(null)
      const [selectError, setSelectError] = React.useState(null)
      const selectReqRef = React.useRef(0)

      const triggerRef = React.useRef(null)
      const effortSpanRef = React.useRef(null)
      const menuRef = React.useRef(null)
      const extHostRef = React.useRef(null)
      const searchRef = React.useRef(null)
      const optionRefs = React.useRef([])
      const kbdNavRef = React.useRef(false)
      const previewCacheRef = React.useRef({ text: null, color: '' })
      const triggerMetaRef = React.useRef({ effortText: '' })
      const prevManualEffortRef = React.useRef(null)
      const lastManualByModelRef = React.useRef(new Map())
      const queryRef = React.useRef('')
      queryRef.current = query
      const menuViewRef = React.useRef(menuView)
      menuViewRef.current = menuView
      const anchorCssId = React.useMemo(() => '--is-mp-' + Math.random().toString(36).slice(2, 9), [])
      const menuDomId = React.useMemo(() => 'is-mp-menu-' + anchorCssId.slice(8), [anchorCssId])

      const prefSnap = mpUseSyncStore(React, store.subscribe, store.getSnapshot)

      // Watch mode/yield/lang/dark-theme/external-slider/slot changes via shared dom-bus,
      // only triggering a React re-render when the derived shell signature actually changes.
      const shellSigRef = React.useRef('')
      React.useEffect(() => {
        if (!bus || typeof bus.subscribe !== 'function') return undefined
        const readSig = () => {
          const anchor = anchorRef.current
          const card = anchor && typeof anchor.closest === 'function' ? anchor.closest('[data-composer-card]') : null
          const slot = card ? card.querySelector('[data-slot="conversation.input.model"]') : null
          const hasNative = mpFindNativeTrigger(slot) !== null
          return [
            document.body ? document.body.getAttribute('data-is-mode') || '' : '',
            document.body && document.body.hasAttribute('data-ds-dark-theme') ? '1' : '0',
            document.documentElement ? document.documentElement.lang || '' : '',
            document.documentElement && document.documentElement.hasAttribute('data-is-yielded') ? '1' : '0',
            document.documentElement && document.documentElement.hasAttribute(DISABLED_ATTR) ? '1' : '0',
            document.documentElement && document.documentElement.hasAttribute('data-dsh-skin') ? '1' : '0',
            detectExternalEffortSlider(seatCtx) ? '1' : '0',
            hasNative ? '1' : '0',
          ].join('|')
        }
        shellSigRef.current = readSig()
        return bus.subscribe(['mode', 'yield', 'composer', 'lang'], () => {
          const nextSig = readSig()
          if (nextSig !== shellSigRef.current) {
            shellSigRef.current = nextSig
            setShellTick((n) => n + 1)
          }
        }, 72)
      }, [seatCtx])

      const dir = React.useMemo(() => resolveModelDirectory(seatCtx, sessionId), [seatCtx, sessionId, shellTick])

      React.useEffect(() => {
        if (dir && typeof dir.load === 'function' && dir.store.getSnapshot().status === 'idle') {
          Promise.resolve(dir.load()).catch(() => { /* surfaced via store.error */ })
        }
      }, [dir])

      const dirSub = React.useCallback((fn) => (dir ? dir.store.subscribe(fn) : () => {}), [dir])
      const dirSnap = React.useCallback(() => (dir ? dir.store.getSnapshot() : MODEL_DIR_EMPTY_SNAPSHOT), [dir])
      const dirState = mpUseSyncStore(React, dirSub, dirSnap)

      React.useEffect(() => {
        if (optimistic && sameModelSelection(dirState, optimistic)) setOptimistic(null)
      }, [dirState, optimistic])

      React.useEffect(() => () => { selectReqRef.current++ }, [dir])

      // Resolve whether this session supports model selection (ordinary or continuable subagent)
      const sessionSelectable = React.useMemo(() => {
        try {
          const sessions = mpSafeService(seatCtx, 'sessions')
          if (sessions && typeof sessions.subagentAddress === 'function' && sessionId) {
            const addr = sessions.subagentAddress(sessionId)
            return addr === undefined || addr.mode === 'continuable'
          }
        } catch (error) { /* assume selectable */ }
        return true
      }, [seatCtx, sessionId, shellTick])

      const { active } = evaluateActiveState(prefSnap)
      const shouldMount = active && sessionSelectable && Boolean(dir) && Boolean(ReactDOM && typeof ReactDOM.createPortal === 'function')

      React.useEffect(() => {
        if (!disposed) syncStatus(prefSnap)
      }, [prefSnap, shellTick])

      // Attach or cleanly detach portal host inside [data-slot="conversation.input.model"]
      React.useEffect(() => {
        const detachSlot = () => {
          const slot = modelSlotRef.current
          if (slot) {
            slot.removeAttribute('data-is-model-enhanced')
            for (const child of [...slot.children]) {
              if (child.classList && child.classList.contains('is-mp-host')) {
                child.remove()
              } else if (child.hasAttribute && child.hasAttribute('data-is-mp-native')) {
                child.removeAttribute('data-is-mp-native')
                child.removeAttribute('aria-hidden')
                child.inert = false
              }
            }
          }
          modelSlotRef.current = null
          setPortalHost(null)
          setOpen(false)
          if (bus && typeof bus.schedule === 'function') bus.schedule(['composer-dock'])
        }

        if (!shouldMount) {
          detachSlot()
          return undefined
        }

        const anchor = anchorRef.current
        const card = anchor && typeof anchor.closest === 'function' ? anchor.closest('[data-composer-card]') : null
        const slot = card ? card.querySelector('[data-slot="conversation.input.model"]') : null
        if (!slot || !mpFindNativeTrigger(slot)) {
          detachSlot()
          return undefined
        }

        if (modelSlotRef.current !== slot) {
          detachSlot()
          modelSlotRef.current = slot
        }

        slot.setAttribute('data-is-model-enhanced', '1')
        for (const child of slot.children) {
          if (!child.classList || !child.classList.contains('is-mp-host')) {
            child.setAttribute('data-is-mp-native', '1')
            child.setAttribute('aria-hidden', 'true')
            child.inert = true
          }
        }
        let host = slot.querySelector(':scope > .is-mp-host')
        let attachedNow = false
        if (!host) {
          host = document.createElement('span')
          host.className = 'is-mp-host'
          host.setAttribute(PLUGIN_ATTR, PLUGIN_ID)
          slot.appendChild(host)
          attachedNow = true
        }
        setPortalHost(host)
        if (attachedNow && bus && typeof bus.schedule === 'function') bus.schedule(['composer-dock'])
        return undefined
      }, [shouldMount, shellTick])

      React.useEffect(() => () => {
        const slot = modelSlotRef.current
        if (slot) {
          slot.removeAttribute('data-is-model-enhanced')
          for (const child of [...slot.children]) {
            if (child.classList && child.classList.contains('is-mp-host')) child.remove()
            else if (child.hasAttribute && child.hasAttribute('data-is-mp-native')) {
              child.removeAttribute('data-is-mp-native')
              child.removeAttribute('aria-hidden')
              child.inert = false
            }
          }
        }
      }, [])

      // Effective selection (instant optimistic visual state over DSH ModelDirectory)
      const lang = mpResolveLang()
      const isDark = mpIsDarkTheme()
      const effectiveSelection = optimistic || dirState.current
      const effectiveDirState = React.useMemo(
        () => (effectiveSelection ? { ...dirState, current: effectiveSelection } : dirState),
        [dirState, effectiveSelection],
      )
      const hit = findCatalogModel(effectiveDirState)
      const currentModel = hit ? hit.model : null
      const currentProvider = hit ? hit.group : null
      const effectiveEffort = resolveEffectiveEffortId(effectiveDirState)
      const defaultLabel = t('effortDefault', lang)

      const choices = React.useMemo(
        () => esBuildEffortChoices(currentModel, currentProvider ? currentProvider.id : '', effectiveEffort, prefSnap.effortShowOff, defaultLabel),
        [currentModel, currentProvider, effectiveEffort, prefSnap.effortShowOff, defaultLabel],
      )
      const isAuto = Boolean(choices.autoOption && effectiveEffort === choices.autoOption.id)
      const sliderTheme = esResolveSliderTheme(prefSnap.effortTheme, currentModel ? (currentModel.id + ' ' + currentModel.name) : '')

      // Track last manual effort on the session for `carry` mode & per-model memory hydration
      React.useEffect(() => {
        if (!currentProvider || !currentModel || !choices.hasReasoning) return
        if (isAuto) {
          prevManualEffortRef.current = null
          return
        }
        const idx = esIndexOfEffort(choices.manual, effectiveEffort)
        if (idx >= 0) {
          const item = choices.manual[idx]
          const key = esModelKey(currentProvider.id, currentModel.id)
          prevManualEffortRef.current = {
            key,
            id: item.id,
            name: item.name,
            index: idx,
            count: choices.manual.length,
          }
          lastManualByModelRef.current.set(key, item.effort)
        }
      }, [currentProvider, currentModel, choices, isAuto, effectiveEffort])

      const filteredGroups = React.useMemo(() => esFilterModelGroups(dirState.groups, query), [dirState.groups, query])
      const totalCatalogCount = React.useMemo(
        () => (Array.isArray(dirState.groups) ? dirState.groups.reduce((s, g) => s + (Array.isArray(g.models) ? g.models.length : 0), 0) : 0),
        [dirState.groups],
      )
      const showSearch = totalCatalogCount > 4
      React.useEffect(() => {
        if (!showSearch) {
          setQuery('')
          setHighlightedIdx(null)
        }
      }, [showSearch])
      const visibleModels = React.useMemo(
        () => filteredGroups.flatMap((g) => g.models.map((m) => ({ provider: g.id, model: m }))),
        [filteredGroups],
      )
      const currentVisibleIdx = visibleModels.findIndex(
        (v) => effectiveSelection && v.provider === effectiveSelection.provider && v.model.id === effectiveSelection.model,
      )
      const activeListIdx = visibleModels.length === 0
        ? -1
        : Math.max(0, Math.min(highlightedIdx !== null ? highlightedIdx : Math.max(0, currentVisibleIdx), visibleModels.length - 1))

      // Trigger text, color, and optional energy ring
      const stops = React.useMemo(() => esEnergyStopsFor(choices.manual), [choices.manual])
      const manualIdx = isAuto ? -1 : esIndexOfEffort(choices.manual, effectiveEffort)
      const activeEffortItem = isAuto ? choices.autoOption : (manualIdx >= 0 ? choices.manual[manualIdx] : null)
      const effortText = currentModel === null
        ? ''
        : !choices.hasReasoning
          ? (dirState.retainedEffort || '')
          : activeEffortItem
            ? activeEffortItem.name
            : (effectiveEffort || defaultLabel)
      const isMaxTier = !isAuto && choices.manual.length > 1 && manualIdx === choices.manual.length - 1 && !esIsOffLevel(activeEffortItem)
      const triggerEffortColor = (isAuto || !choices.hasReasoning || choices.manual.length <= 1)
        ? ''
        : esValueColorFor(activeEffortItem, manualIdx, choices.manual.length, isMaxTier, stops.hasNeutralFirst, sliderTheme, prefSnap.glow, isDark)
      triggerMetaRef.current = { effortText }

      // Imperative 0-rerender preview writer for trigger label during drag
      const applyPreview = React.useCallback((preview) => {
        const cache = previewCacheRef.current
        const meta = triggerMetaRef.current
        const span = effortSpanRef.current
        const nextText = preview && preview.text && preview.text !== meta.effortText ? preview.text : null
        const nextColor = nextText && preview.color ? preview.color : ''
        if (span) {
          if (cache.text !== nextText) {
            cache.text = nextText
            if (nextText !== null) span.setAttribute('data-is-effort-preview', nextText)
            else span.removeAttribute('data-is-effort-preview')
          }
          if (cache.color !== nextColor) {
            cache.color = nextColor
            if (nextColor) span.style.setProperty('--is-es-preview-color', nextColor)
            else span.style.removeProperty('--is-es-preview-color')
          }
        }
      }, [])

      // Close on outside click or document Escape & lock menu width once on open
      React.useEffect(() => {
        if (!open) {
          applyPreview(null)
          setMenuView({ kind: 'root' })
          setExtError(null)
          setHasVisibleExt(false)
          return undefined
        }
        const onOutside = (ev) => {
          if (triggerRef.current && triggerRef.current.contains(ev.target)) return
          if (menuRef.current && menuRef.current.contains(ev.target)) return
          setOpen(false)
        }
        const onDocKeyDown = (ev) => {
          if (ev.key !== 'Escape' || ev.isComposing) return
          ev.preventDefault()
          ev.stopPropagation()
          const view = menuViewRef.current
          if (view.kind === 'pane') {
            setExtError(null)
            setMenuView({ kind: 'ext' })
            queueMicrotask(() => { menuRef.current && menuRef.current.focus() })
          } else if (view.kind === 'ext') {
            setExtError(null)
            setMenuView({ kind: 'root' })
            queueMicrotask(() => {
              if (showSearch && searchRef.current) searchRef.current.focus()
              else if (menuRef.current) menuRef.current.focus()
            })
          } else if (queryRef.current !== '') {
            setQuery('')
            setHighlightedIdx(null)
            searchRef.current && searchRef.current.focus()
          } else {
            setOpen(false)
            triggerRef.current && triggerRef.current.focus()
          }
        }
        document.addEventListener('pointerdown', onOutside, true)
        document.addEventListener('keydown', onDocKeyDown, true)

        let lockRaf = requestAnimationFrame(() => {
          lockRaf = 0
          if (menuRef.current) {
            const w = Math.ceil(menuRef.current.offsetWidth)
            if (w > 0) menuRef.current.style.minWidth = w + 'px'
          }
        })
        queueMicrotask(() => {
          if (showSearch && searchRef.current) searchRef.current.focus()
          else if (menuRef.current) menuRef.current.focus()
          if (currentVisibleIdx >= 0 && optionRefs.current[currentVisibleIdx]) {
            optionRefs.current[currentVisibleIdx].scrollIntoView({ block: 'nearest' })
          }
        })
        return () => {
          document.removeEventListener('pointerdown', onOutside, true)
          document.removeEventListener('keydown', onDocKeyDown, true)
          if (lockRaf) cancelAnimationFrame(lockRaf)
        }
      }, [open, showSearch, applyPreview])

      React.useEffect(() => {
        if (open && kbdNavRef.current && activeListIdx >= 0 && optionRefs.current[activeListIdx]) {
          kbdNavRef.current = false
          optionRefs.current[activeListIdx].scrollIntoView({ block: 'nearest' })
        }
      }, [open, activeListIdx])

      // Direct minimal visual layer over DSH ModelDirectory.select() (zero lock flash, zero spinners, zero timers)
      const hostLocked = Boolean(props && props.locked)
      const effortReserveText = React.useMemo(() => {
        if (!open || !choices.hasReasoning || choices.all.length <= 1) return undefined
        return choices.all.map((l) => l.name).join('\n')
      }, [open, choices])

      const submitSelection = (selection) => {
        if (hostLocked || !dir || typeof dir.select !== 'function') return
        const payload = {
          provider: selection.provider,
          model: selection.model,
          ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
        }
        if (sameModelSelection(dir.store.getSnapshot(), payload)) {
          setOptimistic(null)
          setSelectError(null)
          return
        }
        const reqId = ++selectReqRef.current
        setOptimistic(payload)
        setSelectError(null)
        Promise.resolve(dir.select(payload)).then(
          (res) => {
            if (selectReqRef.current !== reqId) return
            if (res && res.ok === false) {
              setOptimistic(null)
              setSelectError(formatModelSelectError(res.error, mpResolveLang()))
              return
            }
            const snap = dir.store.getSnapshot()
            const matched = findCatalogModel(snap, payload.provider, payload.model)
            if (matched?.model?.reasoning?.efforts?.length > 0) {
              perModelMemory.set(payload.provider, payload.model, payload.reasoningEffort)
              if (payload.reasoningEffort === undefined || !esIsAutoLevel(payload.reasoningEffort)) {
                lastManualByModelRef.current.set(esModelKey(payload.provider, payload.model), payload.reasoningEffort)
              }
            }
            if (sameModelSelection(snap, payload)) setOptimistic(null)
          },
          (err) => {
            if (selectReqRef.current !== reqId) return
            setOptimistic(null)
            setSelectError(formatModelSelectError(err, mpResolveLang()))
          },
        )
      }

      const handleSelectModel = (providerId, model) => {
        if (hostLocked) return
        if (effectiveSelection && effectiveSelection.provider === providerId && effectiveSelection.model === model.id) {
          return
        }
        if (effectiveSelection && choices.hasReasoning) {
          perModelMemory.set(effectiveSelection.provider, effectiveSelection.model, effectiveEffort)
        }
        const targetEffort = esResolveTargetEffort({
          memoryMode: prefSnap.effortMemory,
          providerId,
          model,
          previousEffort: prevManualEffortRef.current,
          perModelMap: perModelMemory,
          showOff: prefSnap.effortShowOff,
          defaultLabel,
        })
        submitSelection({
          provider: providerId,
          model: model.id,
          ...(targetEffort === undefined ? {} : { reasoningEffort: targetEffort }),
        })
      }

      const handleCommitEffort = (effortValue) => {
        if (hostLocked || !effectiveSelection) return
        submitSelection({
          provider: effectiveSelection.provider,
          model: effectiveSelection.model,
          ...(effortValue === undefined ? {} : { reasoningEffort: effortValue }),
        })
      }

      const handleToggleAuto = () => {
        if (!choices.autoOption || !effectiveSelection || hostLocked) return
        const modelKey = esModelKey(effectiveSelection.provider, effectiveSelection.model)
        if (isAuto) {
          const hasRemembered = lastManualByModelRef.current.has(modelKey)
          const remembered = hasRemembered ? lastManualByModelRef.current.get(modelKey) : undefined
          const saved = perModelMemory.get(modelKey)
          let target = choices.defaultEffort
          if (hasRemembered && !esIsAutoLevel(remembered) && esIndexOfEffort(choices.manual, remembered) >= 0) {
            target = remembered
          } else if (saved !== undefined && !esIsAutoLevel(saved) && esIndexOfEffort(choices.manual, saved) >= 0) {
            target = saved === '' ? undefined : saved
          } else if (esIsAutoLevel(target) || esIndexOfEffort(choices.manual, target) < 0) {
            const fallback = choices.manual[Math.max(0, Math.floor((choices.manual.length - 1) / 2))]
            target = fallback ? fallback.effort : undefined
          }
          handleCommitEffort(target)
        } else {
          const curIdx = esIndexOfEffort(choices.manual, effectiveEffort)
          if (curIdx >= 0) {
            lastManualByModelRef.current.set(modelKey, choices.manual[curIdx].effort)
          }
          handleCommitEffort(choices.autoOption.id)
        }
      }

      const sliderCallbacksRef = React.useRef({})
      sliderCallbacksRef.current = { handleCommitEffort, handleToggleAuto }
      const stableCommitEffort = React.useCallback((effortValue, opts) => {
        sliderCallbacksRef.current.handleCommitEffort(effortValue, opts)
      }, [])
      const stableToggleAuto = React.useCallback(() => {
        sliderCallbacksRef.current.handleToggleAuto()
      }, [])

      // Watch third-party model.options / model.pane slot registrations while open
      React.useEffect(() => {
        if (!open) return undefined
        const slots = mpSafeService(seatCtx, 'slots')
        if (!slots || typeof slots.subscribe !== 'function') return undefined
        const bump = () => setSlotRev((v) => v + 1)
        const offOpts = slots.subscribe(MP_OPTIONS_SLOT, bump)
        const offPane = slots.subscribe(MP_PANE_SLOT, bump)
        return () => {
          if (typeof offOpts === 'function') offOpts()
          if (typeof offPane === 'function') offPane()
        }
      }, [open, seatCtx])

      const thirdPartyEntries = React.useMemo(
        () => (open ? getThirdPartyModelOptionEntries(seatCtx) : []),
        [open, seatCtx, slotRev],
      )

      const thirdPartySig = thirdPartyEntries
        .map((e, i) => (e && e.options && e.options.id) || String(i))
        .join('|')

      // Probe mounted third-party slot DOM so conditional plugins (returning null for other providers)
      // never leave an empty "Extension options" entry on the root menu.
      useIsoLayoutEffect(() => {
        if (!open || thirdPartyEntries.length === 0) {
          setHasVisibleExt(false)
          return undefined
        }
        const host = extHostRef.current
        if (!host) {
          setHasVisibleExt(false)
          return undefined
        }
        const sync = () => {
          const visible = mpHostHasVisibleContent(host)
          setHasVisibleExt((prev) => (prev === visible ? prev : visible))
        }
        sync()
        if (typeof MutationObserver !== 'function') return undefined
        const obs = new MutationObserver(sync)
        obs.observe(host, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] })
        return () => obs.disconnect()
      }, [open, thirdPartySig, dirState.current, slotRev])

      React.useEffect(() => {
        if (open && menuView.kind === 'ext' && !hasVisibleExt && thirdPartyEntries.length === 0) {
          setMenuView({ kind: 'root' })
        }
      }, [open, menuView.kind, hasVisibleExt, thirdPartyEntries.length])

      const dismissMenu = React.useCallback(() => {
        setOpen(false)
        triggerRef.current && triggerRef.current.focus()
      }, [])

      const reportHostedFailure = React.useCallback((message) => {
        const text = String(message || '').trim()
        if (text) setExtError(text)
      }, [])

      const openHostedPane = React.useCallback((pane) => {
        if (!pane || typeof pane.key !== 'string' || !pane.key) return
        setExtError(null)
        setMenuView({
          kind: 'pane',
          pane: {
            key: pane.key,
            title: pane.title ? String(pane.title) : t('modelPickerExtOptions', lang),
          },
        })
        queueMicrotask(() => { menuRef.current && menuRef.current.focus() })
      }, [lang])

      const hostedControls = React.useMemo(() => ({
        locked: hostLocked,
        dismiss: dismissMenu,
        reportFailure: reportHostedFailure,
        openPane: openHostedPane,
      }), [hostLocked, dismissMenu, reportHostedFailure, openHostedPane])

      const handleMenuKeyDown = (ev) => {
        if (ev.nativeEvent && ev.nativeEvent.isComposing) return
        if (ev.key === 'Escape') {
          ev.preventDefault()
          ev.stopPropagation()
          if (menuView.kind === 'pane') {
            setExtError(null)
            setMenuView({ kind: 'ext' })
            queueMicrotask(() => { menuRef.current && menuRef.current.focus() })
          } else if (menuView.kind === 'ext') {
            setExtError(null)
            setMenuView({ kind: 'root' })
            queueMicrotask(() => {
              if (showSearch && searchRef.current) searchRef.current.focus()
              else if (menuRef.current) menuRef.current.focus()
            })
          } else if (query !== '') {
            setQuery('')
            setHighlightedIdx(null)
            searchRef.current && searchRef.current.focus()
          } else {
            dismissMenu()
          }
          return
        }
        if (menuView.kind !== 'root') return
        if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && visibleModels.length > 0 && (!ev.target || !ev.target.closest('.is-es-track'))) {
          ev.preventDefault()
          const dir = ev.key === 'ArrowDown' ? 1 : -1
          const nextIdx = (activeListIdx + dir + visibleModels.length) % visibleModels.length
          kbdNavRef.current = true
          setHighlightedIdx(nextIdx)
          if (ev.target !== searchRef.current && optionRefs.current[nextIdx]) {
            optionRefs.current[nextIdx].focus()
          }
          return
        }
        if (ev.key === 'Enter' && (ev.target === searchRef.current || ev.target === menuRef.current) && activeListIdx >= 0) {
          ev.preventDefault()
          const picked = visibleModels[activeListIdx]
          if (picked) handleSelectModel(picked.provider, picked.model)
        }
      }

      const activePaneEntry = open && menuView.kind === 'pane'
        ? getModelPaneEntry(seatCtx, menuView.pane.key)
        : null
      const waiting = currentModel === null && dirState.status === 'loading'
      const triggerModelName = waiting
        ? t('modelLoading', lang)
        : currentModel
          ? currentModel.name
          : t('modelSelectPlaceholder', lang)
      const triggerTitle = effortText ? triggerModelName + ' · ' + effortText : triggerModelName
      const triggerBadgeText = currentModel && currentModel.badge ? mpResolveBadgeText(seatCtx, currentModel.badge.text) : ''

      let flatOptIndex = 0
      const triggerUi = portalHost
        ? ReactDOM.createPortal(
            h(
              'button',
              {
                ref: triggerRef,
                type: 'button',
                className: 'is-mp-trigger',
                style: {
                  '--is-mp-anchor': anchorCssId,
                },
                'aria-label': triggerTitle,
                'aria-haspopup': 'menu',
                'aria-expanded': open ? 'true' : 'false',
                'aria-controls': open ? menuDomId : undefined,
                title: triggerTitle,
                disabled: hostLocked,
                onClick: () => {
                  if (open) {
                    setOpen(false)
                  } else {
                    setQuery('')
                    setHighlightedIdx(null)
                    setMenuView({ kind: 'root' })
                    setExtError(null)
                    setSelectError(null)
                    if (dir && typeof dir.load === 'function' && (dirState.status !== 'ready' || dirState.groups.length === 0)) {
                      Promise.resolve(dir.load()).catch(() => {})
                    }
                    setOpen(true)
                  }
                },
              },
              mpSpriteEl(React, 'data', 16, 'is-mp-trigger__ico'),
              h(
                'span',
                {
                  className: 'is-mp-trigger__label',
                  'data-provider-id': currentProvider ? currentProvider.id : undefined,
                  'data-model-id': currentModel ? currentModel.id : undefined,
                },
                triggerBadgeText
                  ? h('span', { className: 'is-mp-badge', 'data-tone': currentModel.badge.tone || undefined }, triggerBadgeText)
                  : null,
                h('span', { className: 'is-mp-trigger__name' }, triggerModelName),
              ),
              effortText
                ? h(
                    'span',
                    {
                      ref: effortSpanRef,
                      className: 'is-mp-trigger__effort',
                      'data-is-effort-reserve': effortReserveText,
                      style: triggerEffortColor ? { color: triggerEffortColor } : undefined,
                    },
                    effortText,
                  )
                : null,
              mpSpriteEl(React, 'chevronDown', 12, 'is-mp-trigger__chev'),
            ),
            portalHost,
          )
        : null

      const menuUi = open && portalHost && document.body
        ? ReactDOM.createPortal(
            h(
              'div',
              {
                ref: menuRef,
                id: menuDomId,
                className: 'is-mp-menu',
                role: menuView.kind === 'ext' ? 'menu' : 'dialog',
                tabIndex: -1,
                'aria-label': menuView.kind === 'pane'
                  ? menuView.pane.title
                  : menuView.kind === 'ext'
                    ? t('modelPickerExtOptions', lang)
                    : t('modelMenuAria', lang),
                [PLUGIN_ATTR]: PLUGIN_ID,
                'data-is-model-menu': '1',
                'data-menu-view': menuView.kind,
                style: { '--is-mp-anchor': anchorCssId },
                onKeyDown: handleMenuKeyDown,
              },
              menuView.kind === 'root' && showSearch
                ? h(
                    'div',
                    { className: 'is-mp-search' },
                    h('input', {
                      ref: searchRef,
                      type: 'text',
                      role: 'searchbox',
                      className: 'is-mp-search__input',
                      placeholder: t('modelSearchPlaceholder', lang),
                      'aria-label': t('modelSearchPlaceholder', lang),
                      value: query,
                      onChange: (ev) => {
                        kbdNavRef.current = true
                        setQuery(ev.target.value)
                        setHighlightedIdx(0)
                      },
                    }),
                    query !== ''
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'is-mp-search__clear',
                            'aria-label': t('modelSearchClear', lang),
                            onClick: () => {
                              setQuery('')
                              setHighlightedIdx(null)
                              searchRef.current && searchRef.current.focus()
                            },
                          },
                          mpSpriteEl(React, 'close', 13),
                        )
                      : null,
                  )
                : null,
              menuView.kind === 'root' && dirState.status === 'loading' && filteredGroups.length === 0
                ? h('div', { className: 'is-mp-status' }, t('modelLoading', lang))
                : null,
              menuView.kind === 'root' && dirState.error
                ? h(
                    'div',
                    { className: 'is-mp-err', role: 'status' },
                    h('span', null, dirState.error),
                    h('button', { type: 'button', className: 'is-mp-retry', onClick: () => dir && typeof dir.load === 'function' && Promise.resolve(dir.load()).catch(() => {}) }, t('modelRetry', lang)),
                  )
                : null,
              menuView.kind === 'root' && Array.isArray(dirState.failures)
                ? dirState.failures.map((f) =>
                    h(
                      'div',
                      { key: f.id, className: 'is-mp-warn' },
                      h('span', null, (f.id === 'deepseek-account' ? t('providerAccount', lang) : mpResolveBadgeText(seatCtx, f.name)) + ': ' + f.message),
                      h('button', { type: 'button', className: 'is-mp-retry', onClick: () => dir && typeof dir.load === 'function' && Promise.resolve(dir.load()).catch(() => {}) }, t('modelRetry', lang)),
                    ),
                  )
                : null,
              menuView.kind === 'root'
                ? h(
                    'div',
                    { className: 'is-mp-list scrollable', role: 'menu', 'aria-label': t('modelMenuAria', lang) },
                    filteredGroups.map((group) => {
                      const providerTitle = group.id === 'deepseek-account' ? t('providerAccount', lang) : mpResolveBadgeText(seatCtx, group.name)
                      return h(
                        'div',
                        { key: group.id, className: 'is-mp-group' },
                        h('div', { className: 'is-mp-group__head' }, providerTitle),
                        group.models.map((model) => {
                          const idx = flatOptIndex++
                          const selected = Boolean(effectiveSelection && effectiveSelection.provider === group.id && effectiveSelection.model === model.id)
                          const badgeText = model.badge ? mpResolveBadgeText(seatCtx, model.badge.text) : ''
                          return h(
                            'button',
                            {
                              key: model.id,
                              ref: (el) => { optionRefs.current[idx] = el },
                              type: 'button',
                              role: 'menuitemradio',
                              'aria-checked': selected ? 'true' : 'false',
                              'data-highlighted': highlightedIdx !== null && idx === activeListIdx ? '1' : undefined,
                              'data-provider-id': group.id,
                              'data-model-id': model.id,
                              className: 'is-mp-opt',
                              title: model.name,
                              disabled: hostLocked,
                              onClick: () => handleSelectModel(group.id, model),
                            },
                            h(
                              'span',
                              { className: 'is-mp-opt__copy' },
                              h('span', { className: 'is-mp-opt__name' }, model.name),
                              badgeText ? h('span', { className: 'is-mp-badge', 'data-tone': model.badge.tone || undefined }, badgeText) : null,
                            ),
                            h(
                              'span',
                              { className: 'is-mp-opt__check' },
                              selected ? mpSpriteEl(React, 'check', 14) : null,
                            ),
                          )
                        }),
                      )
                    }),
                    dirState.status === 'ready' && filteredGroups.length === 0
                      ? h('div', { className: 'is-mp-empty', role: 'status' }, totalCatalogCount === 0 ? t('modelEmptyCatalog', lang) : t('modelEmptySearch', lang))
                      : null,
                  )
                : null,
              menuView.kind === 'root'
                ? (choices.hasReasoning
                    ? h(EffortSliderSection, {
                        modelKey: currentProvider && currentModel ? esModelKey(currentProvider.id, currentModel.id) : '',
                        choices,
                        currentEffort: effectiveEffort,
                        isAuto,
                        sliderTheme,
                        glowRgb: prefSnap.glow,
                        isDark,
                        motionPref: prefSnap.effortMotion,
                        ticksPref: prefSnap.effortTicks,
                        shakeEnabled: prefSnap.effortShake,
                        lightRender: prefSnap.lightRender,
                        locked: hostLocked,
                        errorText: selectError,
                        lang,
                        panelRef: menuRef,
                        onPreviewEffort: applyPreview,
                        onCommitEffort: stableCommitEffort,
                        onToggleAuto: stableToggleAuto,
                      })
                    : selectError
                      ? h('div', { className: 'is-mp-err', role: 'status' }, selectError)
                      : null)
                : null,
              menuView.kind === 'root'
                ? h(AgentTeamSection, {
                    standardProps,
                    seatCtx,
                    sessionId,
                    locked: hostLocked,
                    lang,
                    onDismiss: dismissMenu,
                    onError: reportHostedFailure,
                  })
                : null,
              menuView.kind === 'root' && hasVisibleExt
                ? h(
                    'div',
                    { className: 'is-mp-ext' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'is-mp-ext__btn',
                        onClick: () => {
                          setExtError(null)
                          setMenuView({ kind: 'ext' })
                          queueMicrotask(() => { menuRef.current && menuRef.current.focus() })
                        },
                      },
                      h('span', null, t('modelPickerExtOptions', lang)),
                      mpSpriteEl(React, 'chevronRight', 12, 'is-mp-ext__chev'),
                    ),
                  )
                : null,
              menuView.kind === 'ext'
                ? h(
                    'div',
                    { className: 'is-mp-subhead' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'is-mp-subhead__back',
                        'aria-label': t('modelPickerBack', lang),
                        onClick: () => {
                          setExtError(null)
                          setMenuView({ kind: 'root' })
                          queueMicrotask(() => {
                            if (showSearch && searchRef.current) searchRef.current.focus()
                            else if (menuRef.current) menuRef.current.focus()
                          })
                        },
                      },
                      mpSpriteEl(React, 'chevronLeft', 14),
                    ),
                    h('span', { className: 'is-mp-subhead__title' }, t('modelPickerExtOptions', lang)),
                  )
                : null,
              thirdPartyEntries.length > 0
                ? h(
                    'div',
                    {
                      ref: extHostRef,
                      className: 'is-mp-ext-host scrollable',
                      hidden: menuView.kind !== 'ext',
                    },
                    thirdPartyEntries.map((entry, idx) => {
                      const entryId = (entry.options && entry.options.id) || ('ext-' + idx)
                      return h(
                        slotSupport.SlotEntryBoundary,
                        { key: entryId, entryId },
                        h(slotSupport.SlotEntryRenderer, {
                          entry,
                          seatCtx,
                          standardProps,
                          sessionId,
                          lang,
                          ownerProps: hostedControls,
                        }),
                      )
                    }),
                  )
                : null,
              menuView.kind === 'pane'
                ? h(
                    'div',
                    { className: 'is-mp-subhead' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'is-mp-subhead__back',
                        'aria-label': t('modelPickerBack', lang),
                        onClick: () => {
                          setExtError(null)
                          setMenuView({ kind: 'ext' })
                          queueMicrotask(() => { menuRef.current && menuRef.current.focus() })
                        },
                      },
                      mpSpriteEl(React, 'chevronLeft', 14),
                    ),
                    h('span', { className: 'is-mp-subhead__title' }, menuView.pane.title),
                  )
                : null,
              menuView.kind === 'pane'
                ? h(
                    'div',
                    { className: 'is-mp-pane-body scrollable' },
                    activePaneEntry
                      ? h(
                          slotSupport.SlotEntryBoundary,
                          { key: menuView.pane.key, entryId: menuView.pane.key },
                          h(slotSupport.SlotEntryRenderer, {
                            entry: activePaneEntry,
                            seatCtx,
                            standardProps,
                            sessionId,
                            lang,
                            ownerProps: { locked: hostLocked, dismiss: dismissMenu, reportFailure: reportHostedFailure },
                          }),
                        )
                      : h('div', { className: 'is-mp-empty', role: 'status' }, t('modelPickerPaneUnavailable', lang)),
                  )
                : null,
              extError ? h('div', { className: 'is-mp-err', role: 'status' }, extError) : null,
            ),
            document.body,
          )
        : null

      return h(
        'span',
        {
          ref: anchorRef,
          hidden: true,
          'aria-hidden': true,
          [PLUGIN_ATTR]: PLUGIN_ID,
          'data-is-mp-anchor': '',
        },
        triggerUi,
        menuUi,
      )
    }

    return { IlluminatingModelSeat }
  }

  function mount() {
    if (!React || !ReactDOM || !ctx || typeof ctx.inject !== 'function') {
      updateStatus('unavailable', false)
      return () => {}
    }
    const { IlluminatingModelSeat } = buildComponents()
    let offSlot = null
    let offInnerInject = null
    let unsubPrefs = null
    let unsubBus = null

    const disposeHandle = (handle) => {
      if (!handle) return
      try {
        if (typeof handle.dispose === 'function') handle.dispose()
        else if (typeof handle === 'function') handle()
      } catch (error) { /* ignore */ }
    }

    const refreshStatus = () => {
      if (!disposed) syncStatus(store.getSnapshot())
    }
    unsubPrefs = store.subscribe(refreshStatus)
    if (bus && typeof bus.subscribe === 'function') {
      unsubBus = bus.subscribe(['mode', 'yield', 'composer'], refreshStatus, 74)
    }
    refreshStatus()

    const registerOnScope = (scope) => {
      activeScope = scope
      const slots = mpSafeService(scope, 'slots')
      if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return undefined
      const SeatEntry = (props) => React.createElement(IlluminatingModelSeat, Object.assign({}, props, { __scope: scope }))
      const stopAnchor = slots.inject(MP_ANCHOR_SLOT, () => {
        try {
          return slots.register(
            {
              name: MP_ANCHOR_SLOT,
              id: MP_ANCHOR_ID,
              order: MP_ANCHOR_ORDER,
              label: () => 'Model & effort',
              inject: (sessionId) => ({ sessionId }),
            },
            SeatEntry,
          )
        } catch (error) {
          try { console.warn('[illuminating-skin][model-picker] slot register failed:', error) } catch (_) { /* ignore */ }
          return () => {}
        }
      })
      offSlot = stopAnchor
      refreshStatus()
      const cleanup = () => {
        if (activeScope === scope) activeScope = null
        disposeHandle(stopAnchor)
        if (offSlot === stopAnchor) offSlot = null
      }
      if (typeof scope.effect === 'function') {
        scope.effect(() => cleanup, 'illuminating-skin: model picker seat')
      }
      return cleanup
    }

    const probeSubService = (scope, dotKey, colonKey) => {
      if (!scope || typeof scope.get !== 'function') return null
      try { if (scope.get(dotKey, false)) return dotKey } catch (error) { /* ignore */ }
      try { if (scope.get(colonKey, false)) return colonKey } catch (error) { /* ignore */ }
      return null
    }

    // Core non-dotted services work across Cordis 0.3.x & 0.4.x; once
    // modelDirectories is active, DSH's remote namespace sub-services
    // (remote.session / remote.subagents in 0.3.x, or colon-separated in 0.4.x)
    // are guaranteed registered and injected onto the child scope so
    // ModelDirectoryResolver's caller-ctx tracker always succeeds.
    const offInject = ctx.inject(['slots', 'sessions', 'modelDirectories', 'remote'], (outerScope) => {
      const subDeps = []
      const sessKey = probeSubService(outerScope, 'remote.session', 'remote:session')
      if (sessKey) subDeps.push(sessKey)
      const subKey = probeSubService(outerScope, 'remote.subagents', 'remote:subagents')
      if (subKey) subDeps.push(subKey)
      const teamKey = probeSubService(outerScope, 'remote.agentTeams', 'remote:agentTeams')
      if (teamKey) subDeps.push(teamKey)
      const localeKey = probeSubService(outerScope, 'locale', 'locale')
      if (localeKey) subDeps.push(localeKey)
      if (subDeps.length > 0 && typeof outerScope.inject === 'function') {
        offInnerInject = outerScope.inject(subDeps, (innerScope) => registerOnScope(innerScope))
        return () => disposeHandle(offInnerInject)
      }
      return registerOnScope(outerScope)
    })

    return () => {
      disposed = true
      activeScope = null
      disposeHandle(offSlot)
      disposeHandle(offInnerInject)
      disposeHandle(offInject)
      if (typeof unsubPrefs === 'function') unsubPrefs()
      if (typeof unsubBus === 'function') unsubBus()
    }
  }

  return {
    mount,
    getStatusSnapshot: () => statusSnap,
    subscribeStatus(fn) {
      if (typeof fn !== 'function') return () => {}
      statusListeners.add(fn)
      return () => statusListeners.delete(fn)
    },
    probeNow() {
      syncStatus(store.getSnapshot())
      return statusSnap
    },
  }
}
