// Unified reactive preference store with session-memory fallback and cross-window sync.
// Zero React dependency; exposes getSnapshot()/subscribe() compatible with both
// vanilla DOM controllers and React's useSyncExternalStore.
import { RETIRED_STORAGE_KEYS } from './constants.js'
import { HOME_GREETING_MODES, HOME_SCOPES } from '../shared/home-stats-core.js'

export const ENABLED_KEY = 'dsh-illuminating-skin:enabled'
export const GLOW_KEY = 'dsh-illuminating-skin:glow'
export const CARD_GLASS_KEY = 'dsh-illuminating-skin:card-glass'
export const CARD_STYLE_KEY = 'dsh-illuminating-skin:card-style'
export const LIGHT_RENDER_KEY = 'dsh-illuminating-skin:light-render'
export const BAND_OFF_KEY = 'dsh-illuminating-skin:layout:header-band'
export const NATIVE_COMPOSER_KEY = 'dsh-illuminating-skin:composer-native'
export const FONT_PRESET_KEY = 'dsh-illuminating-skin:font-preset'
export const CUSTOM_FONT_SANS_KEY = 'dsh-illuminating-skin:font-custom-sans'
export const CUSTOM_FONT_MONO_KEY = 'dsh-illuminating-skin:font-custom-mono'
export const WEIGHT_MAP_KEY = 'dsh-illuminating-skin:weight-map'
export const SMOOTH_CARET_KEY = 'dsh-illuminating-skin:smooth-caret'
export const STATS_MODE_KEY = 'dsh-illuminating-skin:stats-mode'
export const BRAND_ART_KEY = 'dsh-illuminating-skin:brand-art'
export const BOT_TOOLS_KEY = 'dsh-illuminating-skin:bot-tools'
export const MODEL_PICKER_KEY = 'dsh-illuminating-skin:model-picker'
export const EFFORT_THEME_KEY = 'dsh-illuminating-skin:effort-theme'
export const EFFORT_MOTION_KEY = 'dsh-illuminating-skin:effort-motion'
export const EFFORT_TICKS_KEY = 'dsh-illuminating-skin:effort-ticks'
export const EFFORT_MEMORY_KEY = 'dsh-illuminating-skin:effort-memory'
export const EFFORT_SHOW_OFF_KEY = 'dsh-illuminating-skin:effort-show-off'
export const EFFORT_SHAKE_KEY = 'dsh-illuminating-skin:effort-shake'
export const EFFORT_FORCE_TAKEOVER_KEY = 'dsh-illuminating-skin:effort-force-takeover'
export const MODEL_EFFORT_MAP_KEY = 'dsh-illuminating-skin:model-effort-map'
export const NICKNAME_KEY = 'dsh-illuminating-skin:nickname'
export const HOME_GUIDE_KEY = 'dsh-illuminating-skin:home-guide'
export const HOME_GREETING_MODE_KEY = 'dsh-illuminating-skin:home-greeting'
export const HOME_SCOPE_KEY = 'dsh-illuminating-skin:home-scope'
export const HOME_BOOK_FUN_KEY = 'dsh-illuminating-skin:home-book-fun'

export const CARD_STYLES = ['off', 'vellum', 'mist', 'edge']
export const FONT_PRESETS = ['google-sans', 'host', 'system', 'custom']
export const STATS_MODES = ['concise', 'icons', 'full']
export const EFFORT_THEMES = ['auto', 'glow', 'codex']
export const EFFORT_MOTIONS = ['full', 'fast', 'quick']
export const EFFORT_TICK_MODES = ['highlight', 'dim', 'hidden']
export const EFFORT_MEMORY_MODES = ['per-model', 'carry', 'default']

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
  cardStyle: 'off',
  lightRender: false,
  headerBand: true,
  nativeComposer: false,
  fontPreset: 'google-sans',
  customFontSans: '',
  customFontMono: '',
  weightMap: true,
  smoothCaret: true,
  statsMode: 'concise',
  modelPicker: true,
  effortTheme: 'glow',
  effortMotion: 'full',
  effortTicks: 'highlight',
  effortMemory: 'per-model',
  effortShake: false,
  effortShowOff: false,
  effortForceTakeover: false,
  nickname: '',
  homeGuide: true,
  homeGreetingMode: 'time',
  homeScope: 'active',
  homeBookFun: true,
})

export const GLOW_RGB_RE = /^\d{1,3},\s?\d{1,3},\s?\d{1,3}$/

export function normalizeGlow(rgb) {
  const parts = String(rgb).split(',')
  if (parts.length !== 3) return GLOW_PRESETS[0].rgb
  return parts
    .map((part) => Math.max(0, Math.min(255, parseInt(part, 10) || 0)))
    .join(', ')
}

export function normalizeCardStyle(style) {
  if (style === 'on' || style === true) return 'vellum'
  return CARD_STYLES.includes(style) ? style : DEFAULT_PREFS.cardStyle
}

export function nextCardStyle(current) {
  const normalized = normalizeCardStyle(current)
  const index = CARD_STYLES.indexOf(normalized)
  return CARD_STYLES[(index + 1) % CARD_STYLES.length]
}

const GENERIC_FONT_FAMILIES = new Set([
  'sans-serif',
  'serif',
  'monospace',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'cursive',
  'fantasy',
  'emoji',
  'math',
  'fangsong',
  '-apple-system',
  'blinkmacsystemfont',
])

const TERMINAL_GENERICS = new Set([
  'sans-serif',
  'serif',
  'monospace',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'cursive',
  'fantasy',
  'emoji',
  'math',
  'fangsong',
])

const CUSTOM_FALLBACK_SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif'
const CUSTOM_FALLBACK_MONO = '"SF Mono", "Cascadia Code", Consolas, "Liberation Mono", Menlo, ui-monospace, monospace, "PingFang SC", "Microsoft YaHei"'

export function normalizeFontPreset(preset) {
  return FONT_PRESETS.includes(preset) ? preset : DEFAULT_PREFS.fontPreset
}

export function sanitizeFontInput(raw) {
  if (typeof raw !== 'string') return ''
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/[\u0000-\u001f\u007f{};]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240)
}

export function buildCustomFontStack(raw, kind = 'sans') {
  const clean = sanitizeFontInput(raw)
  if (clean === '') return ''
  const parts = []
  let buf = ''
  let quote = ''
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (quote !== '') {
      if (ch === '\\' && i + 1 < clean.length) {
        buf += clean[++i]
      } else if (ch === quote) {
        quote = ''
      } else {
        buf += ch
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === ',') {
      parts.push(buf)
      buf = ''
    } else {
      buf += ch
    }
  }
  parts.push(buf)

  const formatted = []
  let hasTerminalGeneric = false
  for (const part of parts) {
    const trimmed = part.trim().replace(/^["']+|["']+$/g, '').trim()
    if (trimmed === '') continue
    const lower = trimmed.toLowerCase()
    if (GENERIC_FONT_FAMILIES.has(lower)) {
      formatted.push(lower === 'blinkmacsystemfont' ? 'BlinkMacSystemFont' : lower)
      if (TERMINAL_GENERICS.has(lower)) hasTerminalGeneric = true
    } else {
      formatted.push('"' + trimmed.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"')
    }
  }
  if (formatted.length === 0) return ''
  if (!hasTerminalGeneric) {
    formatted.push(kind === 'mono' ? CUSTOM_FALLBACK_MONO : CUSTOM_FALLBACK_SANS)
  }
  return formatted.join(', ')
}

export function normalizeStatsMode(mode) {
  return STATS_MODES.includes(mode) ? mode : DEFAULT_PREFS.statsMode
}

export function normalizeEffortTheme(theme) {
  return EFFORT_THEMES.includes(theme) ? theme : DEFAULT_PREFS.effortTheme
}

export function normalizeEffortMotion(motion) {
  return EFFORT_MOTIONS.includes(motion) ? motion : DEFAULT_PREFS.effortMotion
}

export function normalizeEffortTicks(ticks) {
  return EFFORT_TICK_MODES.includes(ticks) ? ticks : DEFAULT_PREFS.effortTicks
}

export function normalizeEffortMemory(mode) {
  return EFFORT_MEMORY_MODES.includes(mode) ? mode : DEFAULT_PREFS.effortMemory
}

export function sanitizeNickname(raw) {
  if (typeof raw !== 'string') return ''
  return raw.replace(/[\x00-\x1f\x7f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 32)
}

export function normalizeHomeGreetingMode(mode) {
  return HOME_GREETING_MODES.includes(mode) ? mode : DEFAULT_PREFS.homeGreetingMode
}

export function normalizeHomeScope(scope) {
  return HOME_SCOPES.includes(scope) ? scope : DEFAULT_PREFS.homeScope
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
  CARD_STYLE_KEY,
  LIGHT_RENDER_KEY,
  BAND_OFF_KEY,
  NATIVE_COMPOSER_KEY,
  FONT_PRESET_KEY,
  CUSTOM_FONT_SANS_KEY,
  CUSTOM_FONT_MONO_KEY,
  WEIGHT_MAP_KEY,
  SMOOTH_CARET_KEY,
  STATS_MODE_KEY,
  MODEL_PICKER_KEY,
  EFFORT_THEME_KEY,
  EFFORT_MOTION_KEY,
  EFFORT_TICKS_KEY,
  EFFORT_MEMORY_KEY,
  EFFORT_SHAKE_KEY,
  EFFORT_SHOW_OFF_KEY,
  EFFORT_FORCE_TAKEOVER_KEY,
  NICKNAME_KEY,
  HOME_GUIDE_KEY,
  HOME_GREETING_MODE_KEY,
  HOME_SCOPE_KEY,
  HOME_BOOK_FUN_KEY,
])

function snapshotsEqual(a, b) {
  return (
    a !== null &&
    b !== null &&
    a.enabled === b.enabled &&
    a.glow === b.glow &&
    a.cardGlass === b.cardGlass &&
    a.cardStyle === b.cardStyle &&
    a.lightRender === b.lightRender &&
    a.headerBand === b.headerBand &&
    a.nativeComposer === b.nativeComposer &&
    a.fontPreset === b.fontPreset &&
    a.customFontSans === b.customFontSans &&
    a.customFontMono === b.customFontMono &&
    a.weightMap === b.weightMap &&
    a.smoothCaret === b.smoothCaret &&
    a.statsMode === b.statsMode &&
    a.modelPicker === b.modelPicker &&
    a.effortTheme === b.effortTheme &&
    a.effortMotion === b.effortMotion &&
    a.effortTicks === b.effortTicks &&
    a.effortMemory === b.effortMemory &&
    a.effortShake === b.effortShake &&
    a.effortShowOff === b.effortShowOff &&
    a.effortForceTakeover === b.effortForceTakeover &&
    a.nickname === b.nickname &&
    a.homeGuide === b.homeGuide &&
    a.homeGreetingMode === b.homeGreetingMode &&
    a.homeScope === b.homeScope &&
    a.homeBookFun === b.homeBookFun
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

  function readCardStyle() {
    const raw = getRaw(CARD_STYLE_KEY)
    if (raw !== null) return normalizeCardStyle(raw)
    return getRaw(CARD_GLASS_KEY) === 'on' ? 'vellum' : DEFAULT_PREFS.cardStyle
  }

  function readCardGlass() {
    return readCardStyle() !== 'off'
  }

  function readLightRender() {
    return getRaw(LIGHT_RENDER_KEY) === 'on'
  }

  function readHeaderBand() {
    return getRaw(BAND_OFF_KEY) !== 'off'
  }

  function readNativeComposer() {
    return getRaw(NATIVE_COMPOSER_KEY) === 'on'
  }

  function readFontPreset() {
    return normalizeFontPreset(getRaw(FONT_PRESET_KEY))
  }

  function readCustomFontSans() {
    return sanitizeFontInput(getRaw(CUSTOM_FONT_SANS_KEY) ?? '')
  }

  function readCustomFontMono() {
    return sanitizeFontInput(getRaw(CUSTOM_FONT_MONO_KEY) ?? '')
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

  function readModelPicker() {
    return getRaw(MODEL_PICKER_KEY) !== 'off'
  }

  function readEffortTheme() {
    return normalizeEffortTheme(getRaw(EFFORT_THEME_KEY))
  }

  function readEffortMotion() {
    return normalizeEffortMotion(getRaw(EFFORT_MOTION_KEY))
  }

  function readEffortTicks() {
    return normalizeEffortTicks(getRaw(EFFORT_TICKS_KEY))
  }

  function readEffortMemory() {
    return normalizeEffortMemory(getRaw(EFFORT_MEMORY_KEY))
  }

  function readEffortShake() {
    return getRaw(EFFORT_SHAKE_KEY) === 'on'
  }

  function readEffortShowOff() {
    return getRaw(EFFORT_SHOW_OFF_KEY) === 'on'
  }

  function readEffortForceTakeover() {
    return getRaw(EFFORT_FORCE_TAKEOVER_KEY) === 'on'
  }

  function readNickname() {
    return sanitizeNickname(getRaw(NICKNAME_KEY) ?? '')
  }

  function readHomeGuide() {
    return getRaw(HOME_GUIDE_KEY) !== 'off'
  }

  function readHomeGreetingMode() {
    return normalizeHomeGreetingMode(getRaw(HOME_GREETING_MODE_KEY))
  }

  function readHomeScope() {
    return normalizeHomeScope(getRaw(HOME_SCOPE_KEY))
  }

  function readHomeBookFun() {
    return getRaw(HOME_BOOK_FUN_KEY) !== 'off'
  }

  function computeSnapshot() {
    const cardStyle = readCardStyle()
    return Object.freeze({
      enabled: readEnabled(),
      glow: readGlow(),
      cardGlass: cardStyle !== 'off',
      cardStyle,
      lightRender: readLightRender(),
      headerBand: readHeaderBand(),
      nativeComposer: readNativeComposer(),
      fontPreset: readFontPreset(),
      customFontSans: readCustomFontSans(),
      customFontMono: readCustomFontMono(),
      weightMap: readWeightMap(),
      smoothCaret: readSmoothCaret(),
      statsMode: readStatsMode(),
      modelPicker: readModelPicker(),
      effortTheme: readEffortTheme(),
      effortMotion: readEffortMotion(),
      effortTicks: readEffortTicks(),
      effortMemory: readEffortMemory(),
      effortShake: readEffortShake(),
      effortShowOff: readEffortShowOff(),
      effortForceTakeover: readEffortForceTakeover(),
      nickname: readNickname(),
      homeGuide: readHomeGuide(),
      homeGreetingMode: readHomeGreetingMode(),
      homeScope: readHomeScope(),
      homeBookFun: readHomeBookFun(),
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

  function saveCardStyle(style) {
    const next = normalizeCardStyle(style)
    setRaw(CARD_STYLE_KEY, next)
    setRaw(CARD_GLASS_KEY, next !== 'off' ? 'on' : 'off')
    emitIfChanged('cardStyle')
  }

  function saveCardGlass(on) {
    saveCardStyle(on ? 'vellum' : 'off')
  }

  function saveLightRender(on) {
    setRaw(LIGHT_RENDER_KEY, on ? 'on' : 'off')
    emitIfChanged('lightRender')
  }

  function saveHeaderBand(on) {
    setRaw(BAND_OFF_KEY, on ? 'on' : 'off')
    emitIfChanged('headerBand')
  }

  function saveNativeComposer(on) {
    setRaw(NATIVE_COMPOSER_KEY, on ? 'on' : 'off')
    emitIfChanged('nativeComposer')
  }

  function saveFontPreset(preset) {
    setRaw(FONT_PRESET_KEY, normalizeFontPreset(preset))
    emitIfChanged('fontPreset')
  }

  function saveCustomFontSans(value) {
    setRaw(CUSTOM_FONT_SANS_KEY, sanitizeFontInput(value))
    emitIfChanged('customFontSans')
  }

  function saveCustomFontMono(value) {
    setRaw(CUSTOM_FONT_MONO_KEY, sanitizeFontInput(value))
    emitIfChanged('customFontMono')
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

  function saveModelPicker(on) {
    setRaw(MODEL_PICKER_KEY, on ? 'on' : 'off')
    emitIfChanged('modelPicker')
  }

  function saveEffortTheme(theme) {
    setRaw(EFFORT_THEME_KEY, normalizeEffortTheme(theme))
    emitIfChanged('effortTheme')
  }

  function saveEffortMotion(motion) {
    setRaw(EFFORT_MOTION_KEY, normalizeEffortMotion(motion))
    emitIfChanged('effortMotion')
  }

  function saveEffortTicks(ticks) {
    setRaw(EFFORT_TICKS_KEY, normalizeEffortTicks(ticks))
    emitIfChanged('effortTicks')
  }

  function saveEffortMemory(mode) {
    setRaw(EFFORT_MEMORY_KEY, normalizeEffortMemory(mode))
    emitIfChanged('effortMemory')
  }

  function saveEffortShake(on) {
    setRaw(EFFORT_SHAKE_KEY, on ? 'on' : 'off')
    emitIfChanged('effortShake')
  }

  function saveEffortShowOff(on) {
    setRaw(EFFORT_SHOW_OFF_KEY, on ? 'on' : 'off')
    emitIfChanged('effortShowOff')
  }

  function saveEffortForceTakeover(on) {
    setRaw(EFFORT_FORCE_TAKEOVER_KEY, on ? 'on' : 'off')
    emitIfChanged('effortForceTakeover')
  }

  function saveNickname(value) {
    setRaw(NICKNAME_KEY, sanitizeNickname(value))
    emitIfChanged('nickname')
  }

  function saveHomeGuide(on) {
    setRaw(HOME_GUIDE_KEY, on ? 'on' : 'off')
    emitIfChanged('homeGuide')
  }

  function saveHomeGreetingMode(mode) {
    setRaw(HOME_GREETING_MODE_KEY, normalizeHomeGreetingMode(mode))
    emitIfChanged('homeGreetingMode')
  }

  function saveHomeScope(scope) {
    setRaw(HOME_SCOPE_KEY, normalizeHomeScope(scope))
    emitIfChanged('homeScope')
  }

  function saveHomeBookFun(on) {
    setRaw(HOME_BOOK_FUN_KEY, on ? 'on' : 'off')
    emitIfChanged('homeBookFun')
  }

  function resetDefaults() {
    setRaw(ENABLED_KEY, 'on')
    setRaw(GLOW_KEY, DEFAULT_PREFS.glow)
    setRaw(CARD_STYLE_KEY, DEFAULT_PREFS.cardStyle)
    setRaw(CARD_GLASS_KEY, DEFAULT_PREFS.cardGlass ? 'on' : 'off')
    setRaw(LIGHT_RENDER_KEY, DEFAULT_PREFS.lightRender ? 'on' : 'off')
    setRaw(BAND_OFF_KEY, DEFAULT_PREFS.headerBand ? 'on' : 'off')
    setRaw(NATIVE_COMPOSER_KEY, DEFAULT_PREFS.nativeComposer ? 'on' : 'off')
    setRaw(FONT_PRESET_KEY, DEFAULT_PREFS.fontPreset)
    setRaw(CUSTOM_FONT_SANS_KEY, DEFAULT_PREFS.customFontSans)
    setRaw(CUSTOM_FONT_MONO_KEY, DEFAULT_PREFS.customFontMono)
    setRaw(WEIGHT_MAP_KEY, DEFAULT_PREFS.weightMap ? 'on' : 'off')
    setRaw(SMOOTH_CARET_KEY, DEFAULT_PREFS.smoothCaret ? 'on' : 'off')
    setRaw(STATS_MODE_KEY, DEFAULT_PREFS.statsMode)
    setRaw(MODEL_PICKER_KEY, DEFAULT_PREFS.modelPicker ? 'on' : 'off')
    setRaw(EFFORT_THEME_KEY, DEFAULT_PREFS.effortTheme)
    setRaw(EFFORT_MOTION_KEY, DEFAULT_PREFS.effortMotion)
    setRaw(EFFORT_TICKS_KEY, DEFAULT_PREFS.effortTicks)
    setRaw(EFFORT_MEMORY_KEY, DEFAULT_PREFS.effortMemory)
    setRaw(EFFORT_SHAKE_KEY, DEFAULT_PREFS.effortShake ? 'on' : 'off')
    setRaw(EFFORT_SHOW_OFF_KEY, DEFAULT_PREFS.effortShowOff ? 'on' : 'off')
    setRaw(EFFORT_FORCE_TAKEOVER_KEY, DEFAULT_PREFS.effortForceTakeover ? 'on' : 'off')
    setRaw(NICKNAME_KEY, DEFAULT_PREFS.nickname)
    setRaw(HOME_GUIDE_KEY, DEFAULT_PREFS.homeGuide ? 'on' : 'off')
    setRaw(HOME_GREETING_MODE_KEY, DEFAULT_PREFS.homeGreetingMode)
    setRaw(HOME_SCOPE_KEY, DEFAULT_PREFS.homeScope)
    setRaw(HOME_BOOK_FUN_KEY, DEFAULT_PREFS.homeBookFun ? 'on' : 'off')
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
    readCardStyle,
    saveCardStyle,
    readLightRender,
    saveLightRender,
    readHeaderBand,
    saveHeaderBand,
    readNativeComposer,
    saveNativeComposer,
    readFontPreset,
    saveFontPreset,
    readCustomFontSans,
    saveCustomFontSans,
    readCustomFontMono,
    saveCustomFontMono,
    readWeightMap,
    saveWeightMap,
    readSmoothCaret,
    saveSmoothCaret,
    readStatsMode,
    saveStatsMode,
    readModelPicker,
    saveModelPicker,
    readEffortTheme,
    saveEffortTheme,
    readEffortMotion,
    saveEffortMotion,
    readEffortTicks,
    saveEffortTicks,
    readEffortMemory,
    saveEffortMemory,
    readEffortShake,
    saveEffortShake,
    readEffortShowOff,
    saveEffortShowOff,
    readEffortForceTakeover,
    saveEffortForceTakeover,
    readNickname,
    saveNickname,
    readHomeGuide,
    saveHomeGuide,
    readHomeGreetingMode,
    saveHomeGreetingMode,
    readHomeScope,
    saveHomeScope,
    readHomeBookFun,
    saveHomeBookFun,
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
