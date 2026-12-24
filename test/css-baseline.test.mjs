import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildClientSource, buildCss } from '../scripts/build.mjs'
import { checkBalancedBraces } from '../scripts/check-css.mjs'

describe('build & CSS baseline integrity', () => {
  it('builds balanced CSS with zero unexpanded placeholders', () => {
    const css = buildCss()
    assert.ok(css.length > 300000, 'embedded fonts + rules should exceed 300KB')
    assert.equal(checkBalancedBraces(css).ok, true)
    assert.equal(/\{\{[^}]+\}\}/.test(css), false)
    assert.ok(css.includes('.cm-editor'), '0.4.0 CodeMirror guard must exist')
    assert.ok(css.includes('--is-card-surface'), 'unified card surface token must exist')
    assert.ok(css.includes('[data-menu-material]{isolation:auto!important}'), 'menu backdrop-filter guard must exist')
  })

  it('builds valid self-contained client bundle preserving ModuleLoader shell and theme injection', () => {
    const { output } = buildClientSource()
    assert.ok(output.includes("window.__ModuleLoader__.load({"))
    assert.ok(output.includes("id: 'dsh-illuminating-skin'"))
    assert.ok(output.includes("inject: ['theme']"))
  })
})
