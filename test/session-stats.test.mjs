import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  createSessionStatsBridge,
  formatActivityFromProjection,
  formatCacheHitPercent,
  formatCompactTokenCount,
  formatTokensPerSecond,
  formatUsageFromProjection,
} from '../src/runtime/session-stats.js'
import { isMainConversationDock } from '../src/runtime/composer-dock.js'

describe('session-stats projection formatters', () => {
  it('keeps partial hits below 100% with exact ties and minimal extra precision', () => {
    for (const [read, total, expected] of [
      [0, 0, null], [0, 100, '0'], [29, 200, '15'], [994, 1000, '99'],
      [995, 1000, '99.5'], [999, 1000, '99.9'], [1999, 2000, '99.95'],
      [9999, 10000, '99.99'], [1000, 1000, '100'],
      [Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER, '99.99999999999999'],
    ]) assert.equal(formatCacheHitPercent(read, total), expected)
    assert.equal(formatUsageFromProjection({ cacheReadTokens: 999, cacheWriteTokens: 1 }), '1K tok / 99.9%')
    assert.equal(formatUsageFromProjection({ outputTokens: 42 }), '42 tok')
  })

  it('formats decode speed matching DSH host rounding rules', () => {
    assert.equal(formatTokensPerSecond(277.4), '277')
    assert.equal(formatTokensPerSecond(9.84), '9.8')
    assert.equal(formatActivityFromProjection({ decodeTokens: 554, decodeMs: 2000 }), '277 tok/s')
    assert.equal(formatActivityFromProjection({ decodeTokens: 45, decodeMs: 10000 }), '4.5 tok/s')
    assert.equal(formatActivityFromProjection({ decodeTokens: 0, decodeMs: 1000 }), '')
    assert.equal(formatActivityFromProjection(null), '')
  })

  it('formats token usage and cache hit rate across <1K, K, M, and B ranges', () => {
    assert.equal(formatCompactTokenCount(850), '850')
    assert.equal(formatCompactTokenCount(12450), '12.5K')
    assert.equal(formatCompactTokenCount(145000), '145K')
    assert.equal(formatCompactTokenCount(82340000), '82.3M')
    assert.equal(formatCompactTokenCount(1250000000), '1.3B')

    assert.equal(
      formatUsageFromProjection({
        uncachedInputTokens: 2000000,
        cacheReadTokens: 78000000,
        cacheWriteTokens: 400000,
        outputTokens: 1900000,
      }),
      '82.3M tok / 97%',
    )
    assert.equal(
      formatUsageFromProjection({
        uncachedInputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 500,
      }),
      '500 tok',
    )
    assert.equal(formatUsageFromProjection({ uncachedInputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }), '')
  })
})

describe('createSessionStatsBridge lifecycle & session switching', () => {
  function makeFace(initial) {
    let val = initial
    const subs = new Set()
    return {
      getSnapshot: () => val,
      subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn) },
      emit: (next) => { val = next; for (const fn of subs) fn() },
      listenerCount: () => subs.size,
    }
  }

  it('attaches to uiSession.adapter.current, tracks updates, rebinds on session switch, and cleans up on detach', () => {
    const statsA = makeFace({ decodeTokens: 250, decodeMs: 1000 })
    const usageA = makeFace({ uncachedInputTokens: 1000, cacheReadTokens: 9000, cacheWriteTokens: 0, outputTokens: 2000 })
    const statsB = makeFace({ decodeTokens: 84, decodeMs: 2000 })
    const usageB = makeFace({ uncachedInputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 500 })

    const currentSubs = new Set()
    const current = {
      value: { key: 'A', keyedHooks: { projection: (k) => (k === 'sessionStats' ? statsA : k === 'tokenUsage' ? usageA : null) } },
      subscribe: (fn) => { currentSubs.add(fn); return () => currentSubs.delete(fn) },
    }

    const bridge = createSessionStatsBridge()
    const seen = []
    const unsub = bridge.subscribe((snap) => seen.push(snap))
    const detach = bridge.attach({ adapter: { current } })

    assert.equal(bridge.isLive(), true)
    assert.equal(bridge.getSnapshot().activityText, '250 tok/s')
    assert.equal(bridge.getSnapshot().usageText, '12K tok / 90%')

    // Update projection in-place
    statsA.emit({ decodeTokens: 310, decodeMs: 1000 })
    assert.equal(bridge.getSnapshot().activityText, '310 tok/s')

    // Switch active session to B: session A faces must be unsubscribed
    current.value = { props: { sessionId: 'B' }, keyedHooks: { projection: (k) => (k === 'sessionStats' ? statsB : k === 'tokenUsage' ? usageB : null) } }
    for (const fn of currentSubs) fn()
    assert.equal(statsA.listenerCount(), 0)
    assert.equal(usageA.listenerCount(), 0)
    assert.equal(bridge.getSnapshot().activityText, '42 tok/s')
    assert.equal(bridge.getSnapshot().usageText, '1K tok / 0%')

    // Detach cleans up all listeners and resets live state
    detach()
    assert.equal(currentSubs.size, 0)
    assert.equal(statsB.listenerCount(), 0)
    assert.equal(usageB.listenerCount(), 0)
    assert.equal(bridge.isLive(), false)
    assert.ok(seen.length >= 3)
    unsub()
  })

  it('publishes identity changes with identical text and rejects anonymous or empty projections', () => {
    const face = makeFace(undefined)
    const keyedHooks = { projection: k => k === 'sessionStats' ? face : null }
    const current = { value: { key: 'A', keyedHooks }, subscribe(fn) { this.change = fn } }
    const bridge = createSessionStatsBridge()
    const detach = bridge.attach({ current })
    assert.equal(bridge.isLive(), false)
    face.emit({ decodeMs: 1000, decodeTokens: 25 })
    const a = bridge.getSnapshot()
    assert.equal(a.sessionId, 'A')
    assert.equal(a.live, true)
    current.value = { props: { sessionId: 'B' }, keyedHooks }
    current.change()
    assert.equal(bridge.getSnapshot().sessionId, 'B')
    assert.equal(bridge.getSnapshot().activityText, a.activityText)
    current.value = { keyedHooks }
    current.change()
    assert.equal(bridge.getSnapshot().sessionId, null)
    assert.equal(bridge.isLive(), false)
    assert.equal(face.listenerCount(), 0)
    detach()
  })

  it('publishes source changes independently of speed changes', () => {
    const bridge = createSessionStatsBridge()
    const seen = []
    const off = bridge.subscribeSource(() => seen.push(bridge.getSource()))
    bridge.setSource('live')
    bridge.setSource('live')
    bridge.setSource('dom')
    off()
    bridge.setSource('waiting')
    assert.deepEqual(seen, ['live', 'dom'])
  })

  it('isolates main conversation dock from sidechat, unknown and embedded docks', () => {
    const mkDock = ({ sidechat = false, variant = null } = {}) => ({
      closest: (sel) => {
        if (sel === '[data-sidechat]') return sidechat ? {} : null
        if (sel.includes('[data-conversation-variant]')) return variant !== null ? { getAttribute: () => variant } : null
        return null
      },
    })
    assert.equal(isMainConversationDock(mkDock({ variant: 'main' })), true)
    assert.equal(isMainConversationDock(mkDock({ variant: 'embedded' })), false)
    assert.equal(isMainConversationDock(mkDock({ variant: 'main', sidechat: true })), false)
    assert.equal(isMainConversationDock(mkDock({})), false)
  })
})
