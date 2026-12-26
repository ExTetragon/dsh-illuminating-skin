import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { classifyMutations, computeShellState } from '../src/runtime/dom-bus.js'

function mockEl({ attrs = {}, closestMap = {}, matchesSel = false, connected = true } = {}) {
  return {
    nodeType: 1,
    isConnected: connected,
    style: {},
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    hasAttribute: (k) => k in attrs,
    closest: (sel) => {
      for (const [key, val] of Object.entries(closestMap)) {
        if (sel.includes(key)) return val
      }
      return null
    },
    matches: () => matchesSel,
    querySelector: () => null,
  }
}

describe('dom-bus classifyMutations', () => {
  it('ignores pure text/element appends inside [data-chat-flow] without structural nodes', () => {
    const flowMsg = mockEl({ closestMap: { '[data-chat-flow]': {} } })
    const textNode = { nodeType: 3 }
    const plainSpan = mockEl()
    const dirty = classifyMutations([
      { type: 'childList', target: flowMsg, addedNodes: [textNode, plainSpan], removedNodes: [] },
    ])
    assert.equal(dirty.size, 0)
  })

  it('still dispatches structural changes in a mixed batch alongside [data-chat-flow] appends', () => {
    const flowMsg = mockEl({ closestMap: { '[data-chat-flow]': {} } })
    const seatNode = mockEl({ matchesSel: true })
    const dirty = classifyMutations([
      { type: 'childList', target: flowMsg, addedNodes: [{ nodeType: 3 }], removedNodes: [] },
      { type: 'childList', target: mockEl(), addedNodes: [seatNode], removedNodes: [] },
    ])
    assert.ok(dirty.has('composer'))
    assert.ok(dirty.has('header'))
  })

  it('never drops mutations inside [data-composer-seat] even under conversation scroll', () => {
    const seatChild = mockEl({ closestMap: { '[data-composer-seat]': {}, '[data-chat-flow]': {} } })
    const dirty = classifyMutations([
      { type: 'childList', target: seatChild, addedNodes: [mockEl()], removedNodes: [] },
    ])
    assert.ok(dirty.has('composer'))
  })

  it('ignores mutations inside own plugin subtrees (preventing self-triggering rAF loops)', () => {
    const pluginBtn = mockEl({ closestMap: { '[data-dsh-plugin="illuminating-skin"]': {}, '[data-composer-seat]': {} } })
    const dirty = classifyMutations([
      { type: 'childList', target: pluginBtn, addedNodes: [{ nodeType: 3, parentElement: pluginBtn }], removedNodes: [] },
    ])
    assert.equal(dirty.size, 0)
  })
})

describe('dom-bus computeShellState', () => {
  it('uses active AppFrame attributes and ignores hidden retained rightbar panels', () => {
    const frame = mockEl({ attrs: { 'data-rightbar-collapsed': '' } })
    const hiddenPanel = mockEl({ attrs: { hidden: '', 'data-sidebar-right-open': '' } })
    const doc = {
      querySelectorAll: (sel) => {
        if (sel === '[class*="_frame"]') return [frame]
        if (sel.includes('data-sidebar-right-panel')) return [hiddenPanel]
        return []
      },
      querySelector: () => null,
    }
    const state = computeShellState(doc)
    assert.equal(state.rightOpen, false)
    assert.equal(state.sidebarCollapsed, false)
  })

  it('detects DS-Bot open leftcol, visible right panel, and visible bottom workbench accurately', () => {
    const btPanel = mockEl({ attrs: {} })
    const btLeft = mockEl({ attrs: { 'data-left': 'open' } })
    const bottom = { ...mockEl({ attrs: {} }), className: 'kSH7qW_bottomPanel', style: { height: '240px' } }
    let sidebarHeight = '240px'
    const body = mockEl()
    const doc = {
      body,
      documentElement: { style: { getPropertyValue: (k) => (k === '--dsh-sidebar-height' ? sidebarHeight : '') } },
      querySelectorAll: (sel) => {
        if (sel.includes('.bt-panel')) return [btPanel]
        if (sel.includes('data-dsh-bottom-panel')) return [bottom]
        return []
      },
      querySelector: (sel) => (sel.includes('.bt-leftcol[data-left="open"]') ? btLeft : null),
    }
    const state = computeShellState(doc)
    assert.equal(state.btPanelOpen, true)
    assert.equal(state.btLeftOpen, true)
    assert.equal(state.bottomOpen, true)

    // Matches both hash_bottomPanelHidden and _bottomPanelHidden_hash CSS module names
    bottom.className = 'kSH7qW_bottomPanel _bottomPanelHidden_1a2b3'
    assert.equal(computeShellState(doc).bottomOpen, false)

    bottom.className = 'kSH7qW_bottomPanel'
    sidebarHeight = '0px'
    assert.equal(computeShellState(doc).bottomOpen, false)

    sidebarHeight = '240px'
    doc.body = mockEl({ attrs: { 'data-dsh-sidebar-fullscreen': '' } })
    assert.equal(computeShellState(doc).bottomOpen, false)
  })
})
