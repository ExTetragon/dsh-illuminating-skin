import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { decideDockLayout, formatActivityStat, formatUsageStat } from '../src/runtime/composer-dock.js'

describe('composer-dock stat formatters', () => {
  it('extracts speed only from activity label', () => {
    assert.equal(formatActivityStat('4 轮 208 步 · 277 tok/s'), '277 tok/s')
    assert.equal(formatActivityStat('1 turn · 42.3 tok/s'), '42.3 tok/s')
    assert.equal(formatActivityStat('1 轮 0 步'), '')
    assert.equal(formatActivityStat(''), '')
  })

  it('formats token usage and cache hit rate concisely', () => {
    assert.equal(formatUsageStat('82.3M tok · 缓存命中 97%'), '82.3M tok / 97%')
    assert.equal(formatUsageStat('12.4K tok · cache hit 85%'), '12.4K tok / 85%')
    assert.equal(formatUsageStat('62.5M tok / 97%'), '62.5M tok / 97%')
    assert.equal(formatUsageStat('500 tok'), '500 tok')
    assert.equal(formatUsageStat(''), '')
  })
})

describe('decideDockLayout (wide -> narrow -> extra-narrow with hysteresis)', () => {
  const base = {
    toolsW: 140,
    rightExtrasW: 0,
    expandedDockW: 220,
    compactDockW: 86,
    modelBudgetW: 140,
    hasModel: true,
    wasDockCompact: false,
    wasModelCompact: false,
    hostCompacted: false,
    hysteresis: 14,
  }

  it('keeps both dock and model expanded on wide rows', () => {
    const res = decideDockLayout({ ...base, rowAvailable: 600 })
    assert.equal(res.shouldCompact, false)
    assert.equal(res.needModelCompact, false)
    assert.equal(res.dockW, 220)
  })

  it('folds the 3 dock buttons first while keeping model expanded on narrow rows', () => {
    // expandedNeed = 140 + 220 + 140 + 26 = 526; compactNeed = 140 + 86 + 140 + 26 = 392
    const res = decideDockLayout({ ...base, rowAvailable: 420 })
    assert.equal(res.shouldCompact, true)
    assert.equal(res.needModelCompact, false)
    assert.equal(res.dockW, 86)
  })

  it('folds model only on extra-narrow rows after dock is already compact', () => {
    const res = decideDockLayout({ ...base, rowAvailable: 360 })
    assert.equal(res.shouldCompact, true)
    assert.equal(res.needModelCompact, true)
  })

  it('applies hysteresis so borderline widths do not oscillate', () => {
    // expandedNeed = 526. At 530px: when previously expanded it stays expanded;
    // when previously compact it stays compact until 526 + 14 = 540px!
    const fromExpanded = decideDockLayout({ ...base, rowAvailable: 530, wasDockCompact: false })
    const fromCompact = decideDockLayout({ ...base, rowAvailable: 530, wasDockCompact: true })
    const pastThreshold = decideDockLayout({ ...base, rowAvailable: 542, wasDockCompact: true })
    assert.equal(fromExpanded.shouldCompact, false)
    assert.equal(fromCompact.shouldCompact, true)
    assert.equal(pastThreshold.shouldCompact, false)
  })

  it('keeps the dock folded when the host owns model collapse', () => {
    const result = decideDockLayout({ ...base, hostCompacted: true, rowAvailable: 800 })
    assert.equal(result.shouldCompact, true)
    assert.equal(result.needModelCompact, false)
  })

  it('handles missing model cleanly without folding model', () => {
    const res = decideDockLayout({ ...base, hasModel: false, modelBudgetW: 0, rowAvailable: 300 })
    assert.equal(res.shouldCompact, true)
    assert.equal(res.needModelCompact, false)
  })

  it('honors forceCompact (icons statsMode) on wide rows while keeping model expanded until extra-narrow', () => {
    const wide = decideDockLayout({ ...base, rowAvailable: 700, forceCompact: true })
    assert.equal(wide.shouldCompact, true)
    assert.equal(wide.needModelCompact, false)
    assert.equal(wide.dockW, 86)

    const extraNarrow = decideDockLayout({ ...base, rowAvailable: 350, forceCompact: true })
    assert.equal(extraNarrow.shouldCompact, true)
    assert.equal(extraNarrow.needModelCompact, true)
  })
})
