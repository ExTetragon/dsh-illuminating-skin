// Pure physics, effort-level mapping, provider ordering/search, color palettes,
// 22-star golden-ratio starfield, and Claude 6-row pixel-dither engine.
// Zero DOM requirement (canvas 2D context is passed into esPaintClaudeDither)
// so every rule can be verified deterministically in Node unit tests.
import { normalizeGlow } from './prefs.js'

export const ES_TRACK_HEIGHT = 28
export const ES_KNOB_SIZE = 28
export const ES_KNOB_RADIUS = ES_KNOB_SIZE / 2
export const ES_CLAUDE_ROWS = 6
export const ES_CLAUDE_CELL = ES_TRACK_HEIGHT / ES_CLAUDE_ROWS
export const ES_CLAUDE_SWEEP_MS = 1600
export const ES_PARTICLE_COUNT = 22
export const ES_STAR_DURATION_FIXED = 2.0
export const ES_STAR_DURATION_SPREAD = 0.08
export const ES_STAR_MIN_BRIGHTNESS = 0.5
export const ES_GOLDEN_RATIO = 0.6180339887498949
export const ES_MIN_HEIGHT_SLOTS = 3
export const ES_MAX_SPEED_FACTOR = 2.0
export const ES_MIN_SPEED_FACTOR = 0.55

export const ES_RELEASE_PROJECT_S = 0.085
export const ES_POINTER_SPEED_EMA = 0.42
export const ES_POINTER_STALE_S = 0.045
export const ES_POINTER_SPEED_TAU = 0.032
export const ES_DRAG_THRESHOLD_PX = 3
export const ES_MAX_FRAME_DT = 0.05

export const ES_MOTION_FULL = Object.freeze({
  maxSpeed: 3.4,
  accel: 30,
  decel: 20,
  snapEps: 0.0015,
  velEps: 0.01,
})

export const ES_MOTION_FAST = Object.freeze({
  maxSpeed: 18,
  accel: 260,
  decel: 180,
  snapEps: 0.002,
  velEps: 0.04,
})

export const ES_MOTION_QUICK = Object.freeze({
  maxSpeed: 1e6,
  accel: 1e9,
  decel: 1e9,
  snapEps: 1e-4,
  velEps: 1e6,
})

const ES_OFF_HIDDEN_PROVIDERS = new Set(['deepseek-account', 'deepseek-official'])

export function esClamp01(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return n >= 1 ? 1 : n
}

export function esClampAbs(value, limit) {
  const lim = Math.max(0, Number(limit) || 0)
  const n = Number(value) || 0
  if (n > lim) return lim
  if (n < -lim) return -lim
  return n
}

// Single-level models pin to pct = 1 (active/full) rather than 0 (left/Off).
// Empty level arrays (count <= 0) stay at 0 while awaiting catalog hydration.
export function esPctFromIndex(index, count) {
  const n = Number(count) || 0
  if (n <= 0) return 0
  if (n === 1) return 1
  const safe = Math.max(0, Math.min(n - 1, Math.round(Number(index) || 0)))
  return safe / (n - 1)
}

export function esIndexFromPct(pct, count) {
  const n = Number(count) || 0
  if (n <= 1) return 0
  return Math.max(0, Math.min(n - 1, Math.round(esClamp01(pct) * (n - 1))))
}

// Hysteresis ratchet: cross 1/3 forward to advance, pull back 2/3 to retreat.
export function esDetentTargetIndex(currentIndex, ptrPct, count, forwardThird = 1 / 3) {
  const n = Number(count) || 0
  if (n <= 1) return 0
  const p = esClamp01(ptrPct)
  if (typeof currentIndex !== 'number' || currentIndex < 0 || currentIndex >= n) {
    return esIndexFromPct(p, n)
  }
  const th = typeof forwardThird === 'number' && forwardThird > 0 && forwardThird < 0.5 ? forwardThird : 1 / 3
  const step = 1 / (n - 1)
  let idx = currentIndex
  const curCenter = idx * step
  if (p >= curCenter) {
    while (idx < n - 1 && p >= (idx + th) * step - 1e-9) idx += 1
  } else {
    while (idx > 0 && p <= (idx - th) * step + 1e-9) idx -= 1
  }
  return idx
}

export function esKnobOffsetOf(pct, radiusPx = ES_KNOB_RADIUS) {
  const p = Math.round(esClamp01(pct) * 10000) / 10000
  const r = typeof radiusPx === 'number' && Number.isFinite(radiusPx) ? radiusPx : ES_KNOB_RADIUS
  return 'calc(' + r + 'px + (100% - ' + (r * 2) + 'px) * ' + p + ')'
}

export function esMotionParamsForMode(mode) {
  if (mode === 'quick') return ES_MOTION_QUICK
  if (mode === 'fast') return ES_MOTION_FAST
  return ES_MOTION_FULL
}

export function esMotionSettled(state, params = ES_MOTION_FULL) {
  if (!state) return true
  const dist = Math.abs((Number(state.target) || 0) - (Number(state.x) || 0))
  const vel = Math.abs(Number(state.v) || 0)
  return dist <= params.snapEps && vel <= params.velEps
}

// Braking-distance physics stepper: converges to target with zero overshoot.
export function esMotionStep(state, dtSeconds, params = ES_MOTION_FULL) {
  if (!state) return
  let dt = Number(dtSeconds)
  if (!Number.isFinite(dt) || dt <= 0) return
  if (dt > ES_MAX_FRAME_DT) dt = ES_MAX_FRAME_DT

  const target = esClamp01(state.target)
  const x = esClamp01(state.x)
  const v = Number(state.v) || 0
  const diff = target - x
  const dist = Math.abs(diff)

  if (dist <= params.snapEps && Math.abs(v) <= params.velEps) {
    state.x = target
    state.v = 0
    state.a = 0
    return
  }

  const dir = diff >= 0 ? 1 : -1
  const movingTowards = v * dir >= 0
  const stopDist = (v * v) / (2 * params.decel)
  const a = !movingTowards ? dir * params.accel : stopDist >= dist ? -dir * params.decel : dir * params.accel

  const nextV = esClampAbs(v + a * dt, params.maxSpeed)
  const nextX = x + nextV * dt

  if ((target - x) * (target - nextX) <= 0 && Math.abs(nextV) <= params.maxSpeed) {
    state.x = target
    state.v = 0
    state.a = 0
    return
  }
  if (nextX <= 0) {
    state.x = 0
    state.v = Math.max(0, nextV)
    state.a = a
    return
  }
  if (nextX >= 1) {
    state.x = 1
    state.v = Math.min(0, nextV)
    state.a = a
    return
  }
  state.x = nextX
  state.v = nextV
  state.a = a
}

export function esDecayPointerSpeed(rawSpeed, idleSeconds) {
  const v = Number(rawSpeed) || 0
  const idle = Number(idleSeconds) || 0
  if (idle <= ES_POINTER_STALE_S) return v
  const out = v * Math.exp(-(idle - ES_POINTER_STALE_S) / ES_POINTER_SPEED_TAU)
  return Math.abs(out) < 1e-4 ? 0 : out
}

export function esReleaseIndexFor(ptrPct, rawSpeed, idleSeconds, count) {
  const v = esDecayPointerSpeed(rawSpeed, idleSeconds)
  const projected = esClamp01((Number(ptrPct) || 0) + v * ES_RELEASE_PROJECT_S)
  return esIndexFromPct(projected, count)
}

// ── Level classification, DeepSeek Off policy, Auto separation & Carry-over ──

function esReadLevelTokens(level) {
  if (level === null || level === undefined) return []
  if (typeof level === 'string') return [level]
  if (typeof level === 'object') {
    const out = []
    for (const field of ['id', 'effort', 'name', 'label']) {
      if (typeof level[field] === 'string' && level[field].trim() !== '') out.push(level[field])
    }
    return out
  }
  return [String(level)]
}

export function esIsOffLevel(level) {
  for (const raw of esReadLevelTokens(level)) {
    const s = raw.replace(/\s+/g, '').toLowerCase()
    if (s === 'off' || s === 'none' || s === 'disabled' || s === '0' || s === '关闭' || s === '关' || s === '不推理' || s === '无') {
      return true
    }
  }
  return false
}

export function esIsAutoLevel(level) {
  for (const raw of esReadLevelTokens(level)) {
    const s = raw.replace(/\s+/g, '').toLowerCase()
    if (s === 'auto' || s === '自动') return true
  }
  return false
}

export function esIsProviderDefaultLevel(level) {
  if (!level || typeof level !== 'object') return false
  return level.isProviderDefault === true || (level.key === 'provider-default' && level.effort === undefined)
}

export function esIsNeutralStartLevel(level) {
  return esIsOffLevel(level) || esIsProviderDefaultLevel(level)
}

export function esIsClaudeModel(modelIdOrName) {
  return typeof modelIdOrName === 'string' && /claude/i.test(modelIdOrName)
}

export function esResolveSliderTheme(themePref, modelIdOrName) {
  if (themePref === 'glow') return 'glow'
  if (themePref === 'codex') return 'codex'
  return esIsClaudeModel(modelIdOrName) ? 'claude' : 'codex'
}

export function esBuildEffortChoices(model, providerId, selectedEffortId, showOff = false, defaultLabel = 'Default') {
  const reasoning = model && model.reasoning
  const rawList = reasoning && Array.isArray(reasoning.efforts) ? reasoning.efforts : []
  if (!reasoning || rawList.length === 0) {
    return { hasReasoning: false, manual: [], autoOption: null, all: [], defaultEffort: undefined, autoOnly: false }
  }
  const defaultEffort = typeof reasoning.defaultEffort === 'string' && reasoning.defaultEffort.length > 0
    ? reasoning.defaultEffort
    : undefined
  const normalized = []
  for (const item of rawList) {
    if (!item || typeof item.id !== 'string' || item.id.length === 0) continue
    normalized.push({
      key: 'effort:' + item.id,
      id: item.id,
      effort: item.id,
      name: typeof item.name === 'string' && item.name.length > 0 ? item.name : item.id,
      isProviderDefault: false,
    })
  }
  let autoOption = null
  const manualCandidates = []
  for (const entry of normalized) {
    if (esIsAutoLevel(entry) && autoOption === null) autoOption = entry
    else manualCandidates.push(entry)
  }

  const deepSeekRoute = ES_OFF_HIDDEN_PROVIDERS.has(providerId)
  const hideOff = deepSeekRoute && !showOff && defaultEffort !== 'off' && selectedEffortId !== 'off'
  let manual = hideOff && manualCandidates.length >= 2
    ? manualCandidates.filter((lvl) => lvl.id !== 'off')
    : manualCandidates

  if (defaultEffort === undefined && manual.length > 0) {
    manual = [
      { key: 'provider-default', id: '', effort: undefined, name: defaultLabel, isProviderDefault: true },
      ...manual,
    ]
  }
  const all = autoOption ? [...manual, autoOption] : [...manual]
  return {
    hasReasoning: true,
    manual,
    autoOption,
    all,
    defaultEffort,
    autoOnly: manual.length === 0 && autoOption !== null,
  }
}

export function esIndexOfEffort(levels, effortValue) {
  if (!Array.isArray(levels)) return -1
  if (effortValue === undefined || effortValue === null || effortValue === '') {
    return levels.findIndex((lvl) => esIsProviderDefaultLevel(lvl))
  }
  const needle = String(effortValue)
  return levels.findIndex((lvl) => lvl.effort === needle || lvl.id === needle)
}

// Maps a manual effort from one model onto another model's manual tier list.
// Order: exact id -> normalized name -> relative position across non-Off tiers.
// Never maps a non-Off effort onto Off via positional fallback.
export function esCarriedLevelIndex(previous, targetManualLevels) {
  if (!previous || !Array.isArray(targetManualLevels) || targetManualLevels.length === 0) return -1
  if (typeof previous.id === 'string' && previous.id !== '') {
    const exact = esIndexOfEffort(targetManualLevels, previous.id)
    if (exact >= 0) return exact
  }
  const normPrev = typeof previous.name === 'string' ? previous.name.replace(/\s+/g, '').toLowerCase() : ''
  if (normPrev !== '') {
    for (let i = 0; i < targetManualLevels.length; i++) {
      const candidate = String(targetManualLevels[i].name || '').replace(/\s+/g, '').toLowerCase()
      if (candidate === normPrev) return i
    }
  }
  if (esIsOffLevel(previous) || esIsProviderDefaultLevel(previous)) return -1
  const pct = esPctFromIndex(previous.index, previous.count)
  const nearest = esIndexFromPct(pct, targetManualLevels.length)
  if (!esIsNeutralStartLevel(targetManualLevels[nearest])) return nearest
  const active = targetManualLevels.filter((lvl) => !esIsNeutralStartLevel(lvl))
  if (active.length === 0) return -1
  return targetManualLevels.indexOf(active[esIndexFromPct(pct, active.length)])
}

export function esModelKey(providerId, modelId) {
  return String(providerId || '') + '\u0000' + String(modelId || '')
}

export function esResolveTargetEffort({
  memoryMode,
  providerId,
  model,
  previousEffort,
  perModelMap,
  showOff = false,
  defaultLabel = 'Default',
}) {
  const choices = esBuildEffortChoices(model, providerId, undefined, showOff, defaultLabel)
  if (!choices.hasReasoning) return undefined

  const mode = memoryMode || 'per-model'
  if (mode === 'per-model' && perModelMap) {
    const key = esModelKey(providerId, model.id)
    const saved = typeof perModelMap.get === 'function' ? perModelMap.get(key) : perModelMap[key]
    if (saved !== undefined) {
      if (saved === '' && choices.manual.some((l) => esIsProviderDefaultLevel(l))) return undefined
      if (choices.autoOption && choices.autoOption.id === saved) return saved
      if (esIndexOfEffort(choices.manual, saved) >= 0) return saved
    }
    return choices.defaultEffort
  }

  if (mode === 'carry' && previousEffort && !esIsAutoLevel(previousEffort)) {
    const idx = esCarriedLevelIndex(previousEffort, choices.manual)
    if (idx >= 0) return choices.manual[idx].effort
  }

  return choices.defaultEffort
}

// ── Starfield, Energy & Tri-theme Color Engine (Codex / Claude / Glow) ──

export function esStarHash01(index, salt = 1) {
  const value = ((index + 1) * salt * 2654435761) % 4294967296
  return ((value >>> 8) % 1000) / 1000
}

export function esStarBrightnessFor(index) {
  const b = ES_STAR_MIN_BRIGHTNESS + (1 - ES_STAR_MIN_BRIGHTNESS) * esStarHash01(index, 61)
  return Math.round(b * 1000) / 1000
}

export const ES_PARTICLES = (function buildEsParticles() {
  const count = ES_PARTICLE_COUNT
  const out = []
  for (let i = 0; i < count; i++) {
    out.push({
      id: i,
      y: 0,
      band: 0,
      phase: ((i + 1) * ES_GOLDEN_RATIO) % 1,
      brightness: esStarBrightnessFor(i),
    })
  }
  const byPhase = out.map((_, i) => i).sort((a, b) => out[a].phase - out[b].phase)
  let slots = null
  for (let salt = 71; salt < 4000 && slots === null; salt++) {
    const candidate = out.map((_, i) => i).sort((a, b) => {
      const ha = esStarHash01(a, salt)
      const hb = esStarHash01(b, salt)
      return ha === hb ? a - b : ha - hb
    })
    let ok = true
    for (let k = 1; k < count; k++) {
      if (Math.abs(candidate[k] - candidate[k - 1]) < ES_MIN_HEIGHT_SLOTS) { ok = false; break }
    }
    if (ok) slots = candidate
  }
  if (slots === null) slots = out.map((_, i) => (i * 5) % count)
  for (let rank = 0; rank < count; rank++) {
    const yVal = Math.round((8 + (slots[rank] / (count - 1)) * 84) * 100) / 100
    const p = out[byPhase[rank]]
    p.y = yVal
    p.band = Math.min(3, Math.floor((yVal - 8) / 21))
  }
  for (const p of out) Object.freeze(p)
  return Object.freeze(out)
})()

export function esEnergyStopsFor(levels) {
  const list = Array.isArray(levels) ? levels : []
  const n = list.length
  if (n <= 1) return { start: 0, end: 0.5, hasNeutralFirst: false }
  const hasNeutralFirst = esIsNeutralStartLevel(list[0])
  const start = hasNeutralFirst ? 1 / (n - 1) : 0
  const end = (start + 1) / 2
  return { start, end, hasNeutralFirst }
}

export function esEnergyForPct(pct, startOverride = 0) {
  const p = esClamp01(pct)
  const start = typeof startOverride === 'number' && Number.isFinite(startOverride) ? esClamp01(startOverride) : 0
  if (p <= start || start >= 1) return 0
  return esClamp01((p - start) / (1 - start))
}

export function esSpeedFor(pct, startOverride = 0) {
  const e = esEnergyForPct(pct, startOverride)
  return Math.min(ES_MAX_SPEED_FACTOR, Math.max(ES_MIN_SPEED_FACTOR, ES_MIN_SPEED_FACTOR + (ES_MAX_SPEED_FACTOR - ES_MIN_SPEED_FACTOR) * e))
}

export function esStarCountFor(pct, startOverride = 0) {
  return Math.round(esEnergyForPct(pct, startOverride) * ES_PARTICLES.length)
}

export function esStarLayerOpacityFor(energy) {
  const e = esClamp01(energy)
  if (e <= 0) return 0
  return Math.round((0.6 + 0.4 * e) * 1000) / 1000
}

// Fixed base duration (never mutated on drag) — dynamic speed uses Web Animations playbackRate.
export function esStarDurationFor(index) {
  const spread = 1 - ES_STAR_DURATION_SPREAD + 2 * ES_STAR_DURATION_SPREAD * esStarHash01(index, 29)
  return ES_STAR_DURATION_FIXED * spread
}

export function esStarDelayFor(index, duration) {
  const p = ES_PARTICLES[index]
  const phase = p ? p.phase : 0
  const dur = typeof duration === 'number' && duration > 0 ? duration : esStarDurationFor(index)
  const jitter = esStarHash01(index, 53) * 0.03
  return -((phase + jitter) % 1) * dur
}

export function esClaudeIntensityFor(pct, startOverride = 0) {
  const e = esEnergyForPct(pct, startOverride)
  return e <= 0 ? 0 : Math.round(Math.pow(e, 1.5) * 1000) / 1000
}

export function esClaudeSpeedFor(pct, startOverride = 0) {
  return esSpeedFor(pct, startOverride) / ES_MAX_SPEED_FACTOR
}

function esParseHexRgb(hex) {
  const clean = String(hex || '').replace(/^#/, '')
  const num = parseInt(clean, 16)
  if (!Number.isFinite(num)) return [77, 147, 248]
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255]
}

function esRgbToHex(rgb) {
  const r = Math.max(0, Math.min(255, Math.round(rgb[0])))
  const g = Math.max(0, Math.min(255, Math.round(rgb[1])))
  const b = Math.max(0, Math.min(255, Math.round(rgb[2])))
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)
}

function esMixRgb(a, b, t) {
  const k = esClamp01(t)
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ]
}

export function esMixHex(hexA, hexB, t) {
  return esRgbToHex(esMixRgb(esParseHexRgb(hexA), esParseHexRgb(hexB), t))
}

export function esGlowPaletteFromRgb(rgbStr) {
  const norm = normalizeGlow(rgbStr)
  const base = norm.split(',').map((s) => parseInt(s.trim(), 10) || 0)
  const start = esMixRgb(base, [255, 255, 255], 0.34)
  const mid = base
  const end = esMixRgb(base, [18, 16, 36], 0.42)
  const textDarkStart = esMixRgb(base, [255, 255, 255], 0.42)
  const textDarkEnd = esMixRgb(base, [255, 255, 255], 0.56)
  const textLightStart = esMixRgb(base, [12, 14, 24], 0.08)
  const textLightEnd = esMixRgb(base, [12, 14, 24], 0.24)
  return {
    startHex: esRgbToHex(start),
    midHex: esRgbToHex(mid),
    endHex: esRgbToHex(end),
    textDarkStartHex: esRgbToHex(textDarkStart),
    textDarkEndHex: esRgbToHex(textDarkEnd),
    textLightStartHex: esRgbToHex(textLightStart),
    textLightEndHex: esRgbToHex(textLightEnd),
    glowRgb: norm,
  }
}

export function esFillColorFor(pct, startOverride = 0, endOverride = 0.5, theme = 'codex', glowRgb = '') {
  const p = esClamp01(pct)
  const start = typeof startOverride === 'number' && Number.isFinite(startOverride) ? startOverride : 0
  const end = typeof endOverride === 'number' && Number.isFinite(endOverride) ? endOverride : 0.5
  let cStart = '#4d93f8'
  let cMid = '#9333ea'
  let cEnd = '#4c1d95'
  if (theme === 'claude') {
    cStart = '#71717a'
    cMid = '#a78bfa'
    cEnd = '#704ea2'
  } else if (theme === 'glow') {
    const pal = esGlowPaletteFromRgb(glowRgb)
    cStart = pal.startHex
    cMid = pal.midHex
    cEnd = pal.endHex
  }
  if (p <= start + 1e-6) return cStart
  if (p <= end + 1e-6) return esMixHex(cStart, cMid, (p - start) / Math.max(1e-6, end - start))
  return esMixHex(cMid, cEnd, (p - end) / Math.max(1e-6, 1 - end))
}

export function esFillBackgroundFor(pct, startOverride = 0, endOverride = 0.5, theme = 'codex', glowRgb = '') {
  const p = esClamp01(pct)
  const start = typeof startOverride === 'number' && Number.isFinite(startOverride) ? startOverride : 0
  const end = typeof endOverride === 'number' && Number.isFinite(endOverride) ? endOverride : 0.5
  if (theme === 'claude') {
    if (p <= 0.05) return 'rgba(142, 118, 192, 0.15)'
    return 'linear-gradient(90deg, rgba(142, 118, 192, 0.25) 0%, ' + esFillColorFor(p, start, end, 'claude') + ' 100%)'
  }
  let cStart = '#4d93f8'
  let cMid = '#9333ea'
  if (theme === 'glow') {
    const pal = esGlowPaletteFromRgb(glowRgb)
    cStart = pal.startHex
    cMid = pal.midHex
  }
  if (p <= start + 1e-6) return cStart
  const endColor = esFillColorFor(p, start, end, theme, glowRgb)
  if (p <= end + 1e-6) {
    const stopBlue = start > 0 ? Math.round((start / p) * 100) : 0
    return stopBlue <= 0
      ? 'linear-gradient(90deg, ' + cStart + ' 0%, ' + endColor + ' 100%)'
      : 'linear-gradient(90deg, ' + cStart + ' 0%, ' + cStart + ' ' + stopBlue + '%, ' + endColor + ' 100%)'
  }
  const stopStart = start > 0 ? Math.round((start / p) * 100) : 0
  const stopMid = Math.round((end / p) * 100)
  return stopStart <= 0
    ? 'linear-gradient(90deg, ' + cStart + ' 0%, ' + cMid + ' ' + stopMid + '%, ' + endColor + ' 100%)'
    : 'linear-gradient(90deg, ' + cStart + ' 0%, ' + cStart + ' ' + stopStart + '%, ' + cMid + ' ' + stopMid + '%, ' + endColor + ' 100%)'
}

export function esValueColorFor(level, index, count, isMax, hasNeutralFirst, theme = 'codex', glowRgb = '', isDark = true) {
  if (!level || esIsOffLevel(level) || esIsAutoLevel(level) || esIsProviderDefaultLevel(level)) return ''
  const n = Number(count) || 0
  if (n <= 1) return ''
  const idx = typeof index === 'number' && index >= 0 ? index : 0
  const firstActive = hasNeutralFirst ? 1 : 0
  const denom = Math.max(1, n - 1 - firstActive)
  const ratio = esClamp01((idx - firstActive) / denom)

  if (theme === 'claude') {
    if (isMax || idx === n - 1) return isDark ? '#c4b5fd' : '#7c3aed'
    if (idx <= firstActive) return isDark ? '#94a3b8' : '#64748b'
    return esMixHex(isDark ? '#94a3b8' : '#64748b', isDark ? '#c4b5fd' : '#7c3aed', ratio)
  }
  if (theme === 'glow') {
    const pal = esGlowPaletteFromRgb(glowRgb)
    return esMixHex(
      isDark ? pal.textDarkStartHex : pal.textLightStartHex,
      isDark ? pal.textDarkEndHex : pal.textLightEndHex,
      ratio,
    )
  }
  const lo = isDark ? '#4d93f8' : '#2563eb'
  const hi = isDark ? '#8b5cf6' : '#7c3aed'
  if (isMax || idx === n - 1) return hi
  if (idx <= firstActive) return lo
  return esMixHex(lo, hi, ratio)
}

// ── Claude 6-row Pixel-Dither Canvas Engine ──

function esDitherHash01(a, b, c) {
  let h = (a | 0) * 374761393 + (b | 0) * 668265263 + (c | 0) * 1274126177
  h = (h ^ (h >>> 13)) * 1274126177
  h = h ^ (h >>> 16)
  return ((h >>> 0) % 100000) / 100000
}

function esFillRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
  ctx.fill()
}

function esValueNoise(col, row, timeSec, speed, seed) {
  const tt = timeSec * speed + esDitherHash01(col, row, seed) * 17
  const step = Math.floor(tt)
  const f = tt - step
  const e = f * f * (3 - 2 * f)
  const a = esDitherHash01(col, row, (step % 997) + seed * 11)
  const b = esDitherHash01(col, row, ((step + 1) % 997) + seed * 11)
  return a + (b - a) * e
}

let esMergeCache = null
let esMergeCacheKey = ''

function esGetMergeMap(cols, rows) {
  const key = cols + 'x' + rows
  if (esMergeCache && esMergeCacheKey === key) return esMergeCache
  const map = new Uint8Array(cols * rows)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c
      if (map[i]) continue
      const h = esDitherHash01(c, r, 91)
      if (h < 0.02 && c + 1 < cols && r + 1 < rows && !map[i + 1] && !map[i + cols] && !map[i + cols + 1]) {
        map[i] = 1; map[i + 1] = 2; map[i + cols] = 2; map[i + cols + 1] = 2
      } else if (h < 0.06 && c + 1 < cols && !map[i + 1]) {
        map[i] = 3; map[i + 1] = 2
      } else if (h < 0.08 && r + 1 < rows && !map[i + cols]) {
        map[i] = 4; map[i + cols] = 2
      }
    }
  }
  esMergeCache = map
  esMergeCacheKey = key
  return map
}

const ES_CLAUDE_ROW_PARAMS = Array.from({ length: ES_CLAUDE_ROWS }, (_, row) => {
  const w1 = 3 + Math.floor(esDitherHash01(0, row, 47) * 5)
  const s1 = 5.0 + 10.0 * esDitherHash01(0, row, 43)
  const p1 = esDitherHash01(0, row, 53) * Math.PI * 2
  const w2 = 2 + Math.floor(esDitherHash01(0, row, 61) * 4)
  const s2 = s1 * (w2 / w1)
  const p2 = esDitherHash01(0, row, 71) * Math.PI * 2
  return { w1, s1, p1, w2, s2, p2 }
})

export function esPaintClaudeDither(ctx, w, h, dark, progress, timeSec, intensity) {
  if (!ctx) return
  const strength = typeof intensity === 'number' ? esClamp01(intensity) : 1
  ctx.clearRect(0, 0, w, h)
  if (strength <= 0 || w <= 0 || h <= 0) return

  const keepRatio = strength >= 1 ? 1 : 0.25 + 0.75 * strength
  const alphaMul = 0.45 + 0.55 * strength
  const k = 1 - esClamp01(progress)
  const s1 = esClamp01(k - 0.08)
  const s2 = Math.max(s1, esClamp01(k + 0.18))
  const wash = ctx.createLinearGradient(0, 0, w, 0)
  if (dark) {
    wash.addColorStop(0, 'rgba(112, 78, 162, 0)')
    wash.addColorStop(s1, 'rgba(112, 78, 162, 0)')
    wash.addColorStop(s2, 'rgba(118, 84, 169, 0.3)')
    wash.addColorStop(1, 'rgba(116, 84, 170, 0.75)')
  } else {
    wash.addColorStop(0, 'rgba(142, 118, 192, 0)')
    wash.addColorStop(s1, 'rgba(142, 118, 192, 0)')
    wash.addColorStop(s2, 'rgba(142, 118, 192, 0.45)')
    wash.addColorStop(1, 'rgba(142, 118, 192, 1)')
  }
  ctx.globalAlpha = strength
  ctx.fillStyle = wash
  ctx.fillRect(0, 0, w, h)

  const rows = ES_CLAUDE_ROWS
  const cell = h / rows > 0 ? h / rows : ES_CLAUDE_CELL
  const cols = Math.ceil(w / cell)
  const front = 1 - esClamp01(progress)
  const inv2Pi = 1 / (Math.PI * 2)
  const mergeMap = dark ? null : esGetMergeMap(cols, rows)

  for (let col = 0; col < cols; col++) {
    const x = col * cell
    const t = esClamp01(x / Math.max(1, w))
    const fade = esClamp01((t - 0.02) / 0.48)
    for (let row = 0; row < rows; row++) {
      if (keepRatio < 1 && esDitherHash01(col, row, 101) > keepRatio) continue
      const ramp = 0.92 + 0.08 * t
      const jitter = 0.25 + 0.75 * esDitherHash01(col, row, 7)
      const base = esClamp01(ramp * jitter) * alphaMul
      if (base < 0.05) continue
      const edgeJit = (esDitherHash01(col, row, 31) - 0.5) * 0.05
      if (t < front + edgeJit) continue
      const appear = (0.35 + 0.65 * esClamp01((t - front - edgeJit) / 0.04)) * (dark ? 1 : alphaMul)

      const rp = ES_CLAUDE_ROW_PARAMS[row]
      let u1 = (t * rp.w1 + (timeSec * rp.s1 + rp.p1) * inv2Pi) % 1
      if (u1 < 0) u1 += 1
      let u2 = (t * rp.w2 + (timeSec * rp.s2 + rp.p2) * inv2Pi) % 1
      if (u2 < 0) u2 += 1

      const p1 = Math.pow(1 - u1, 2.6 + 3.4 * esDitherHash01(col, row, 17))
      const p2 = Math.pow(1 - u2, 3.4)
      const pulse = Math.max(p1, p2 * (0.55 + 0.45 * esDitherHash01(col, row, 19))) * 0.85

      if (!dark) {
        const lt = esClamp01((t - 0.05) / 0.2)
        if (lt <= 0) continue
        const mv = mergeMap[row * cols + col]
        if (mv === 2 || esDitherHash01(col, row, 95) < 0.03) continue
        const wide = mv === 3 || mv === 1
        const tall = mv === 4 || mv === 1
        const y2 = row * cell
        const u = esDitherHash01(col, row, 93)
        let off = (u - 0.42) * (22 + 66 * t)
        if (off > 0) off *= 1.1
        const lr = Math.max(124, Math.min(240, Math.round(187 - 32 * t + off + 12 * pulse)))
        const lg = Math.max(100, Math.min(232, Math.round(184 - 46 * t + (off < 0 ? off : off * 1.05) + 12 * pulse)))
        const lb = Math.max(180, Math.min(252, Math.round(206 + 4 * t + (off < 0 ? off : off * 0.65) + 8 * pulse)))
        const lw = cell * (wide ? 2 : 1) * 0.88
        const lh = cell * (tall ? 2 : 1) * 0.88
        const flicker = esValueNoise(col, row, timeSec, 0.9, 83)
        const density = esClamp01((t - 0.12) / 0.35)
        const presence = density > 0.9 ? 1 : esClamp01((0.2 + 0.8 * density - flicker) / 0.2)
        if (presence <= 0.01) continue
        const lAlpha = esClamp01(lt * appear * presence * (0.7 + 0.3 * (1 - flicker)) * (0.85 + 0.15 * esDitherHash01(col, row, 29)))
        ctx.globalAlpha = lAlpha
        ctx.fillStyle = 'rgb(' + lr + ',' + lg + ',' + lb + ')'
        ctx.fillRect(x + 0.5, y2 + 0.5, lw, lh)
        let whiteAmt = esClamp01(pulse * (0.35 + 0.65 * t)) * (0.55 + 0.45 * esDitherHash01(col, row, 71))
        if (progress < 0.999) {
          whiteAmt = Math.max(whiteAmt, esClamp01(1 - (t - front) / 0.16) * (0.55 + 0.45 * esDitherHash01(col, row, 73)))
        }
        if (whiteAmt > 0.03) {
          ctx.globalAlpha = Math.min(1, (lAlpha / alphaMul) * (0.12 + 0.88 * whiteAmt))
          ctx.fillStyle = 'rgb(247, 243, 255)'
          const ins = lw * 0.14
          ctx.fillRect(x + 0.5 + ins, y2 + 0.5 + ins, lw - ins * 2, lh - ins * 2)
        }
        continue
      }

      const flick = esValueNoise(col, row, timeSec, 1.5, 5)
      const gap = 0.6 + 0.4 * esClamp01((flick - (1 - fade) * 0.5) / 0.3)
      const vis = esClamp01((t - 0.2) / 0.18)
      const ghost = 0.06 * esClamp01((flick - 0.5) / 0.5) * (1 - vis)
      const gridAlpha = esClamp01(base * (0.04 + 0.96 * vis + ghost) * gap * appear * 1.15 * (0.9 + 0.1 * esDitherHash01(col, row, 29)))
      if (gridAlpha < 0.008) continue
      const y = row * cell
      const size = cell * 0.72
      ctx.globalAlpha = Math.min(1, gridAlpha * 0.55)
      ctx.fillStyle = 'rgb(208,192,246)'
      ctx.fillRect(x + 0.5, y + 0.5, size, size)

      let whiteAmtDark = esClamp01(pulse * (0.35 + 0.65 * t)) * (0.55 + 0.45 * esDitherHash01(col, row, 71))
      if (progress < 0.999) {
        whiteAmtDark = Math.max(whiteAmtDark, esClamp01(1 - (t - front) / 0.16) * (0.55 + 0.45 * esDitherHash01(col, row, 73)))
      }
      if (whiteAmtDark > 0.03) {
        ctx.globalAlpha = Math.min(1, (gridAlpha / alphaMul) * (0.1 + 0.72 * whiteAmtDark))
        ctx.fillStyle = 'rgb(220, 204, 255)'
        ctx.fillRect(x + 0.5, y + 0.5, size, size)
      }
    }
  }
  ctx.globalAlpha = 1
}

// ── Provider ordering & case-insensitive ordered subsequence model search ──

export function esOrderModelProviders(groups) {
  if (!Array.isArray(groups)) return []
  const rank = (id) => (id === 'deepseek-account' ? 0 : id === 'deepseek-official' ? 1 : 2)
  return groups
    .map((g, idx) => ({ g, idx, r: rank(g && g.id) }))
    .sort((a, b) => a.r - b.r || a.idx - b.idx)
    .map((item) => item.g)
}

function esSubsequenceScore(haystackRaw, needleRaw) {
  const hay = String(haystackRaw || '').toLowerCase()
  const needle = String(needleRaw || '').toLowerCase()
  if (needle === '') return { ok: true, prefix: 1, score: 0 }
  if (hay === '') return { ok: false, prefix: 0, score: -1 }
  if (hay.startsWith(needle)) return { ok: true, prefix: 2, score: 1000 - hay.length }
  const subIdx = hay.indexOf(needle)
  if (subIdx >= 0) return { ok: true, prefix: 1, score: 600 - subIdx * 4 - hay.length }
  let hi = 0
  let score = 0
  let streak = 0
  for (let ni = 0; ni < needle.length; ni++) {
    const ch = needle[ni]
    const found = hay.indexOf(ch, hi)
    if (found < 0) return { ok: false, prefix: 0, score: -1 }
    if (found === hi) streak += 1
    else streak = 0
    const boundary = found === 0 || /[\s\-_/.:]/.test(hay[found - 1])
    score += 10 + streak * 6 + (boundary ? 8 : 0) - (found - hi)
    hi = found + 1
  }
  return { ok: true, prefix: 0, score }
}

export function esFilterModelGroups(groups, rawQuery) {
  const ordered = esOrderModelProviders(groups)
  const query = String(rawQuery || '').trim()
  if (query === '') return ordered.filter((g) => Array.isArray(g.models) && g.models.length > 0)

  const out = []
  for (const group of ordered) {
    if (!group || !Array.isArray(group.models) || group.models.length === 0) continue
    const scored = []
    for (let i = 0; i < group.models.length; i++) {
      const model = group.models[i]
      if (!model) continue
      const byName = esSubsequenceScore(model.name, query)
      const byId = esSubsequenceScore(model.id, query)
      const descMatch = typeof model.description === 'string' && model.description.toLowerCase().includes(query.toLowerCase())
      let best = null
      if (byName.ok && (!byId.ok || byName.prefix > byId.prefix || (byName.prefix === byId.prefix && byName.score >= byId.score))) {
        best = byName
      } else if (byId.ok) {
        best = byId
      } else if (descMatch) {
        best = { ok: true, prefix: -1, score: 0 }
      }
      if (best) scored.push({ model, idx: i, prefix: best.prefix, score: best.score })
    }
    if (scored.length === 0) continue
    scored.sort((a, b) => b.prefix - a.prefix || b.score - a.score || a.idx - b.idx)
    out.push({ ...group, models: scored.map((s) => s.model) })
  }
  return out
}
