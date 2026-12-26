import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  BAND_OFF_KEY,
  CARD_GLASS_KEY,
  CARD_STYLES,
  CARD_STYLE_KEY,
  CUSTOM_FONT_MONO_KEY,
  CUSTOM_FONT_SANS_KEY,
  DEFAULT_PREFS,
  EFFORT_MEMORY_KEY,
  EFFORT_MOTION_KEY,
  EFFORT_SHAKE_KEY,
  EFFORT_SHOW_OFF_KEY,
  EFFORT_THEME_KEY,
  EFFORT_TICKS_KEY,
  ENABLED_KEY,
  FONT_PRESETS,
  FONT_PRESET_KEY,
  GLOW_KEY,
  GLOW_PRESETS,
  LIGHT_RENDER_KEY,
  MODEL_PICKER_KEY,
  SMOOTH_CARET_KEY,
  STATS_MODE_KEY,
  WEIGHT_MAP_KEY,
  buildCustomFontStack,
  createPrefStore,
  glowToHex,
  hexToGlow,
  nextCardStyle,
  normalizeCardStyle,
  normalizeEffortMemory,
  normalizeEffortMotion,
  normalizeEffortTheme,
  normalizeEffortTicks,
  normalizeFontPreset,
  normalizeGlow,
  normalizeStatsMode,
  sanitizeFontInput,
} from '../src/runtime/prefs.js'
import { MESSAGES, resolveLocale, t } from '../src/runtime/i18n.js'

describe('prefs color helpers', () => {
  it('normalizes RGB triplets and clamps out-of-range channels', () => {
    assert.equal(normalizeGlow('72,100,193'), '72, 100, 193')
    assert.equal(normalizeGlow('999, -5, 12'), '255, 0, 12')
    assert.equal(normalizeGlow('bad'), GLOW_PRESETS[0].rgb)
  })

  it('converts between RGB triplet and hex symmetrically', () => {
    assert.equal(glowToHex('72, 100, 193'), '#4864c1')
    assert.equal(hexToGlow('#4864c1'), '72, 100, 193')
    assert.equal(hexToGlow('3894be'), '56, 148, 190')
    assert.equal(hexToGlow('invalid'), null)
  })
})

describe('prefs persistence & fallback', () => {
  it('reads existing legacy keys and persists updates', () => {
    const map = new Map([
      [GLOW_KEY, '62, 158, 120'],
      [CARD_GLASS_KEY, 'on'],
      [BAND_OFF_KEY, 'off'],
      ['dsh-illuminating-skin:search-art', 'legacy'],
      ['dsh-illuminating-skin:effort-wheel', 'on'],
      ['dsh-illuminating-skin:effort-seat-ring', 'on'],
      ['dsh-illuminating-skin:context-pulse', 'off'],
    ])
    const store = createPrefStore(() => ({
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
    }))
    assert.equal(store.readGlow(), '62, 158, 120')
    assert.equal(store.readCardGlass(), true)
    assert.equal(store.readCardStyle(), 'vellum')
    assert.equal(store.readHeaderBand(), false)

    store.saveGlow('196, 86, 110')
    store.saveCardGlass(false)
    store.saveHeaderBand(true)
    assert.equal(map.get(GLOW_KEY), '196, 86, 110')
    assert.equal(map.get(CARD_GLASS_KEY), 'off')
    assert.equal(map.get(CARD_STYLE_KEY), 'off')
    assert.equal(map.get(BAND_OFF_KEY), 'on')

    assert.deepEqual(CARD_STYLES, ['off', 'vellum', 'mist', 'edge'])
    assert.equal(normalizeCardStyle('on'), 'vellum')
    assert.equal(normalizeCardStyle('invalid'), 'off')
    assert.equal(nextCardStyle('off'), 'vellum')
    assert.equal(nextCardStyle('vellum'), 'mist')
    assert.equal(nextCardStyle('mist'), 'edge')
    assert.equal(nextCardStyle('edge'), 'off')

    store.saveCardStyle('mist')
    assert.equal(store.readCardStyle(), 'mist')
    assert.equal(store.readCardGlass(), true)
    assert.equal(map.get(CARD_STYLE_KEY), 'mist')
    assert.equal(map.get(CARD_GLASS_KEY), 'on')
    store.saveCardStyle('edge')
    assert.equal(store.getSnapshot().cardStyle, 'edge')
    map.set(CARD_STYLE_KEY, 'vellum')
    assert.equal(store.notifyExternalChange(CARD_STYLE_KEY), true)
    assert.equal(store.getSnapshot().cardStyle, 'vellum')

    store.purgeRetired()
    assert.equal(map.has('dsh-illuminating-skin:search-art'), false)
    assert.equal(map.has('dsh-illuminating-skin:effort-wheel'), false)
    assert.equal(map.has('dsh-illuminating-skin:effort-seat-ring'), false)
    assert.equal(map.has('dsh-illuminating-skin:context-pulse'), false)
  })

  it('falls back cleanly to session memory when localStorage throws', () => {
    const throwingStorage = {
      getItem() { throw new Error('SecurityError') },
      setItem() { throw new Error('QuotaExceededError') },
      removeItem() { throw new Error('SecurityError') },
    }
    const store = createPrefStore(() => throwingStorage)
    assert.equal(store.readGlow(), GLOW_PRESETS[0].rgb)
    assert.equal(store.readCardGlass(), false)
    assert.equal(store.readHeaderBand(), true)

    store.saveGlow('126, 92, 196')
    store.saveCardGlass(true)
    store.saveHeaderBand(false)
    assert.equal(store.readGlow(), '126, 92, 196')
    assert.equal(store.readCardGlass(), true)
    assert.equal(store.readHeaderBand(), false)
  })

  it('lets a failed write shadow old readable storage until the next successful write or external change', () => {
    let blocked = true
    const map = new Map([[ENABLED_KEY, 'on']])
    const store = createPrefStore(() => ({
      getItem: k => map.get(k) ?? null,
      setItem(k, v) { if (blocked) throw Error('quota'); map.set(k, v) },
      removeItem(k) { if (blocked) throw Error('quota'); map.delete(k) },
    }))
    const events = []
    store.subscribe((snap, key) => events.push([key, snap.enabled]))
    store.saveEnabled(false)
    assert.equal(store.readEnabled(), false)
    assert.equal(map.get(ENABLED_KEY), 'on')
    store.notifyExternalChange(ENABLED_KEY)
    assert.equal(store.readEnabled(), true)
    store.saveEnabled(false)
    store.saveGlow('1, 2, 3')
    map.clear()
    store.notifyExternalChange(null)
    assert.deepEqual(store.getSnapshot(), DEFAULT_PREFS)
    assert.deepEqual(events, [
      ['enabled', false], ['enabled', true], ['enabled', false], ['glow', false], ['storage', true],
    ])
    store.saveEnabled(false)
    blocked = false
    store.saveEnabled(false)
    assert.equal(map.get(ENABLED_KEY), 'off')
    map.delete(ENABLED_KEY)
    assert.equal(store.readEnabled(), true)
  })

  it('handles cross-window delete and batched writes even after a premature snapshot read', () => {
    const map = new Map()
    const store = createPrefStore(() => ({ getItem: k => map.get(k), setItem: (k, v) => map.set(k, v) }))
    store.saveGlow('1, 2, 3')
    const events = []
    store.subscribe((snap, key) => events.push({ snap, key }))
    map.delete(GLOW_KEY)
    map.set(STATS_MODE_KEY, 'icons')
    store.getSnapshot()
    store.notifyExternalChange(GLOW_KEY)
    store.notifyExternalChange(STATS_MODE_KEY)
    assert.deepEqual(events, [{ key: 'storage', snap: { ...DEFAULT_PREFS, statsMode: 'icons' } }])
  })

  it('provides reactive subscriptions, stable snapshots, new Stage 3 prefs, and resetDefaults', () => {
    const map = new Map()
    const store = createPrefStore(() => ({
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
    }))
    const s1 = store.getSnapshot()
    const s2 = store.getSnapshot()
    assert.strictEqual(s1, s2, 'unchanged getSnapshot must preserve object identity for useSyncExternalStore')
    assert.deepEqual(s1, DEFAULT_PREFS)
    assert.equal(normalizeStatsMode('invalid'), 'concise')
    assert.equal(normalizeStatsMode('icons'), 'icons')

    const events = []
    const unsub = store.subscribe((snap, key) => events.push({ snap, key }))
    store.saveEnabled(false)
    store.saveWeightMap(false)
    store.saveSmoothCaret(false)
    store.saveStatsMode('icons')
    store.saveStatsMode('icons') // idempotent: should not fire extra notification

    assert.equal(events.length, 4)
    assert.equal(map.get(ENABLED_KEY), 'off')
    assert.equal(map.get(WEIGHT_MAP_KEY), 'off')
    assert.equal(map.get(SMOOTH_CARET_KEY), 'off')
    assert.equal(map.get(STATS_MODE_KEY), 'icons')

    // Simulate cross-window storage mutation
    map.set(STATS_MODE_KEY, 'full')
    assert.equal(store.notifyExternalChange(STATS_MODE_KEY), true)
    assert.equal(store.getSnapshot().statsMode, 'full')
    assert.equal(store.notifyExternalChange('unrelated-key'), false)

    store.resetDefaults()
    assert.deepEqual(store.getSnapshot(), DEFAULT_PREFS)
    unsub()
  })

  it('persists, normalizes, syncs, and resets all model picker & effort slider prefs', () => {
    const map = new Map()
    const store = createPrefStore(() => ({
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
    }))
    assert.equal(normalizeEffortTheme('bad'), 'glow')
    assert.equal(normalizeEffortTheme('glow'), 'glow')
    assert.equal(normalizeEffortMotion('bad'), 'full')
    assert.equal(normalizeEffortMotion('fast'), 'fast')
    assert.equal(normalizeEffortTicks('bad'), 'highlight')
    assert.equal(normalizeEffortTicks('hidden'), 'hidden')
    assert.equal(normalizeEffortMemory('bad'), 'per-model')
    assert.equal(normalizeEffortMemory('carry'), 'carry')

    store.saveLightRender(true)
    store.saveNativeComposer(true)
    store.saveFontPreset('custom')
    store.saveCustomFontSans('Inter, 霞鹜文楷; body{display:none}')
    store.saveCustomFontMono('JetBrains Mono')
    store.saveModelPicker(false)
    store.saveEffortTheme('glow')
    store.saveEffortMotion('fast')
    store.saveEffortTicks('dim')
    store.saveEffortMemory('carry')
    store.saveEffortShake(false)
    store.saveEffortShowOff(true)
    store.saveEffortForceTakeover(true)
    store.saveNickname('  ExTetragon \t ')
    store.saveHomeGuide(false)
    store.saveHomeGreetingMode('fixed')
    store.saveHomeScope('workspace')
    store.saveHomeBookFun(false)

    assert.equal(map.get(LIGHT_RENDER_KEY), 'on')
    assert.equal(map.get(FONT_PRESET_KEY), 'custom')
    assert.equal(map.get(CUSTOM_FONT_SANS_KEY), 'Inter, 霞鹜文楷 body display:none')
    assert.equal(map.get(CUSTOM_FONT_MONO_KEY), 'JetBrains Mono')
    assert.deepEqual(FONT_PRESETS, ['google-sans', 'host', 'system', 'custom'])
    assert.equal(normalizeFontPreset('bad'), 'google-sans')
    assert.equal(normalizeFontPreset('host'), 'host')
    assert.equal(sanitizeFontInput('  "LXGW WenKai" /* comment */ ; {} '), '"LXGW WenKai"')
    assert.match(buildCustomFontStack('Inter, 霞鹜文楷', 'sans'), /^"Inter", "霞鹜文楷", -apple-system/)
    assert.equal(buildCustomFontStack('Georgia, serif', 'sans'), '"Georgia", serif')
    assert.match(buildCustomFontStack('JetBrains Mono', 'mono'), /^"JetBrains Mono", "SF Mono"/)
    assert.equal(buildCustomFontStack('   ', 'sans'), '')
    assert.equal(map.get(MODEL_PICKER_KEY), 'off')
    assert.equal(map.get(EFFORT_THEME_KEY), 'glow')
    assert.equal(map.get(EFFORT_MOTION_KEY), 'fast')
    assert.equal(map.get(EFFORT_TICKS_KEY), 'dim')
    assert.equal(map.get(EFFORT_MEMORY_KEY), 'carry')
    assert.equal(map.get(EFFORT_SHAKE_KEY), 'off')
    assert.equal(map.get(EFFORT_SHOW_OFF_KEY), 'on')

    const snap = store.getSnapshot()
    assert.equal(snap.lightRender, true)
    assert.equal(snap.nativeComposer, true)
    assert.equal(snap.fontPreset, 'custom')
    assert.equal(snap.customFontSans, 'Inter, 霞鹜文楷 body display:none')
    assert.equal(snap.customFontMono, 'JetBrains Mono')
    assert.equal(snap.modelPicker, false)
    assert.equal(snap.effortTheme, 'glow')
    assert.equal(snap.effortMotion, 'fast')
    assert.equal(snap.effortTicks, 'dim')
    assert.equal(snap.effortMemory, 'carry')
    assert.equal(snap.effortShake, false)
    assert.equal(snap.effortShowOff, true)
    assert.equal(snap.effortForceTakeover, true)
    assert.equal(snap.nickname, 'ExTetragon')
    assert.equal(snap.homeGuide, false)
    assert.equal(snap.homeGreetingMode, 'fixed')
    assert.equal(snap.homeScope, 'workspace')
    assert.equal(snap.homeBookFun, false)

    store.resetDefaults()
    assert.deepEqual(store.getSnapshot(), DEFAULT_PREFS)
  })
})

describe('i18n locale resolution', () => {
  it('maps en* tags to English and defaults to Chinese', () => {
    assert.equal(resolveLocale('en'), 'en')
    assert.equal(resolveLocale('en-US'), 'en')
    assert.equal(resolveLocale('EN_GB'), 'en')
    assert.equal(resolveLocale('zh-CN'), 'zh')
    assert.equal(resolveLocale(''), 'zh')
    assert.equal(resolveLocale(null), 'zh')
  })

  it('keeps zh and en dictionaries 100% key-aligned', () => {
    const zhKeys = Object.keys(MESSAGES.zh).sort()
    const enKeys = Object.keys(MESSAGES.en).sort()
    assert.deepEqual(enKeys, zhKeys)
    assert.equal(t('appearance', 'zh-CN'), '外观')
    assert.equal(t('appearance', 'en-US'), 'Appearance')
  })
})
