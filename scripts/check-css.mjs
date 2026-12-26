#!/usr/bin/env node
// Lean static CSS integrity gate (brace balance, placeholders, top-level body:has perf guard, design-language gate).
// Usage: node scripts/check-css.mjs

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildCss } from './build.mjs'
import { runDesignChecks } from './check-design.mjs'
import { CSS_FILES } from '../src/css/tokens.mjs'

export function checkBalancedBraces(css) {
  let depth = 0
  let quote = ''
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]
    if (quote !== '') {
      if (ch === '\\') { i++; continue }
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; continue }
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth < 0) return { ok: false, reason: 'Unmatched closing brace at offset ' + i }
    }
  }
  if (quote !== '') return { ok: false, reason: 'Unterminated string literal (' + quote + ')' }
  if (depth !== 0) return { ok: false, reason: 'Unclosed braces: depth=' + depth }
  return { ok: true }
}

export function runCssChecks() {
  const errors = []
  const css = buildCss()
  const braceCheck = checkBalancedBraces(css)
  if (!braceCheck.ok) errors.push('CSS brace check failed: ' + braceCheck.reason)
  if (/\{\{[^}]+\}\}/.test(css)) errors.push('Unexpanded {{TOKEN}} placeholder in compiled CSS')
  if (/body(?:\[data-is-mode="[^"]+"\]|:is\([^)]+\))?(?::not\([^)]+\))*:has\(/i.test(css) || /body:not\(:has\(/i.test(css)) {
    errors.push('Perf gate: top-level body:has(...) rule detected in compiled CSS')
  }
  errors.push(...runDesignChecks().errors.map((e) => 'Design gate: ' + e))
  return { errors, css }
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const { errors, css } = runCssChecks()
  if (errors.length > 0) {
    for (const err of errors) console.error('[check-css] FAIL:', err)
    process.exit(1)
  }
  console.log(`[check-css] OK (CSS ${Buffer.byteLength(css, 'utf8')} B, ${CSS_FILES.length} slices)`)
}
