// Unified reactive preference store with session-memory fallback and cross-window sync.
// Zero React dependency; exposes getSnapshot()/subscribe() compatible with both
// vanilla DOM controllers and React's useSyncExternalStore.
import { RETIRED_STORAGE_KEYS } from './constants.js'

export const ENABLED_KEY = 'dsh-illuminating-skin:enabled'
export const GLOW_KEY = 'dsh-illuminating-skin:glow'
export const CARD_GLASS_KEY = 'dsh-illuminating-skin:card-glass'
export const BAND_OFF_KEY = 'dsh-illuminating-skin:layout:header-band'
export const WEIGHT_MAP_KEY = 'dsh-illuminating-skin:weight-map'
export const SMOOTH_CARET_KEY = 'dsh-illuminating-skin:smooth-caret'
export const STATS_MODE_KEY = 'dsh-illuminating-skin:stats-mode'
export const BRAND_ART_KEY = 'dsh-illuminating-skin:brand-art'
export const BOT_TOOLS_KEY = 'dsh-illuminating-skin:bot-tools'

export const STATS_MODES = ['concise', 'icons', 'full']

export const GLOW_PRESETS = [
  { id: 'indigo', rgb: '72, 100, 193', labelKey: 'preset.indigo' },
  { id: 'azure', rgb: '56, 148, 190', labelKey: 'preset.azure' },
  { id: 'bamboo', rgb: '62, 158, 120', labelKey: 'preset.bamboo' },
  { id: 'plum', rgb: '126, 92, 196', labelKey: 'preset.plum' },
  { id: 'ochre', rgb: '196, 124, 62', labelKey: 'preset.ochre' },
  { id: 'crimson', rgb: '196, 86, 110', labelKey: 'preset.crimson' },
]

export const DEFAULT_PREFS = Object.freeze({
  enabled: true,
  glow: GLOW_PRESETS[0].rgb,
  cardGlass: false,
  headerBand: true,
  weightMap: true,
  smoothCaret: true,
  statsMode: 'concise',
})

export const GLOW_RGB_RE = /^\d{1,3},\s?\d{1,3},\s?\d{1,3}$/

export function normalizeGlow(rgb) {
  const parts = String(rgb).split(',')
  if (parts.length !== 3) return GLOW_PRESETS[0].rgb
  return parts
    .map((part) => Math.max(0, Math.min(255, parseInt(part, 10) || 0)))
    .join(', ')
}

export function normalizeStatsMode(mode) {
  return STATS_MODES.includes(mode) ? mode : DEFAULT_PREFS.statsMode
}

export function glowToHex(rgb) {
  const parts = normalizeGlow(rgb).split(', ')
  return '#' + parts.map((n) => Number(n).toString(16).padStart(2, '0')).join('')
}

export function hexToGlow(hex) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim())
  if (match === null) return null
  const value = parseInt(match[1], 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255].join(', ')
}

const SYNCED_KEYS = new Set([
  ENABLED_KEY,
  GLOW_KEY,
  CARD_GLASS_KEY,
  BAND_OFF_KEY,
  WEIGHT_MAP_KEY,
  SMOOTH_CARET_KEY,
  STATS_MODE_KEY,
])

function snapshotsEqual(a, b) {
  return (
    a !== null &&
    b !== null &&
    a.enabled === b.enabled &&
    a.glow === b.glow &&
    a.cardGlass === b.cardGlass &&
    a.headerBand === b.headerBand &&
    a.weightMap === b.weightMap &&
    a.smoothCaret === b.smoothCaret &&
    a.statsMode === b.statsMode
  )
}

export function createPrefStore(getStorage) {
  // Failed writes shadow old, still-readable storage for this window.
  // A null entry represents a deletion that could not be persisted.
  const overrides = new Map()
  const listeners = new Set()
  let cachedSnapshot = null
  let lastNotified = null

  function getRaw(key) {
    if (overrides.has(key)) return overrides.get(key)
    try {
      return getStorage()?.getItem(key) ?? null
    } catch (error) {
      return null
    }
  }

  function persist(key, value) {
    try {
      const storage = getStorage()
      if (storage) {
        if (value === null) storage.removeItem(key)
        else storage.setItem(key, value)
        overrides.delete(key)
        return
      }
    } catch (error) {
      /* keep the change local until storage is writable again */
    }
    overrides.set(key, value)
  }

  function setRaw(key, value) {
    persist(key, String(value))
  }

  function removeRaw(key) {
    persist(key, null)
  }

  function readJson(key) {
    const raw = getRaw(key)
    if (raw === null) return null
    try {
      return JSON.parse(raw)
    } catch (error) {
      return null
    }
  }

  function writeJson(key, value) {
    try {
      setRaw(key, JSON.stringify(value))
    } catch (error) {
      /* session only */
    }
  }

  function readEnabled() {
    return getRaw(ENABLED_KEY) !== 'off'
  }

  function readGlow() {
    const saved = getRaw(GLOW_KEY)
    if (saved !== null && GLOW_RGB_RE.test(saved.trim())) return normalizeGlow(saved)
    return DEFAULT_PREFS.glow
  }

  function readCardGlass() {
    return getRaw(CARD_GLASS_KEY) === 'on'
  }

  function readHeaderBand() {
    return getRaw(BAND_OFF_KEY) !== 'off'
  }

  function readWeightMap() {
    return getRaw(WEIGHT_MAP_KEY) !== 'off'
  }

  function readSmoothCaret() {
    return getRaw(SMOOTH_CARET_KEY) !== 'off'
  }

  function readStatsMode() {
    return normalizeStatsMode(getRaw(STATS_MODE_KEY))
  }

  function computeSnapshot() {
    return Object.freeze({
      enabled: readEnabled(),
      glow: readGlow(),
      cardGlass: readCardGlass(),
      headerBand: readHeaderBand(),
      weightMap: readWeightMap(),
      smoothCaret: readSmoothCaret(),
      statsMode: readStatsMode(),
    })
  }

  function getSnapshot() {
    const next = computeSnapshot()
    if (cachedSnapshot === null || !snapshotsEqual(cachedSnapshot, next)) {
      cachedSnapshot = next
    }
    return cachedSnapshot
  }

  function emitIfChanged(changedKey) {
    // React may have read the new value before the storage event arrives.
    const next = getSnapshot()
    if (snapshotsEqual(lastNotified, next)) return false
    // Events from a single remote reset can arrive after all its values
    // have changed. Notify every controller if the delta spans multiple keys.
    if (lastNotified && changedKey !== 'reset') {
      const delta = Object.keys(next).filter(k => lastNotified[k] !== next[k])
      changedKey = delta.length === 1 ? delta[0] : 'storage'
    }
    lastNotified = next
    for (const fn of [...listeners]) {
      try { fn(next, changedKey) } catch (error) { /* isolate subscriber errors */ }
    }
    return true
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    if (listeners.size === 0) lastNotified = getSnapshot()
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  function saveEnabled(on) {
    setRaw(ENABLED_KEY, on ? 'on' : 'off')
    emitIfChanged('enabled')
  }

  function saveGlow(rgb) {
    setRaw(GLOW_KEY, normalizeGlow(rgb))
    emitIfChanged('glow')
  }

  function saveCardGlass(on) {
    setRaw(CARD_GLASS_KEY, on ? 'on' : 'off')
    emitIfChanged('cardGlass')
  }

  function saveHeaderBand(on) {
    setRaw(BAND_OFF_KEY, on ? 'on' : 'off')
    emitIfChanged('headerBand')
  }

  function saveWeightMap(on) {
    setRaw(WEIGHT_MAP_KEY, on ? 'on' : 'off')
    emitIfChanged('weightMap')
  }

  function saveSmoothCaret(on) {
    setRaw(SMOOTH_CARET_KEY, on ? 'on' : 'off')
    emitIfChanged('smoothCaret')
  }

  function saveStatsMode(mode) {
    setRaw(STATS_MODE_KEY, normalizeStatsMode(mode))
    emitIfChanged('statsMode')
  }

  function resetDefaults() {
    setRaw(ENABLED_KEY, 'on')
    setRaw(GLOW_KEY, DEFAULT_PREFS.glow)
    setRaw(CARD_GLASS_KEY, DEFAULT_PREFS.cardGlass ? 'on' : 'off')
    setRaw(BAND_OFF_KEY, DEFAULT_PREFS.headerBand ? 'on' : 'off')
    setRaw(WEIGHT_MAP_KEY, DEFAULT_PREFS.weightMap ? 'on' : 'off')
    setRaw(SMOOTH_CARET_KEY, DEFAULT_PREFS.smoothCaret ? 'on' : 'off')
    setRaw(STATS_MODE_KEY, DEFAULT_PREFS.statsMode)
    emitIfChanged('reset')
  }

  function notifyExternalChange(key) {
    if (key !== null && key !== undefined && !SYNCED_KEYS.has(key)) return false
    if (key == null) overrides.clear()
    else overrides.delete(key)
    return emitIfChanged('storage')
  }

  function installStorageSync(win) {
    const w = win !== undefined ? win : (typeof window !== 'undefined' ? window : null)
    if (w === null || typeof w.addEventListener !== 'function') return () => {}
    const onStorage = (event) => {
      if (event?.storageArea) {
        try { if (event.storageArea !== getStorage()) return } catch { return }
      }
      notifyExternalChange(event ? event.key : null)
    }
    w.addEventListener('storage', onStorage)
    return () => { w.removeEventListener('storage', onStorage) }
  }

  return {
    getRaw,
    setRaw,
    removeRaw,
    readJson,
    writeJson,
    readEnabled,
    saveEnabled,
    readGlow,
    saveGlow,
    readCardGlass,
    saveCardGlass,
    readHeaderBand,
    saveHeaderBand,
    readWeightMap,
    saveWeightMap,
    readSmoothCaret,
    saveSmoothCaret,
    readStatsMode,
    saveStatsMode,
    resetDefaults,
    getSnapshot,
    subscribe,
    notifyExternalChange,
    installStorageSync,
    purgeRetired() {
      for (const key of RETIRED_STORAGE_KEYS) removeRaw(key)
    },
  }
}

export const prefs = createPrefStore(() => (typeof window !== 'undefined' ? window.localStorage : null))
