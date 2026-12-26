import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lintCss, countLiteralColors, runDesignChecks } from '../scripts/check-design.mjs'

test('design gate passes on current sources', () => {
  const { errors } = runDesignChecks()
  assert.deepEqual(errors, [])
})

test('flags tiny and literal font sizes', () => {
  const errs = lintCss('x.css', '.is-a{font-size:10.5px}.is-b{font-size:13px}.is-c{font-size:var(--is-fs-sm)}')
  assert.equal(errs.length, 2)
  assert.match(errs[0], /below 11px/)
  assert.match(errs[1], /literal font-size/)
})

test('flags heavy weights only in skin chrome', () => {
  const errs = lintCss('x.css', '.is-a{font-weight:600}.is-b{font-weight:500}h1 strong{font-weight:700}')
  assert.equal(errs.length, 1)
  assert.match(errs[0], /font-weight 600/)
})

test('enforces radius ladder with allowlist', () => {
  const css = '.is-a{border-radius:7px}.is-b{border-radius:var(--is-r-sm)}.is-c{border-radius:0 0 var(--is-r-lg) var(--is-r-lg)}'
    + '.is-d{border-radius:calc(var(--is-r-sm) + 2px)}.is-es-visuals{border-radius:14px 0 0 14px}.is-e{border-radius:50%!important}'
  const errs = lintCss('x.css', css)
  assert.equal(errs.length, 1)
  assert.match(errs[0], /border-radius 7px/)
})

test('rejects decorative gradients and inset sheens but keeps masks', () => {
  const css = '.is-a{background:linear-gradient(180deg,red,blue)}.is-b{mask-image:linear-gradient(#0000,#000)}'
    + '.is-c{box-shadow:0 4px 8px rgba(0,0,0,.2),inset 0 1px 0 rgba(255,255,255,.07)}.is-es-energy{background:linear-gradient(90deg,#000,#fff)}'
  const errs = lintCss('x.css', css)
  assert.equal(errs.length, 2)
  assert.match(errs[0], /gradient/)
  assert.match(errs[1], /sheen/)
})

test('counts literal colours but not token-based rgba(var())', () => {
  assert.equal(countLiteralColors('.a{color:#fff;background:rgba(0,0,0,.2);border-color:rgba(var(--is-glow-rgb),.4)}/* #123 */'), 2)
})
