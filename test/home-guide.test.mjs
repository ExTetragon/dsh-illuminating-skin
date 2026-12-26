import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import {
  createHomeGuideController,
  hgAssignModelColors,
  hgBuildClientFallback,
  hgFormatPeakHour,
  hgPickGreeting,
  hgSelectAxisLabels,
} from '../src/runtime/home-guide.js'
import { createPrefStore } from '../src/runtime/prefs.js'

function atHour(h) {
  return new Date(2026, 11, 26, h, 30, 0, 0)
}

describe('home-guide greetings, formatting & chart helpers', () => {
  it('picks bilingual greetings across all 5 time bands, fixed, native, and name-free fallback', () => {
    assert.equal(hgPickGreeting('native', 'zh', 'ExTetragon', atHour(9), 0), null)
    assert.equal(hgPickGreeting('fixed', 'en', 'ExTetragon', atHour(9), 0), "What's up next, ExTetragon?")
    assert.equal(hgPickGreeting('fixed', 'zh', 'ExTetragon', atHour(9), 0), '接下来做什么，ExTetragon？')
    assert.equal(hgPickGreeting('fixed', 'en', '', atHour(9), 0), "What's up next?")
    assert.equal(hgPickGreeting('fixed', 'zh', '', atHour(9), 0), '接下来做什么？')

    // All 5 bands in Chinese with name
    assert.match(hgPickGreeting('time', 'zh', 'ExTetragon', atHour(8), 0), /早上好，ExTetragon/)
    assert.match(hgPickGreeting('time', 'zh', 'ExTetragon', atHour(12), 0), /中午好，ExTetragon/)
    assert.match(hgPickGreeting('time', 'zh', 'ExTetragon', atHour(15), 0), /下午好，ExTetragon/)
    assert.match(hgPickGreeting('time', 'zh', 'ExTetragon', atHour(20), 0), /晚上好，ExTetragon/)
    assert.match(hgPickGreeting('time', 'zh', 'ExTetragon', atHour(2), 0), /夜深了，ExTetragon/)

    // English bands & name-free fallback (never emits "User")
    assert.equal(hgPickGreeting('time', 'en', 'ExTetragon', atHour(8), 0), 'Good morning, ExTetragon.')
    assert.equal(hgPickGreeting('time', 'en', '', atHour(8), 0), 'Good morning.')
    assert.equal(hgPickGreeting('time', 'en', '', atHour(2), 0), 'Still up?')
    assert.ok(!hgPickGreeting('time', 'zh', '', atHour(15), 0).includes('{name}'))
  })

  it('formats peak hours, assigns unique model colors with top model on accent slot 0, and spaces axis labels', () => {
    assert.equal(hgFormatPeakHour(0, 'zh'), '上午 12 点')
    assert.equal(hgFormatPeakHour(12, 'zh'), '下午 12 点')
    assert.equal(hgFormatPeakHour(15, 'en'), '3 PM')
    assert.equal(hgFormatPeakHour(null, 'zh'), '—')

    const colors = hgAssignModelColors(['top-model', 'm-a', 'm-b', 'm-c', 'm-d', 'm-e', 'm-f', 'm-g'])
    assert.equal(colors['top-model'], 0)
    assert.equal(new Set(Object.values(colors)).size, 8)

    const labels = hgSelectAxisLabels(30, 300, 60)
    assert.ok(labels.length >= 1 && labels.length <= 6)
    assert.equal(labels[labels.length - 1], 29)

    // Wide spacing for Chinese dates keeps final right-aligned tick clear of penultimate tick
    const zhLabels = hgSelectAxisLabels(22, 422, 88)
    assert.equal(zhLabels[zhLabels.length - 1], 21)
    assert.ok(zhLabels.length <= 5)
    assert.ok(zhLabels[zhLabels.length - 1] - zhLabels[zhLabels.length - 2] >= 5)
  })

  it('builds client fallback summary excluding blank, subagent, and side sessions', () => {
    const fb = hgBuildClientFallback({
      byId: {
        s1: {
          origin: 'user',
          updatedAt: atHour(10).getTime(),
          projections: {
            values: {
              sessionListMetadata: { blank: false, lastPromptAt: atHour(10).getTime() },
              tokenUsage: { uncachedInputTokens: 1000, outputTokens: 200, cacheReadTokens: 300, cacheWriteTokens: 0 },
              modelSelection: { lastUsed: { model: 'deepseek-flash' } },
            },
          },
        },
        sBlank: {
          origin: 'user',
          projections: { values: { sessionListMetadata: { blank: true } } },
        },
        sSub: {
          origin: 'subagent',
          projections: { values: { tokenUsage: { uncachedInputTokens: 99999 } } },
        },
      },
    })
    assert.equal(fb.entries.length, 1)
    assert.equal(fb.entries[0].tokens, 1500)
    assert.equal(fb.entries[0].model, 'deepseek-flash')
    assert.equal(fb.days.length, 1)
  })
})

describe('home-guide DOM headline & bottom-left account nickname sync', () => {
  it('patches Text nodes in place, skips signed-out button, and restores cleanly on clear or unmount', () => {
    const attrs = new Map()
    const bodyAttrs = new Map([['data-is-mode', 'standalone']])
    const makeText = (str) => ({ nodeType: 3, data: str, isConnected: true })

    const signedInText = makeText('138******82')
    const signedInLabel = { childNodes: [signedInText] }
    const signedInBtn = {
      getAttribute: (k) => (k === 'data-signed-out' ? 'false' : null),
      querySelector: (s) => (s.includes('_label') ? signedInLabel : null),
    }

    const signedOutText = makeText('更多')
    const signedOutLabel = { childNodes: [signedOutText] }
    const signedOutBtn = {
      getAttribute: (k) => (k === 'data-signed-out' ? 'true' : null),
      querySelector: (s) => (s.includes('_label') ? signedOutLabel : null),
    }

    const heroTitleText = makeText('DeepSeek Harness')
    const heroTitleSpan = {
      getAttribute: () => '',
      childNodes: [heroTitleText],
    }
    const heroGroup = { children: [heroTitleSpan] }
    const heroContent = {
      getAttribute: () => null,
      closest: () => null,
      querySelectorAll: (s) => (s.includes('_titleGroup') ? [heroGroup] : []),
      querySelector: () => null,
    }

    const prevDoc = globalThis.document
    const prevWin = globalThis.window
    globalThis.document = {
      hidden: false,
      documentElement: {
        lang: 'zh-CN',
        hasAttribute: (k) => attrs.has(k),
        setAttribute: (k, v) => attrs.set(k, v),
        removeAttribute: (k) => attrs.delete(k),
      },
      body: {
        getAttribute: (k) => bodyAttrs.get(k) ?? null,
      },
      querySelectorAll(sel) {
        if (sel.includes('_settingsArea')) return [signedInBtn, signedOutBtn]
        if (sel.includes('data-phase="hero"')) return [heroContent]
        return []
      },
    }
    globalThis.window = {
      addEventListener() {},
      removeEventListener() {},
    }

    try {
      const storeMap = new Map()
      const prefStore = createPrefStore(() => ({
        getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
        setItem: (k, v) => storeMap.set(k, v),
        removeItem: (k) => storeMap.delete(k),
      }))
      prefStore.saveNickname('ExTetragon')
      prefStore.saveHomeGreetingMode('fixed')

      const bus = { subscribe: () => () => {} }
      const ctrl = createHomeGuideController({ React: null, ReactDOM: null, ctx: null, bus, prefStore })
      const unmount = ctrl.mount()

      // Signed-in account label becomes nickname; signed-out stays untouched; hero title updated
      assert.equal(signedInText.data, 'ExTetragon')
      assert.equal(signedOutText.data, '更多')
      assert.equal(heroTitleText.data, '接下来做什么，ExTetragon？')
      assert.equal(attrs.get('data-is-home-guide'), 'on')

      // Clearing nickname restores original masked account name immediately
      prefStore.saveNickname('')
      assert.equal(signedInText.data, '138******82')
      assert.equal(heroTitleText.data, '接下来做什么？')

      // Re-setting nickname and unmounting restores everything cleanly
      prefStore.saveNickname('WhaleDev')
      assert.equal(signedInText.data, 'WhaleDev')
      unmount()
      assert.equal(signedInText.data, '138******82')
      assert.equal(heroTitleText.data, 'DeepSeek Harness')
      assert.equal(attrs.has('data-is-home-guide'), false)
    } finally {
      globalThis.document = prevDoc
      globalThis.window = prevWin
    }
  })

  it('overrides display:contents on conversation.composer.bar so the hero composer stays at order:4 below the guide', () => {
    const cssPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'css', '48-home-guide.css')
    const css = readFileSync(cssPath, 'utf8')
    assert.match(
      css,
      /\[class\*="_composerHero"\]\s*>\s*:is\(\[data-slot="conversation\.composer\.bar"\],\[data-composer-card\],:has\(\[data-composer-card\]\)\)\{display:flex!important;flex-direction:column!important;width:100%!important;order:4!important;flex:none!important\}/,
    )
  })
})
