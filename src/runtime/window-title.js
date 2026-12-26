// Restore DSH's native window title when DS-Bot is installed but inactive (Standalone Agent mode).
// DS-Bot registers an unconditional MutationObserver on the initial <head><title> element
// (`ctx.effect(() => installTitle(document))`) that forces `document.title = "DS Bot"` even
// after the user exits DS-Bot mode. Replacing the hijacked <title> node cleanly detaches
// DS-Bot's observer with zero mutation ping-pong, letting DSH's native DocumentTitle run
// unhindered in Standalone mode while still restoring "DS Bot" whenever Bot mode is active.
import { DISABLED_ATTR } from './constants.js'

export const DSH_PRODUCT_TITLE = 'DeepSeek Harness'
export const DSBOT_WINDOW_TITLE = 'DS Bot'

const TITLE_SWAP_WINDOW_MS = 2000
const TITLE_SWAP_MAX = 6

export function formatNativeWindowTitle(sessionTitle, productTitle = DSH_PRODUCT_TITLE) {
  const base = typeof productTitle === 'string' && productTitle.trim() !== ''
    ? productTitle.trim()
    : DSH_PRODUCT_TITLE
  if (typeof sessionTitle !== 'string') return base
  const clean = sessionTitle.trim()
  return clean === '' ? base : clean + ' — ' + base
}

function readActivePanelId(layout, doc) {
  if (layout) {
    try {
      const panelInfo = typeof layout.panelInfo?.getSnapshot === 'function'
        ? layout.panelInfo.getSnapshot()
        : (typeof layout.getSnapshot === 'function' ? layout.getSnapshot()?.panelInfo : null)
      if (panelInfo && 'activePanelId' in panelInfo) {
        return panelInfo.activePanelId ?? null
      }
    } catch (error) {
      /* fall through to DOM check */
    }
  }
  if (doc && typeof doc.querySelector === 'function') {
    if (doc.querySelector('[data-global-panel]') !== null) return '__dom-global-panel__'
  }
  return null
}

function readMainViewSessionTitle(sessions) {
  if (!sessions || typeof sessions.list?.getSnapshot !== 'function') return undefined
  try {
    const state = sessions.list.getSnapshot()
    const byId = state && state.byId
    if (!byId || typeof byId !== 'object') return undefined
    for (const session of Object.values(byId)) {
      if (session && (session.retainedBy?.mainView ?? 0) > 0) {
        return typeof session.title === 'string' && session.title.trim() !== ''
          ? session.title.trim()
          : null
      }
    }
    return null
  } catch (error) {
    return undefined
  }
}

export function resolveNativeWindowTitle({
  doc = null,
  sessions = null,
  layout = null,
  lastNativeTitle = '',
  productTitle = DSH_PRODUCT_TITLE,
} = {}) {
  const base = typeof productTitle === 'string' && productTitle.trim() !== ''
    ? productTitle.trim()
    : DSH_PRODUCT_TITLE

  if (readActivePanelId(layout, doc) !== null) return base

  const storeTitle = readMainViewSessionTitle(sessions)
  if (storeTitle !== undefined) {
    return storeTitle === null ? base : formatNativeWindowTitle(storeTitle, base)
  }

  if (doc && typeof doc.querySelector === 'function') {
    const crumb = doc.querySelector('[data-slot="conversation.header"] [class*="_crumbCurrent"]')
    const text = crumb && typeof crumb.textContent === 'string' ? crumb.textContent.trim() : ''
    if (text !== '') return formatNativeWindowTitle(text, base)
  }

  if (typeof lastNativeTitle === 'string') {
    const cached = lastNativeTitle.trim()
    if (cached !== '' && cached !== DSBOT_WINDOW_TITLE) return cached
  }

  return base
}

function replaceTitleElement(doc, desiredTitle) {
  if (!doc) return null
  const head = doc.head || null
  const current = head && typeof head.querySelector === 'function' ? head.querySelector('title') : null
  if (head === null || typeof doc.createElement !== 'function') {
    doc.title = desiredTitle
    return current
  }
  const fresh = doc.createElement('title')
  fresh.textContent = ''
  if (current !== null) {
    if (typeof current.replaceWith === 'function') {
      current.replaceWith(fresh)
    } else if (typeof head.insertBefore === 'function' && typeof head.removeChild === 'function') {
      head.insertBefore(fresh, current)
      head.removeChild(current)
    }
  } else if (typeof head.appendChild === 'function') {
    head.appendChild(fresh)
  }
  doc.title = desiredTitle
  return fresh
}

export function mountWindowTitle(ctx, bus, options) {
  const doc = options && 'doc' in options
    ? options.doc
    : (typeof document !== 'undefined' ? document : null)
  const Observer = options && 'Observer' in options
    ? options.Observer
    : (typeof MutationObserver !== 'undefined' ? MutationObserver : null)
  const now = options && typeof options.now === 'function' ? options.now : () => Date.now()

  if (doc === null) return () => {}

  let disposed = false
  let managed = false
  let writing = false
  let lastNativeTitle = ''
  let observedTitleEl = null
  let titleObserver = null
  let sessionsRef = null
  let unsubSessions = null
  let layoutRef = null
  let unsubLayout = null
  const swapTimestamps = []

  function currentMode() {
    if (doc.documentElement) {
      if (doc.documentElement.hasAttribute(DISABLED_ATTR)) return 'disabled'
      if (doc.documentElement.hasAttribute('data-is-yielded')) return 'yielded'
      if (doc.documentElement.hasAttribute('data-dsh-skin')) return 'yielded'
    }
    const mode = doc.body && typeof doc.body.getAttribute === 'function'
      ? doc.body.getAttribute('data-is-mode')
      : null
    if (mode === 'disabled' || mode === 'yielded' || mode === 'bot' || mode === 'standalone') {
      return mode
    }
    if (typeof doc.querySelector === 'function' && doc.querySelector('.bt-leftcol, .bt-head') !== null) {
      return 'bot'
    }
    return 'standalone'
  }

  function canSwap() {
    const t = now()
    while (swapTimestamps.length > 0 && t - swapTimestamps[0] > TITLE_SWAP_WINDOW_MS) {
      swapTimestamps.shift()
    }
    if (swapTimestamps.length >= TITLE_SWAP_MAX) return false
    swapTimestamps.push(t)
    return true
  }

  function disconnectTitleObserver() {
    if (titleObserver !== null) {
      try { titleObserver.disconnect() } catch (error) { /* ignore */ }
      titleObserver = null
    }
    observedTitleEl = null
  }

  function writeTitle(desired, forceSwap) {
    writing = true
    try {
      if (forceSwap && canSwap()) {
        const fresh = replaceTitleElement(doc, desired)
        observeTitleNode(fresh)
      } else {
        if (doc.title !== desired) doc.title = desired
        const active = doc.head && typeof doc.head.querySelector === 'function'
          ? doc.head.querySelector('title')
          : null
        if (active !== null) observeTitleNode(active)
      }
    } finally {
      writing = false
    }
  }

  function onTitleMutated() {
    if (disposed || writing) return
    const cur = typeof doc.title === 'string' ? doc.title : ''
    if (cur !== '' && cur !== DSBOT_WINDOW_TITLE) {
      lastNativeTitle = cur
      return
    }
    if (cur === DSBOT_WINDOW_TITLE && currentMode() === 'standalone') {
      managed = true
      const desired = resolveNativeWindowTitle({
        doc,
        sessions: sessionsRef,
        layout: layoutRef,
        lastNativeTitle,
      })
      writeTitle(desired, true)
    }
  }

  function observeTitleNode(el) {
    if (disposed || Observer === null || el === null || el === undefined) return
    if (observedTitleEl === el && titleObserver !== null) return
    disconnectTitleObserver()
    try {
      const obs = new Observer(onTitleMutated)
      obs.observe(el, { childList: true, characterData: true, subtree: true })
      titleObserver = obs
      observedTitleEl = el
    } catch (error) {
      titleObserver = null
      observedTitleEl = null
    }
  }

  function syncTitle() {
    if (disposed) return
    const mode = currentMode()
    if (mode === 'disabled' || mode === 'yielded') return

    const activeEl = doc.head && typeof doc.head.querySelector === 'function'
      ? doc.head.querySelector('title')
      : null
    if (activeEl !== null) observeTitleNode(activeEl)

    const cur = typeof doc.title === 'string' ? doc.title : ''
    if (cur !== '' && cur !== DSBOT_WINDOW_TITLE) {
      lastNativeTitle = cur
    }

    if (mode === 'bot') {
      if (managed && cur !== DSBOT_WINDOW_TITLE) {
        writeTitle(DSBOT_WINDOW_TITLE, false)
      }
      return
    }

    if (cur === DSBOT_WINDOW_TITLE) {
      const needsSwap = !managed
      managed = true
      const desired = resolveNativeWindowTitle({
        doc,
        sessions: sessionsRef,
        layout: layoutRef,
        lastNativeTitle,
      })
      writeTitle(desired, needsSwap)
    } else if (managed) {
      const desired = resolveNativeWindowTitle({
        doc,
        sessions: sessionsRef,
        layout: layoutRef,
        lastNativeTitle,
      })
      if (cur !== desired) writeTitle(desired, false)
    }
  }

  function detachSessions() {
    if (unsubSessions !== null) {
      try { unsubSessions() } catch (error) { /* ignore */ }
      unsubSessions = null
    }
    sessionsRef = null
  }

  function bindSessions(nextSessions) {
    if (disposed || !nextSessions || nextSessions === sessionsRef) return
    detachSessions()
    sessionsRef = nextSessions
    if (typeof sessionsRef.list?.subscribe === 'function') {
      unsubSessions = sessionsRef.list.subscribe(syncTitle)
    }
    syncTitle()
  }

  function detachLayout() {
    if (unsubLayout !== null) {
      try { unsubLayout() } catch (error) { /* ignore */ }
      unsubLayout = null
    }
    layoutRef = null
  }

  function bindLayout(nextLayout) {
    if (disposed || !nextLayout || nextLayout === layoutRef) return
    detachLayout()
    layoutRef = nextLayout
    if (typeof layoutRef.panelInfo?.subscribe === 'function') {
      unsubLayout = layoutRef.panelInfo.subscribe(syncTitle)
    } else if (typeof layoutRef.subscribe === 'function') {
      unsubLayout = layoutRef.subscribe(syncTitle)
    }
    syncTitle()
  }

  const initialSessions = typeof ctx?.get === 'function' ? ctx.get('sessions') : null
  if (initialSessions) bindSessions(initialSessions)
  const initialLayout = typeof ctx?.get === 'function' ? ctx.get('layout') : null
  if (initialLayout) bindLayout(initialLayout)

  if (typeof ctx?.inject === 'function') {
    try {
      ctx.inject(['sessions'], (scope) => {
        if (disposed) return
        const next = scope && scope.sessions ? scope.sessions : (typeof ctx.get === 'function' ? ctx.get('sessions') : null)
        if (next) bindSessions(next)
        return () => { if (sessionsRef === next) detachSessions() }
      })
    } catch (error) {
      /* optional host service */
    }
    try {
      ctx.inject(['layout'], (scope) => {
        if (disposed) return
        const next = scope && scope.layout ? scope.layout : (typeof ctx.get === 'function' ? ctx.get('layout') : null)
        if (next) bindLayout(next)
        return () => { if (layoutRef === next) detachLayout() }
      })
    } catch (error) {
      /* optional host service */
    }
  }

  const unsubBus = bus && typeof bus.subscribe === 'function'
    ? bus.subscribe(['mode', 'yield', 'header'], syncTitle, 30)
    : null

  syncTitle()

  return () => {
    disposed = true
    if (unsubBus !== null) unsubBus()
    disconnectTitleObserver()
    detachSessions()
    detachLayout()
  }
}
