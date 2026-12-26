// Persist DSH's native sidebar panel unpinning ("Unpin from left sidebar") across restarts.
// DSH's @deepseek-ai/dsh-client-ui-sidebar keeps `panelPins` only in an in-memory snapshot store,
// so unpinned entries reset on every launch. We attach directly to the live `sidebar` slot's
// `entryPins` store + `setPinned` callback (zero DOM/click hacks) and mirror it to localStorage.
import { DISABLED_ATTR, SIDEBAR_FIXED_PANEL_ID, SIDEBAR_UNPINNED_KEY } from './constants.js'

export function sanitizeUnpinnedPanels(raw) {
  if (!Array.isArray(raw)) return []
  const out = []
  const seen = new Set()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const id = item.trim()
    if (!id || id === SIDEBAR_FIXED_PANEL_ID || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

export function readStoredUnpinnedPanels(storage) {
  if (!storage || typeof storage.getItem !== 'function') return null
  try {
    const raw = storage.getItem(SIDEBAR_UNPINNED_KEY)
    if (raw === null) return null
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    return sanitizeUnpinnedPanels(parsed)
  } catch (error) {
    return null
  }
}

export function writeStoredUnpinnedPanels(storage, ids) {
  if (!storage || typeof storage.setItem !== 'function') return false
  try {
    storage.setItem(SIDEBAR_UNPINNED_KEY, JSON.stringify(sanitizeUnpinnedPanels(ids)))
    return true
  } catch (error) {
    return false
  }
}

export function extractSidebarPinApi(slots) {
  if (!slots) return null
  let entries = null
  try {
    if (typeof slots.entriesOfSlot === 'function') entries = slots.entriesOfSlot('sidebar')
    else if (typeof slots.entries === 'function') entries = slots.entries('sidebar')
  } catch (error) {
    return null
  }
  if (!Array.isArray(entries) || entries.length === 0) return null
  for (const entry of entries) {
    if (!entry || typeof entry.inject !== 'function') continue
    let injected = null
    try {
      injected = entry.inject()
    } catch (error) {
      continue
    }
    const setPinned = injected && typeof injected.setPinned === 'function' ? injected.setPinned : null
    const entryPins = injected && injected.hooks ? injected.hooks.entryPins : null
    if (
      setPinned !== null &&
      entryPins &&
      typeof entryPins.getSnapshot === 'function' &&
      typeof entryPins.subscribe === 'function'
    ) {
      return { setPinned, entryPins }
    }
  }
  return null
}

export function applyUnpinnedPanels(api, desiredIds) {
  if (!api) return
  const desired = sanitizeUnpinnedPanels(desiredIds)
  const current = sanitizeUnpinnedPanels(api.entryPins.getSnapshot())
  const desiredSet = new Set(desired)
  const currentSet = new Set(current)
  for (const id of desired) {
    if (!currentSet.has(id)) api.setPinned(id, false)
  }
  for (const id of current) {
    if (!desiredSet.has(id)) api.setPinned(id, true)
  }
}

export function mountSidebarPins(ctx, bus, options) {
  const storage = options && 'storage' in options
    ? options.storage
    : (typeof localStorage !== 'undefined' ? localStorage : null)
  const win = options && 'win' in options
    ? options.win
    : (typeof window !== 'undefined' ? window : null)
  const doc = options && 'doc' in options
    ? options.doc
    : (typeof document !== 'undefined' ? document : null)

  let disposed = false
  let applying = false
  let slotsRef = null
  let unsubSlot = null
  let boundApi = null
  let unsubPins = null
  let hydratedPins = null

  function isSkinActive() {
    if (doc === null || !doc.documentElement) return true
    const mode = doc.body ? doc.body.getAttribute('data-is-mode') : null
    if (mode === 'yielded' || mode === 'disabled') return false
    if (doc.documentElement.hasAttribute('data-is-yielded')) return false
    if (doc.documentElement.hasAttribute(DISABLED_ATTR)) return false
    if (doc.documentElement.hasAttribute('data-dsh-skin')) return false
    return true
  }

  function runWithGuard(fn) {
    applying = true
    try {
      fn()
    } finally {
      applying = false
    }
  }

  function hydrateIfNeeded(api) {
    if (!api || !isSkinActive() || hydratedPins === api.entryPins) return
    hydratedPins = api.entryPins
    const stored = readStoredUnpinnedPanels(storage)
    const current = sanitizeUnpinnedPanels(api.entryPins.getSnapshot())
    if (stored !== null && current.length === 0) {
      runWithGuard(() => applyUnpinnedPanels(api, stored))
    } else if (stored === null && current.length > 0) {
      writeStoredUnpinnedPanels(storage, current)
    }
  }

  function detachPins() {
    if (unsubPins !== null) {
      try { unsubPins() } catch (error) { /* ignore */ }
      unsubPins = null
    }
    boundApi = null
  }

  function tryAttach() {
    if (disposed || slotsRef === null) return
    const api = extractSidebarPinApi(slotsRef)
    if (api === null) {
      detachPins()
      return
    }
    if (boundApi !== null && boundApi.entryPins === api.entryPins) {
      hydrateIfNeeded(boundApi)
      return
    }
    detachPins()
    boundApi = api
    hydrateIfNeeded(boundApi)
    unsubPins = boundApi.entryPins.subscribe(() => {
      if (applying || disposed || boundApi === null || !isSkinActive()) return
      writeStoredUnpinnedPanels(storage, boundApi.entryPins.getSnapshot())
    })
  }

  function bindSlots(nextSlots) {
    if (disposed || !nextSlots || nextSlots === slotsRef) return
    if (unsubSlot !== null) {
      try { unsubSlot() } catch (error) { /* ignore */ }
      unsubSlot = null
    }
    slotsRef = nextSlots
    if (typeof slotsRef.subscribe === 'function') {
      unsubSlot = slotsRef.subscribe('sidebar', tryAttach)
    }
    tryAttach()
  }

  function onStorage(event) {
    if (disposed || boundApi === null || !isSkinActive()) return
    if (event && event.key !== null && event.key !== SIDEBAR_UNPINNED_KEY) return
    const next = readStoredUnpinnedPanels(storage)
    runWithGuard(() => applyUnpinnedPanels(boundApi, next === null ? [] : next))
  }

  const initialSlots = typeof ctx?.get === 'function' ? ctx.get('slots') : null
  if (initialSlots) bindSlots(initialSlots)
  if (typeof ctx?.inject === 'function') {
    try {
      ctx.inject(['slots'], (scope) => {
        if (disposed) return
        const nextSlots = scope && scope.slots ? scope.slots : (typeof ctx.get === 'function' ? ctx.get('slots') : null)
        if (nextSlots) bindSlots(nextSlots)
        return () => {
          if (slotsRef === nextSlots) {
            detachPins()
            if (unsubSlot !== null) {
              try { unsubSlot() } catch (error) { /* ignore */ }
              unsubSlot = null
            }
            slotsRef = null
          }
        }
      })
    } catch (error) {
      // Ignore if host ctx lacks async inject support (e.g. unit test mocks)
    }
  }

  const unsubBus = bus && typeof bus.subscribe === 'function'
    ? bus.subscribe(['mode', 'yield'], () => {
      if (disposed) return
      if (boundApi !== null) hydrateIfNeeded(boundApi)
      else tryAttach()
    }, 25)
    : null

  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('storage', onStorage)
  }

  return () => {
    disposed = true
    if (unsubBus !== null) unsubBus()
    if (win && typeof win.removeEventListener === 'function') {
      win.removeEventListener('storage', onStorage)
    }
    detachPins()
    if (unsubSlot !== null) {
      try { unsubSlot() } catch (error) { /* ignore */ }
      unsubSlot = null
    }
    slotsRef = null
    hydratedPins = null
  }
}
