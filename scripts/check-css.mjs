#!/usr/bin/env node
// Static CSS & runtime safety gates on built lib/client.js and src/.
// Usage: node scripts/check-css.mjs

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildCss, expandCssTokens, stripCssComments } from './build.mjs'
import { CSS_FILES } from '../src/css/tokens.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const CSS_DIR = path.join(ROOT, 'src', 'css')
const CLIENT_PATH = path.join(ROOT, 'lib', 'client.js')

const errors = []

// 1. Verify brace balance on full compiled CSS (string-aware)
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

  if (/\{\{[^}]+\}\}/.test(css)) errors.push('Found unexpanded {{TOKEN}} placeholder in compiled CSS')
  if (css.includes('--dsh-font-family-code-default')) errors.push('Dead host token --dsh-font-family-code-default resurfaced')
  if (css.includes('data-ds-theme-source')) errors.push('Dead attribute data-ds-theme-source resurfaced')

  if (/\[data-composer-card\][^{]*\{[^}]*isolation\s*:\s*isolate/i.test(css)) {
    errors.push('Forbidden isolation:isolate on [data-composer-card] (breaks Chromium backdrop-filter)')
  }

  const ALLOWED_THIRD_PARTY_HASHES = new Set([
    'IIa07q_shell',       // DSH host automation/overview shell (no stable data-* hook in 0.3.x)
    'nUhMVa_panelHost',   // dshmarket plugin panel host (no stable data-* hook in 0.3.x)
  ])
  const hashRe = /\b([A-Za-z0-9]{6}_[A-Za-z0-9]+)\b/g
  for (const file of CSS_FILES) {
    const text = expandCssTokens(stripCssComments(fs.readFileSync(path.join(CSS_DIR, file), 'utf8')))
    let m
    while ((m = hashRe.exec(text)) !== null) {
      if (!ALLOWED_THIRD_PARTY_HASHES.has(m[1])) {
        errors.push(`Unexpected CSS-module hash "${m[1]}" in src/css/${file}`)
      }
    }
  }

  for (const file of CSS_FILES) {
    if (file === '60-peers.css') continue
    const text = fs.readFileSync(path.join(CSS_DIR, file), 'utf8')
    if (text.includes('217,63,11') || text.includes('217 63 11')) {
      errors.push(`Peer bili rule leaked out of 60-peers.css into src/css/${file}`)
    }
  }

  const clientSrc = fs.readFileSync(CLIENT_PATH, 'utf8')
  const runtimeSrc = clientSrc.replace(/^\s*const CSS = .*$/m, '')
  if (/ctx\.(?:on|once)\([^)]*,\s*(?:true|false)\s*\)/.test(runtimeSrc)) {
    errors.push('Cordis 0.4.0 gate: boolean 3rd argument passed to ctx.on()/ctx.once()')
  }
  const injectArrayMatches = [...runtimeSrc.matchAll(/inject\s*:\s*\[([^\]]*)\]/g)]
  for (const m of injectArrayMatches) {
    const keys = [...m[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1])
    for (const k of keys) {
      if (k.includes('.')) errors.push(`Cordis 0.4.0 gate: dot-separated service key "${k}" in inject array (use ":")`)
    }
  }
  const ctxServiceMatches = [...runtimeSrc.matchAll(/ctx\.(?:get|inject)\(\s*['"]([^'"]+)['"]/g)]
  for (const m of ctxServiceMatches) {
    if (m[1].includes('.')) errors.push(`Cordis 0.4.0 gate: dot-separated service key "${m[1]}" in ctx.get/inject (use ":")`)
  }

  if (!css.includes('.cm-editor') || !runtimeSrc.includes('cm-editor')) {
    errors.push('DSH 0.4.0 gate: .cm-editor guard missing from CSS or weight-map WM_SKIP')
  }

  // Performance regression gates (Batch 2.4)
  if (/body(?:\[data-is-mode="[^"]+"\]|:is\([^)]+\))?(?::not\([^)]+\))*:has\(/i.test(css)) {
    errors.push('Perf gate: top-level body:has(...) rule detected in compiled CSS')
  }
  if (/body:not\(:has\(/i.test(css)) {
    errors.push('Perf gate: top-level body:not(:has(...)) rule detected in compiled CSS')
  }
  if (css.includes('blur(32px) saturate(106%)')) {
    errors.push('Perf gate: legacy mode 1 WITHOUT_CS blur(32px) glass stack resurfaced')
  }

  // Smooth caret native fallback safety gate: caret-color:transparent may ONLY
  // appear when gated by [data-is-caret-active] or [data-composer-chip-selected].
  for (const m of css.matchAll(/([^{}]*)\{([^{}]*caret-color\s*:\s*transparent[^{}]*)\}/gi)) {
    const sel = m[1]
    if (!sel.includes('[data-is-caret-active]') && !sel.includes('[data-composer-chip-selected]')) {
      errors.push('Caret safety gate: ungated caret-color:transparent selector: ' + sel.trim())
    }
  }

  // Settings page availability gate: .is-settings must exist and remain styled
  // even when the skin is disabled or yielded so users can always re-enable it.
  if (!css.includes('.is-settings{')) {
    errors.push('Settings gate: .is-settings base rule missing from compiled CSS')
  }
  if (/body\[data-is-mode="(?:standalone|bot)"\][^{]*\.is-settings\b/.test(css)) {
    errors.push('Settings gate: .is-settings must not be gated behind active skin mode')
  }

  return { errors, css }
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const { errors, css } = runCssChecks()
  if (errors.length > 0) {
    for (const err of errors) console.error('[check-css] FAIL:', err)
    process.exit(1)
  }
  console.log(`[check-css] OK (CSS ${Buffer.byteLength(css, 'utf8')} B, ${CSS_FILES.length} slices, all static gates passed)`)
}
