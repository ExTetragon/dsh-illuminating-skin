import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { G } from '../src/runtime/constants.js'
import { isStyleHeadMutation, splitSelectorList, weightRuleLines } from '../src/runtime/weight-map.js'

describe('weight-map pure selector handling', () => {
  it('splits comma-separated selectors without breaking :is() or attribute quotes', () => {
    assert.deepEqual(
      splitSelectorList('.a, :is(.b, .c), [title="x,y"] > span'),
      ['.a', ':is(.b, .c)', '[title="x,y"] > span'],
    )
  })

  it('remaps standard selectors, separates pseudo-elements, and skips code/CodeMirror/icons', () => {
    assert.deepEqual(
      weightRuleLines(G, '.title, .title::after, .cm-editor .cm-content, code, .codicon', '450', false),
      [
        G + ' :is(.title){font-weight:450}',
        G + ' .title::after{font-weight:450}',
      ],
    )
  })

  it('skips rootish selectors and preserves !important', () => {
    assert.deepEqual(weightRuleLines(G, 'body, html, .btn', '650', true), [
      G + ' :is(.btn){font-weight:650!important}',
    ])
  })
})

describe('weight-map head mutation filtering', () => {
  const el = (nodeName, id = '', rel = '') => ({
    nodeType: 1,
    nodeName,
    id,
    getAttribute: (k) => (k === 'rel' ? rel : null),
    contains: () => false,
  })

  it('ignores <title>, <meta>, <link rel="icon">, and own style nodes', () => {
    const own = el('STYLE', 'dsh-illuminating-skin-weights')
    const main = el('STYLE', 'dsh-illuminating-skin')
    const title = el('TITLE')
    const meta = el('META')
    const icon = el('LINK', '', 'icon')
    assert.equal(isStyleHeadMutation([{ type: 'characterData', target: { nodeType: 3, parentNode: title } }], own), false)
    assert.equal(isStyleHeadMutation([{ type: 'childList', target: el('HEAD'), addedNodes: [meta, icon, own, main], removedNodes: [] }], own), false)
  })

  it('triggers on foreign <style> and stylesheet <link> mutations', () => {
    const own = el('STYLE', 'dsh-illuminating-skin-weights')
    const foreignStyle = el('STYLE', 'host-css')
    const sheetLink = el('LINK', '', 'stylesheet')
    assert.equal(isStyleHeadMutation([{ type: 'childList', target: el('HEAD'), addedNodes: [foreignStyle], removedNodes: [] }], own), true)
    assert.equal(isStyleHeadMutation([{ type: 'childList', target: el('HEAD'), addedNodes: [sheetLink], removedNodes: [] }], own), true)
    assert.equal(isStyleHeadMutation([{ type: 'characterData', target: { nodeType: 3, parentNode: foreignStyle } }], own), true)
  })
})
