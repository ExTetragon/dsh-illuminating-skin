import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  DSBOT_WINDOW_TITLE,
  DSH_PRODUCT_TITLE,
  formatNativeWindowTitle,
  mountWindowTitle,
  resolveNativeWindowTitle,
} from '../src/runtime/window-title.js'

function createFakeDom(initialTitle = DSH_PRODUCT_TITLE) {
  const listeners = new WeakMap()

  class FakeObserver {
    constructor(cb) {
      this._cb = cb
      this._target = null
    }
    observe(target) {
      this._target = target
      let set = listeners.get(target)
      if (!set) {
        set = new Set()
        listeners.set(target, set)
      }
      set.add(this)
    }
    disconnect() {
      if (this._target) {
        const set = listeners.get(this._target)
        if (set) set.delete(this)
        this._target = null
      }
    }
  }

  function fireMutations(el) {
    const set = listeners.get(el)
    if (!set) return
    for (const obs of [...set]) obs._cb([{ target: el }])
  }

  function makeTitleEl(text = '') {
    let content = text
    const el = {
      tagName: 'TITLE',
      get textContent() { return content },
      set textContent(v) {
        const next = String(v)
        if (next === content) return
        content = next
        fireMutations(el)
      },
      replaceWith(nextEl) {
        const idx = headChildren.indexOf(el)
        if (idx >= 0) headChildren[idx] = nextEl
      },
    }
    return el
  }

  const headChildren = [makeTitleEl(initialTitle)]
  let modeAttr = 'standalone'
  let globalPanel = false
  let crumbText = ''
  const htmlAttrs = new Set()

  const doc = {
    head: {
      querySelector(sel) {
        if (sel === 'title') return headChildren.find((n) => n.tagName === 'TITLE') ?? null
        return null
      },
      appendChild(el) { headChildren.push(el) },
      insertBefore(el, ref) {
        const idx = headChildren.indexOf(ref)
        if (idx >= 0) headChildren.splice(idx, 0, el)
        else headChildren.push(el)
      },
      removeChild(el) {
        const idx = headChildren.indexOf(el)
        if (idx >= 0) headChildren.splice(idx, 1)
      },
    },
    documentElement: {
      hasAttribute(k) { return htmlAttrs.has(k) },
    },
    body: {
      getAttribute(k) { return k === 'data-is-mode' ? modeAttr : null },
    },
    createElement(tag) {
      if (tag.toLowerCase() === 'title') return makeTitleEl('')
      return { tagName: tag.toUpperCase() }
    },
    querySelector(sel) {
      if (sel === '[data-global-panel]') return globalPanel ? {} : null
      if (sel === '[data-slot="conversation.header"] [class*="_crumbCurrent"]') {
        return crumbText ? { textContent: crumbText } : null
      }
      if (sel === '.bt-leftcol, .bt-head') return modeAttr === 'bot' ? {} : null
      return null
    },
    get title() {
      const el = headChildren.find((n) => n.tagName === 'TITLE')
      return el ? el.textContent : ''
    },
    set title(v) {
      let el = headChildren.find((n) => n.tagName === 'TITLE')
      if (!el) {
        el = makeTitleEl('')
        headChildren.push(el)
      }
      el.textContent = String(v)
    },
  }

  return {
    doc,
    FakeObserver,
    setMode(m) { modeAttr = m },
    setGlobalPanel(on) { globalPanel = on },
    setCrumb(t) { crumbText = t },
    setHtmlAttr(k, on) { if (on) htmlAttrs.add(k); else htmlAttrs.delete(k) },
    currentTitleEl() { return headChildren.find((n) => n.tagName === 'TITLE') ?? null },
  }
}

function createFakeBus() {
  const subs = []
  return {
    subscribe(_channels, fn) {
      subs.push(fn)
      return () => {
        const idx = subs.indexOf(fn)
        if (idx >= 0) subs.splice(idx, 1)
      }
    },
    emit() {
      for (const fn of [...subs]) fn()
    },
  }
}

function createFakeStore(initial) {
  let value = initial
  const subs = new Set()
  return {
    getSnapshot() { return value },
    subscribe(fn) {
      subs.add(fn)
      return () => subs.delete(fn)
    },
    set(next) {
      value = next
      for (const fn of [...subs]) fn()
    },
  }
}

describe('window-title native formatting & resolution', () => {
  it('formats session title with DSH product suffix and falls back to product title', () => {
    assert.equal(formatNativeWindowTitle('DSH 插件'), 'DSH 插件 — DeepSeek Harness')
    assert.equal(formatNativeWindowTitle('  '), DSH_PRODUCT_TITLE)
    assert.equal(formatNativeWindowTitle(null), DSH_PRODUCT_TITLE)
  })

  it('resolves exact native DSH title from sessions, layout panelInfo, and DOM fallback', () => {
    const sessions = {
      list: createFakeStore({
        byId: {
          s1: { id: 's1', title: 'DSH 插件', retainedBy: { mainView: 1 } },
        },
      }),
    }
    const layout = { panelInfo: createFakeStore({ activePanelId: null }) }
    assert.equal(resolveNativeWindowTitle({ sessions, layout }), 'DSH 插件 — DeepSeek Harness')

    layout.panelInfo.set({ activePanelId: 'plugins' })
    assert.equal(resolveNativeWindowTitle({ sessions, layout }), DSH_PRODUCT_TITLE)

    layout.panelInfo.set({ activePanelId: null })
    sessions.list.set({ byId: {} })
    assert.equal(resolveNativeWindowTitle({ sessions, layout }), DSH_PRODUCT_TITLE)
  })
})

describe('mountWindowTitle DS-Bot hijack recovery', () => {
  it('detaches DS-Bot observer when mounted after DS-Bot in standalone mode and switches cleanly with Bot mode', () => {
    const env = createFakeDom(DSH_PRODUCT_TITLE)
    const bus = createFakeBus()
    const sessions = {
      list: createFakeStore({
        byId: {
          s1: { id: 's1', title: 'DSH 插件', retainedBy: { mainView: 1 } },
        },
      }),
    }
    const layout = { panelInfo: createFakeStore({ activePanelId: null }) }

    // Simulate DS-Bot installTitle() running first and locking the initial <title> node
    const dsBotObserver = new env.FakeObserver(() => {
      if (env.doc.title !== DSBOT_WINDOW_TITLE) env.doc.title = DSBOT_WINDOW_TITLE
    })
    const initialTitleEl = env.currentTitleEl()
    env.doc.title = DSBOT_WINDOW_TITLE
    dsBotObserver.observe(initialTitleEl)
    assert.equal(env.doc.title, DSBOT_WINDOW_TITLE)

    const ctx = {
      get(key) {
        if (key === 'sessions') return sessions
        if (key === 'layout') return layout
        return null
      },
    }
    const dispose = mountWindowTitle(ctx, bus, { doc: env.doc, Observer: env.FakeObserver })

    // Replacing <title> detaches DS-Bot's observer without ping-pong and restores DSH native title
    assert.notStrictEqual(env.currentTitleEl(), initialTitleEl)
    assert.equal(env.doc.title, 'DSH 插件 — DeepSeek Harness')

    // Native session switch updates window title cleanly
    sessions.list.set({
      byId: { s2: { id: 's2', title: '代码评审', retainedBy: { mainView: 1 } } },
    })
    assert.equal(env.doc.title, '代码评审 — DeepSeek Harness')

    // Global panel (e.g. Plugins) restores bare product title
    layout.panelInfo.set({ activePanelId: 'plugins' })
    assert.equal(env.doc.title, DSH_PRODUCT_TITLE)

    // Returning to conversation restores session title
    layout.panelInfo.set({ activePanelId: null })
    assert.equal(env.doc.title, '代码评审 — DeepSeek Harness')

    // Entering DS-Bot mode sets title to "DS Bot"
    env.setMode('bot')
    bus.emit()
    assert.equal(env.doc.title, DSBOT_WINDOW_TITLE)

    // Exiting DS-Bot back to Standalone immediately restores native DSH title
    env.setMode('standalone')
    bus.emit()
    assert.equal(env.doc.title, '代码评审 — DeepSeek Harness')

    dispose()
    dsBotObserver.disconnect()
  })

  it('recovers even if DS-Bot attaches after the skin is already mounted', () => {
    const env = createFakeDom('默认会话 — DeepSeek Harness')
    const bus = createFakeBus()
    env.setCrumb('默认会话')

    const dispose = mountWindowTitle(null, bus, { doc: env.doc, Observer: env.FakeObserver })
    const beforeEl = env.currentTitleEl()
    assert.equal(env.doc.title, '默认会话 — DeepSeek Harness')

    // DS-Bot loads late and overwrites <title> with "DS Bot" while in standalone mode
    const lateBotObs = new env.FakeObserver(() => {
      if (env.doc.title !== DSBOT_WINDOW_TITLE) env.doc.title = DSBOT_WINDOW_TITLE
    })
    lateBotObs.observe(beforeEl)
    env.doc.title = DSBOT_WINDOW_TITLE

    assert.notStrictEqual(env.currentTitleEl(), beforeEl)
    assert.equal(env.doc.title, '默认会话 — DeepSeek Harness')

    dispose()
    lateBotObs.disconnect()
  })

  it('leaves document.title untouched when DS-Bot is not installed', () => {
    const env = createFakeDom('自定义标题 — DeepSeek Harness')
    const bus = createFakeBus()
    const beforeEl = env.currentTitleEl()
    const dispose = mountWindowTitle(null, bus, { doc: env.doc, Observer: env.FakeObserver })
    assert.strictEqual(env.currentTitleEl(), beforeEl)
    assert.equal(env.doc.title, '自定义标题 — DeepSeek Harness')
    dispose()
  })
})
