import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { detectMode } from '../src/runtime/mode-detector.js'

function mockDoc({ bodyAttrs = [], rootAttrs = [], selectors = [] } = {}) {
  const attrSet = new Set(bodyAttrs)
  const rootSet = new Set(rootAttrs)
  const selSet = new Set(selectors)
  return {
    body: { hasAttribute: (name) => attrSet.has(name) },
    documentElement: { hasAttribute: (name) => rootSet.has(name) },
    querySelector: (q) => (q.split(',').some((s) => selSet.has(s.trim())) ? {} : null),
  }
}

describe('detectMode', () => {
  it('returns standalone by default', () => {
    assert.equal(detectMode(mockDoc()), 'standalone')
  })

  it('returns bot when .bt-leftcol or .bt-head is present', () => {
    assert.equal(detectMode(mockDoc({ selectors: ['.bt-leftcol'] })), 'bot')
    assert.equal(detectMode(mockDoc({ selectors: ['.bt-head'] })), 'bot')
  })

  it('yields to claude-style, islands-ui, or external data-dsh-skin even if bot elements exist', () => {
    assert.equal(detectMode(mockDoc({ bodyAttrs: ['data-dsh-claude-style'], selectors: ['.bt-head'] })), 'yielded')
    assert.equal(detectMode(mockDoc({ bodyAttrs: ['data-islands-ui'] })), 'yielded')
    assert.equal(detectMode(mockDoc({ rootAttrs: ['data-dsh-skin'], selectors: ['.bt-head'] })), 'yielded')
  })
})
