import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createPrefStore } from '../src/runtime/prefs.js'
import { createSettingsComponents, isSettingsMenuItem, registerSettingsSection } from '../src/runtime/settings-page.js'

function createMockReact() {
  const states = []
  let cursor = 0
  return {
    reset: () => { cursor = 0 },
    createElement: (type, props, ...children) => ({
      type,
      props: props || {},
      children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false),
    }),
    useSyncExternalStore: (_sub, getSnap) => getSnap(),
    useState: (init) => {
      const idx = cursor++
      if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init
      return [states[idx], (next) => { states[idx] = typeof next === 'function' ? next(states[idx]) : next }]
    },
    useEffect: () => {},
  }
}

function collectNodes(tree, predicate, out = []) {
  if (!tree || typeof tree !== 'object') return out
  if (predicate(tree)) out.push(tree)
  if (Array.isArray(tree.children)) {
    for (const c of tree.children) collectNodes(c, predicate, out)
  }
  return out
}

function textContent(tree) {
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree)
  if (!tree || typeof tree !== 'object') return ''
  return (tree.children || []).map(textContent).join(' ')
}

describe('settings-page registration and rendering', () => {
  it('degrades gracefully to unavailable link when React or ctx.inject is absent', () => {
    const link = registerSettingsSection({ React: null, UIPrimitives: null, ctx: {} })
    assert.equal(link.isAvailable(), false)
    link.dispose()
  })

  it('registers settings.section (order 32) and settings.section.icon via optional slots injection', () => {
    const React = createMockReact()
    const registered = []
    const disposers = []
    const ctx = {
      theme: { getTheme: () => ({ preference: 'dark' }), setTheme: () => {} },
      inject: (deps, fn) => {
        assert.deepEqual(deps, ['slots'])
        const cleanup = fn({
          slots: {
            inject: (_slotName, cb) => {
              const off = cb()
              return () => { if (typeof off === 'function') off() }
            },
            register: (opts, comp) => {
              registered.push({ opts, comp })
              return () => { registered.push({ unregistered: opts.name }) }
            },
          },
        })
        if (typeof cleanup === 'function') disposers.push(cleanup)
      },
    }
    const link = registerSettingsSection({
      React,
      UIPrimitives: { IconSparkleRegular: () => 'sparkle-icon' },
      ctx,
      prefStore: createPrefStore(() => null),
      sessionBridge: { subscribeSource: () => () => {}, getSource: () => 'live' },
      caretCtrl: { subscribeCompat: () => () => {}, getCompatSnapshot: () => ({ status: 'ok' }), probeNow: () => {} },
      pluginVersion: '0.6.0',
    })
    assert.equal(link.isAvailable(), true)
    assert.equal(registered.length, 2)
    assert.equal(registered[0].opts.name, 'settings.section')
    assert.equal(registered[0].opts.id, 'illuminating-skin')
    assert.equal(registered[0].opts.order, 32)
    assert.equal(registered[0].opts.label(), 'Illuminating Skin')
    assert.equal(registered[1].opts.name, 'settings.section.icon')

    // Dispose unregisters cleanly and updates availability
    for (const d of disposers) d()
    assert.equal(link.isAvailable(), false)
    link.dispose()
  })

  it('renders version, live stats badge, and wires switches / segmented controls to prefStore', () => {
    const React = createMockReact()
    const store = createPrefStore(() => null)
    let themeSet = null
    const ctx = {
      theme: { getTheme: () => ({ preference: 'dark' }), setTheme: (v) => { themeSet = v } },
    }
    const { IlluminatingSettingsPage, IlluminatingSectionIcon } = createSettingsComponents({
      React,
      UIPrimitives: null,
      ctx,
      prefStore: store,
      sessionBridge: { subscribeSource: () => () => {}, getSource: () => 'live' },
      caretCtrl: { subscribeCompat: () => () => {}, getCompatSnapshot: () => ({ status: 'ok' }), probeNow: () => {} },
      pluginVersion: '0.6.0',
    })

    // Icon fallback renders <svg><use href="#dsw-icon-sparkle-regular" /></svg>
    const iconTree = IlluminatingSectionIcon()
    assert.equal(iconTree.type, 'svg')
    assert.equal(iconTree.children[0].props.href, '#dsw-icon-sparkle-regular')

    React.reset()
    const tree = IlluminatingSettingsPage()
    const allText = textContent(tree)
    assert.ok(allText.includes('v0.6.0'))
    assert.ok(allText.includes('uiSession 实时投影'))

    // Master switch toggles enabled
    const switches = collectNodes(tree, (n) => n.props && n.props.role === 'switch')
    assert.equal(switches.length, 5) // enabled, cardGlass, headerBand, weightMap, smoothCaret
    switches[0].props.onClick()
    assert.equal(store.readEnabled(), false)
    React.reset()
    const disabled = textContent(IlluminatingSettingsPage())
    assert.ok(disabled.includes('已暂停'))
    assert.ok(!disabled.includes('生效中'))
    store.saveEnabled(true)
    store.saveStatsMode('full')
    React.reset()
    assert.ok(textContent(IlluminatingSettingsPage()).includes('宿主原生显示'))

    // Smooth caret switch toggles smoothCaret
    switches[4].props.onClick()
    assert.equal(store.readSmoothCaret(), false)

    // Segmented button for statsMode switches to 'icons'
    const segButtons = collectNodes(tree, (n) => n.props && n.props.className === 'is-settings__segBtn')
    const iconsBtn = segButtons.find((b) => textContent(b).trim() === '仅图标')
    assert.ok(iconsBtn)
    iconsBtn.props.onClick()
    assert.equal(store.readStatsMode(), 'icons')

    // Theme button updates host theme service
    const lightBtn = segButtons.find((b) => textContent(b).trim() === '浅色')
    assert.ok(lightBtn)
    lightBtn.props.onClick()
    assert.equal(themeSet, 'light')
  })

  it('recognizes all eight account locales even with an icon pack installed', () => {
    for (const textContent of ['设置', 'Settings', '設定', 'Configuración', 'Paramètres', 'Einstellungen', 'Настройки', 'Configurações']) {
      assert.ok(isSettingsMenuItem({ textContent }))
      assert.ok(isSettingsMenuItem({ querySelector: sel => sel === '.bt-menu-label' ? { textContent } : null }))
    }
    assert.ok(isSettingsMenuItem({ querySelector: sel => sel.includes('dsw-icon-settings-outline-regular') ? {} : null }))
    assert.equal(isSettingsMenuItem({ textContent: 'Settings for workspace' }), false)
  })

  it('matches DSH and DS-Bot Settings menu items even with shortcut hints like "Ctrl + ,"', () => {
    // DS-Bot .bt-account-menu item: <span class="bt-menu-label">设置</span><span class="bt-menu-hint">Ctrl + ,</span>
    const btSettings = {
      textContent: '设置Ctrl + ,',
      querySelector: (s) => (s === '.bt-menu-label' ? { textContent: '设置' } : null),
    }
    const btFeedback = {
      textContent: '意见反馈',
      querySelector: (s) => (s === '.bt-menu-label' ? { textContent: '意见反馈' } : null),
    }
    const dshShortcut = { textContent: '设置 Ctrl + ,' }
    const macShortcut = { textContent: 'Settings ⌘,' }
    const plain = { textContent: 'Settings' }
    const unrelated = { textContent: '外观设置' }

    assert.equal(isSettingsMenuItem(btSettings), true)
    assert.equal(isSettingsMenuItem(btFeedback), false)
    assert.equal(isSettingsMenuItem(dshShortcut), true)
    assert.equal(isSettingsMenuItem(macShortcut), true)
    assert.equal(isSettingsMenuItem(plain), true)
    assert.equal(isSettingsMenuItem(unrelated), false)
  })
})
