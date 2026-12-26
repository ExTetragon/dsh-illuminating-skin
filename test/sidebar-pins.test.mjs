import test from 'node:test'
import assert from 'node:assert/strict'
import { SIDEBAR_UNPINNED_KEY } from '../src/runtime/constants.js'
import {
  applyUnpinnedPanels,
  extractSidebarPinApi,
  mountSidebarPins,
  readStoredUnpinnedPanels,
  sanitizeUnpinnedPanels,
  writeStoredUnpinnedPanels,
} from '../src/runtime/sidebar-pins.js'

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null },
    setItem(key, value) { map.set(key, String(value)) },
    removeItem(key) { map.delete(key) },
    dump() { return Object.fromEntries(map.entries()) },
  }
}

function createFakePanelPins(initial = []) {
  let unpinned = [...initial]
  const listeners = new Set()
  return {
    unpinned: {
      getSnapshot: () => unpinned,
      subscribe(fn) {
        listeners.add(fn)
        return () => listeners.delete(fn)
      },
    },
    setPinned(id, pinned) {
      if (id === 'plugins' || pinned !== unpinned.includes(id)) return
      unpinned = pinned ? unpinned.filter((x) => x !== id) : [...unpinned, id]
      for (const fn of [...listeners]) fn()
    },
  }
}

function createFakeSlots(initialEntries = []) {
  let entries = [...initialEntries]
  const listeners = new Set()
  return {
    entriesOfSlot(key) { return key === 'sidebar' ? entries : [] },
    subscribe(key, fn) {
      if (key !== 'sidebar') return () => {}
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    setSidebarEntries(next) {
      entries = [...next]
      for (const fn of [...listeners]) fn()
    },
  }
}

function createFakeWindow() {
  const listeners = new Map()
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(fn)
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn)
    },
    emit(type, event) {
      for (const fn of [...(listeners.get(type) || [])]) fn(event)
    },
  }
}

function createFakeDoc(mode = 'standalone') {
  const htmlAttrs = new Map()
  const bodyAttrs = new Map([['data-is-mode', mode]])
  return {
    documentElement: {
      hasAttribute: (k) => htmlAttrs.has(k),
      setAttribute: (k, v) => htmlAttrs.set(k, v),
      removeAttribute: (k) => htmlAttrs.delete(k),
    },
    body: {
      getAttribute: (k) => (bodyAttrs.has(k) ? bodyAttrs.get(k) : null),
      setAttribute: (k, v) => bodyAttrs.set(k, v),
    },
  }
}

test('sidebar-pins sanitizes, reads, and writes unpinned panel IDs safely', () => {
  assert.deepEqual(
    sanitizeUnpinnedPanels(['plugin-market', 'plugins', ' schedule ', 'plugin-market', '', 42, null]),
    ['plugin-market', 'schedule'],
  )

  const storage = createMemoryStorage()
  assert.equal(readStoredUnpinnedPanels(storage), null)

  assert.equal(writeStoredUnpinnedPanels(storage, ['schedule', 'plugins', 'review']), true)
  assert.deepEqual(readStoredUnpinnedPanels(storage), ['schedule', 'review'])

  storage.setItem(SIDEBAR_UNPINNED_KEY, '{not-json')
  assert.equal(readStoredUnpinnedPanels(storage), null)

  storage.setItem(SIDEBAR_UNPINNED_KEY, '{"bad":true}')
  assert.equal(readStoredUnpinnedPanels(storage), null)
})

test('sidebar-pins hydrates cold-start panelPins and persists live pin/unpin changes', () => {
  const storage = createMemoryStorage({
    [SIDEBAR_UNPINNED_KEY]: JSON.stringify(['plugin-market', 'schedule', 'plugins']),
  })
  const pins = createFakePanelPins()
  const slots = createFakeSlots([
    {
      inject: () => ({
        setPinned: pins.setPinned,
        hooks: { entryPins: pins.unpinned },
      }),
    },
  ])
  const ctx = { get: (k) => (k === 'slots' ? slots : null) }
  const win = createFakeWindow()
  const doc = createFakeDoc('standalone')

  assert.ok(extractSidebarPinApi(slots))
  const dispose = mountSidebarPins(ctx, null, { storage, win, doc })

  // Hydrated immediately on mount without ever unpinning fixed 'plugins'
  assert.deepEqual(pins.unpinned.getSnapshot(), ['plugin-market', 'schedule'])

  // User unpins another entry via native button -> saved to localStorage
  pins.setPinned('review', false)
  assert.deepEqual(readStoredUnpinnedPanels(storage), ['plugin-market', 'schedule', 'review'])

  // User re-pins an entry from "More" menu -> removed from localStorage
  pins.setPinned('schedule', true)
  assert.deepEqual(readStoredUnpinnedPanels(storage), ['plugin-market', 'review'])

  // Cross-window storage sync updates live store cleanly
  storage.setItem(SIDEBAR_UNPINNED_KEY, JSON.stringify(['web-search']))
  win.emit('storage', { key: SIDEBAR_UNPINNED_KEY })
  assert.deepEqual(pins.unpinned.getSnapshot(), ['web-search'])

  // Dispose stops further persistence writes
  dispose()
  pins.setPinned('inbox', false)
  assert.deepEqual(readStoredUnpinnedPanels(storage), ['web-search'])
})

test('sidebar-pins handles late slots/sidebar registration and respects existing in-memory pins', () => {
  const storage = createMemoryStorage({
    [SIDEBAR_UNPINNED_KEY]: JSON.stringify(['schedule']),
  })
  const slots = createFakeSlots([])
  let injectCb = null
  const ctx = {
    get: () => null,
    inject(deps, cb) {
      if (deps.includes('slots')) injectCb = cb
    },
  }
  const win = createFakeWindow()
  const doc = createFakeDoc('standalone')

  const dispose = mountSidebarPins(ctx, null, { storage, win, doc })
  assert.equal(typeof injectCb, 'function')

  // Slots service arrives asynchronously before sidebar registers
  injectCb({ slots })

  // Sidebar registers later with empty pins -> hydrated automatically
  const pins = createFakePanelPins([])
  slots.setSidebarEntries([
    { inject: () => ({ setPinned: pins.setPinned, hooks: { entryPins: pins.unpinned } }) },
  ])
  assert.deepEqual(pins.unpinned.getSnapshot(), ['schedule'])

  // If a future DSH build already hydrated pins natively, do not clobber them
  const nativePins = createFakePanelPins(['already-restored'])
  slots.setSidebarEntries([
    { inject: () => ({ setPinned: nativePins.setPinned, hooks: { entryPins: nativePins.unpinned } }) },
  ])
  assert.deepEqual(nativePins.unpinned.getSnapshot(), ['already-restored'])

  // applyUnpinnedPanels reconciles differences symmetrically
  applyUnpinnedPanels({ setPinned: nativePins.setPinned, entryPins: nativePins.unpinned }, ['a', 'b'])
  assert.deepEqual(nativePins.unpinned.getSnapshot(), ['a', 'b'])

  dispose()
})
