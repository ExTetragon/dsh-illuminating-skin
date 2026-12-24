import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  hasForeignCaretIn,
  isForeignCaretAttribute,
  shouldHandleScrollEvent,
  shouldJumpCaret,
} from '../src/runtime/smooth-caret.js'

describe('smooth-caret pure helpers', () => {
  it('identifies foreign data-*caret* attributes while ignoring own data-is-* namespace', () => {
    assert.equal(isForeignCaretAttribute('data-islands-caret'), true)
    assert.equal(isForeignCaretAttribute('data-smooth-caret-active'), true)
    assert.equal(isForeignCaretAttribute('data-my-caret'), true)
    assert.equal(isForeignCaretAttribute('data-is-caret-active'), false)
    assert.equal(isForeignCaretAttribute('data-is-smooth-caret'), false)
    assert.equal(isForeignCaretAttribute('data-composer-input'), false)
    assert.equal(isForeignCaretAttribute('class'), false)
  })

  it('detects foreign caret attributes on scope root or descendants', () => {
    const clean = { nodeType: 1, attributes: [{ name: 'data-is-caret-active' }], querySelectorAll: () => [] }
    assert.equal(hasForeignCaretIn(clean), false)

    const rootForeign = { nodeType: 1, attributes: [{ name: 'data-islands-caret-active' }], querySelectorAll: () => [] }
    assert.equal(hasForeignCaretIn(rootForeign), true)

    const childForeign = {
      nodeType: 1,
      attributes: [],
      querySelectorAll: () => [{ attributes: [{ name: 'data-other-caret' }] }],
    }
    assert.equal(hasForeignCaretIn(childForeign), true)
  })

  it('glides horizontally on the same line and jumps immediately on initial focus or line change', () => {
    assert.equal(shouldJumpCaret(Number.NaN, Number.NaN, 12, 8), true)
    assert.equal(shouldJumpCaret(12, 8, 28, 8), false)
    assert.equal(shouldJumpCaret(28, 8, 36, 9.5), false)
    assert.equal(shouldJumpCaret(36, 8, 12, 32), true)
    assert.equal(shouldJumpCaret(12, 32, 12, 8), true)
  })

  it('handles only scrolls on the active composer input/scrollport and ignores chat-stream scrolls', () => {
    const input = {}
    const inputScroll = { contains: (n) => n === input }
    const chatScroll = { contains: () => false }
    assert.equal(shouldHandleScrollEvent(chatScroll, input, inputScroll), false)
    assert.equal(shouldHandleScrollEvent(inputScroll, input, inputScroll), true)
    assert.equal(shouldHandleScrollEvent(input, input, inputScroll), true)
    assert.equal(shouldHandleScrollEvent(inputScroll, null, inputScroll), false)
  })
})
