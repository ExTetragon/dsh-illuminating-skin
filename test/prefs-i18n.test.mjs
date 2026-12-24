import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  BAND_OFF_KEY,
  CARD_GLASS_KEY,
  GLOW_KEY,
  GLOW_PRESETS,
  createPrefStore,
  glowToHex,
  hexToGlow,
  normalizeGlow,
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
    ])
    const store = createPrefStore(() => ({
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
    }))
    assert.equal(store.readGlow(), '62, 158, 120')
    assert.equal(store.readCardGlass(), true)
    assert.equal(store.readHeaderBand(), false)

    store.saveGlow('196, 86, 110')
    store.saveCardGlass(false)
    store.saveHeaderBand(true)
    assert.equal(map.get(GLOW_KEY), '196, 86, 110')
    assert.equal(map.get(CARD_GLASS_KEY), 'off')
    assert.equal(map.get(BAND_OFF_KEY), 'on')

    store.purgeRetired()
    assert.equal(map.has('dsh-illuminating-skin:search-art'), false)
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
