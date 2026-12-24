// Unified preference storage with session-memory fallback when localStorage is unavailable.
import { RETIRED_STORAGE_KEYS } from './constants.js'

export const GLOW_KEY = 'dsh-illuminating-skin:glow'
export const CARD_GLASS_KEY = 'dsh-illuminating-skin:card-glass'
export const BAND_OFF_KEY = 'dsh-illuminating-skin:layout:header-band'
export const BRAND_ART_KEY = 'dsh-illuminating-skin:brand-art'
export const BOT_TOOLS_KEY = 'dsh-illuminating-skin:bot-tools'

export const GLOW_PRESETS = [
  { id: 'indigo', rgb: '72, 100, 193', labelKey: 'preset.indigo' },
  { id: 'azure', rgb: '56, 148, 190', labelKey: 'preset.azure' },
  { id: 'bamboo', rgb: '62, 158, 120', labelKey: 'preset.bamboo' },
  { id: 'plum', rgb: '126, 92, 196', labelKey: 'preset.plum' },
  { id: 'ochre', rgb: '196, 124, 62', labelKey: 'preset.ochre' },
  { id: 'crimson', rgb: '196, 86, 110', labelKey: 'preset.crimson' },
]

export const GLOW_RGB_RE = /^\d{1,3},\s?\d{1,3},\s?\d{1,3}$/

export function normalizeGlow(rgb) {
  const parts = String(rgb).split(',')
  if (parts.length !== 3) return GLOW_PRESETS[0].rgb
  return parts
    .map((part) => Math.max(0, Math.min(255, parseInt(part, 10) || 0)))
    .join(', ')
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

export function createPrefStore(getStorage) {
  const mem = new Map()

  function getRaw(key) {
    try {
      const storage = getStorage()
      if (storage !== null && storage !== undefined) {
        const val = storage.getItem(key)
        if (val !== null && val !== undefined) return val
      }
    } catch (error) {
      /* storage can be unavailable; fall through to session memory */
    }
    return mem.has(key) ? mem.get(key) : null
  }

  function setRaw(key, value) {
    mem.set(key, String(value))
    try {
      const storage = getStorage()
      if (storage !== null && storage !== undefined) storage.setItem(key, String(value))
    } catch (error) {
      /* not fatal: the state still applies for this session */
    }
  }

  function removeRaw(key) {
    mem.delete(key)
    try {
      const storage = getStorage()
      if (storage !== null && storage !== undefined) storage.removeItem(key)
    } catch (error) {
      /* none */
    }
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

  return {
    getRaw,
    setRaw,
    removeRaw,
    readJson,
    writeJson,
    readGlow() {
      const saved = getRaw(GLOW_KEY)
      if (saved !== null && GLOW_RGB_RE.test(saved.trim())) return normalizeGlow(saved)
      return GLOW_PRESETS[0].rgb
    },
    saveGlow(rgb) {
      setRaw(GLOW_KEY, normalizeGlow(rgb))
    },
    readCardGlass() {
      return getRaw(CARD_GLASS_KEY) === 'on'
    },
    saveCardGlass(on) {
      setRaw(CARD_GLASS_KEY, on ? 'on' : 'off')
    },
    readHeaderBand() {
      return getRaw(BAND_OFF_KEY) !== 'off'
    },
    saveHeaderBand(on) {
      setRaw(BAND_OFF_KEY, on ? 'on' : 'off')
    },
    purgeRetired() {
      for (const key of RETIRED_STORAGE_KEYS) removeRaw(key)
    },
  }
}

export const prefs = createPrefStore(() => (typeof window !== 'undefined' ? window.localStorage : null))
