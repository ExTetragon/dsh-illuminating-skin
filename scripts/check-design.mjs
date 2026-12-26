#!/usr/bin/env node
// Design-language gate (build time only, zero runtime cost).
// Enforces the flat / tokenised UI rules on src/css sources:
//   1. font-size must use --is-fs-* (or follow host --dsh-* sizes); never a literal below 11px
//   2. skin chrome (.is-*) uses only two weights: no 600/700/800/900/bold
//   3. border-radius must come from the 4/8/12/16 ladder (--is-r-*), pill, circle or 0
//   4. no decorative gradients or top inset sheens in skin chrome (allowlisted P2 effects aside)
//   5. hardcoded colours are ratcheted per file against scripts/design-baseline.json
// Usage: node scripts/check-design.mjs [--update-baseline]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CSS_FILES } from '../src/css/tokens.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const CSS_DIR = path.join(here, '..', 'src', 'css')
const BASELINE_PATH = path.join(here, 'design-baseline.json')

export const MIN_FONT_PX = 11
const TOKEN_FILE = '00-tokens.css'

// Deliberate exceptions, keyed by a selector fragment + exact value.
const RADIUS_ALLOW = [
  { sel: '.is-es-visuals', value: '14px 0 0 14px', why: 'half of the 28px pill track' },
  { sel: '.bt-goal-pod', value: '20px', why: 'DS-Bot native goal pod shape' },
  { sel: '.bt-goal-pod', value: '18px', why: 'DS-Bot native goal pod shape (open)' },
  { sel: '_mark', value: '1px', why: 'slider tick hairline' },
  { sel: '.is-caret', value: '1px', why: 'smooth caret bar' },
]
const GRADIENT_ALLOW = [
  { sel: '.is-es-energy', why: 'Max-tier energy effect (P2, behind toggle)' },
  { sel: '.is-es-star__dot', why: 'Max-tier stardust (P2, behind toggle)' },
]

const RADIUS_TOKEN = /^(?:0|50%|999px|inherit|var\(--is-(?:r-(?:xs|sm|md|lg|pill)|card-radius|pop-radius)\)|calc\(var\(--is-r-(?:xs|sm|md|lg)\) \+ \d+px\))$/

const protect = (s) => s.replace(/\{\{([A-Z_]+)\}\}/g, '\u0001$1\u0002')
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))

export function eachDeclaration(src, fn) {
  const text = protect(stripComments(src))
  const re = /([^{}]*)\{([^{}]*)\}/g
  let m
  while ((m = re.exec(text))) {
    const sel = m[1].replace(/\s+/g, ' ').trim()
    const bodyStart = m.index + m[1].length + 1
    const line = text.slice(0, bodyStart).split('\n').length
    for (const decl of m[2].split(/;(?![^(]*\))/)) {
      const i = decl.indexOf(':')
      if (i < 0) continue
      const prop = decl.slice(0, i).trim().toLowerCase()
      const value = decl.slice(i + 1).replace(/!important\s*$/i, '').trim()
      if (prop) fn({ sel, prop, value, line })
    }
  }
}

const isSkin = (sel) => /\.is-/.test(sel)
const allowed = (list, sel, value) => list.find((a) => sel.includes(a.sel) && (a.value === undefined || a.value === value))

export function lintCss(file, src) {
  const errors = []
  const at = (line, msg) => errors.push(`${file}:${line} ${msg}`)
  eachDeclaration(src, ({ sel, prop, value, line }) => {
    if (prop === 'font-size') {
      const px = /^(\d+(?:\.\d+)?)px$/.exec(value)
      if (px && Number(px[1]) < MIN_FONT_PX) at(line, `font-size ${value} is below ${MIN_FONT_PX}px`)
      else if (px && file !== TOKEN_FILE) at(line, `literal font-size ${value}; use var(--is-fs-xs|sm|md|lg|xl)`)
    }
    if (prop === 'font-weight' && isSkin(sel) && /^(?:600|700|800|900|bold|bolder)$/.test(value)) {
      at(line, `font-weight ${value} in skin chrome; use 400/500 only`)
    }
    if (prop === 'border-radius' && file !== TOKEN_FILE) {
      const ok = value.split(/\s+(?![^(]*\))/).every((v) => RADIUS_TOKEN.test(v)) || allowed(RADIUS_ALLOW, sel, value)
      if (!ok) at(line, `border-radius ${value} is off the 4/8/12/16 ladder; use var(--is-r-*)`)
    }
    if (isSkin(sel) && /(?:linear|radial|conic)-gradient\(/.test(value) && !/mask/.test(prop) && !allowed(GRADIENT_ALLOW, sel)) {
      at(line, `decorative gradient in skin chrome (${prop})`)
    }
    if (/box-shadow|--[\w-]*shadow/.test(prop) && /inset 0 1px 0 rgba\(255,\s*255,\s*255/.test(value)) {
      at(line, `top inset sheen in ${prop}; surfaces must stay flat`)
    }
  })
  return errors
}

export function countLiteralColors(src) {
  const text = stripComments(src)
  return (text.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length + (text.match(/rgba?\(\s*\d/g) || []).length
}

export function runDesignChecks({ updateBaseline = false } = {}) {
  const errors = []
  const notes = []
  const counts = {}
  for (const file of CSS_FILES) {
    const src = fs.readFileSync(path.join(CSS_DIR, file), 'utf8')
    errors.push(...lintCss(file, src))
    if (file !== TOKEN_FILE) counts[file] = countLiteralColors(src)
  }
  if (updateBaseline) {
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(counts, null, 2) + '\n')
    notes.push('baseline updated')
  } else {
    const baseline = fs.existsSync(BASELINE_PATH) ? JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')) : {}
    for (const [file, n] of Object.entries(counts)) {
      const max = baseline[file] ?? 0
      if (n > max) errors.push(`${file} has ${n} hardcoded colours (baseline ${max}); use --is-* semantic tokens`)
      else if (n < max) notes.push(`${file}: ${n} < baseline ${max}, run "node scripts/check-design.mjs --update-baseline" to ratchet down`)
    }
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  return { errors, notes, total }
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const { errors, notes, total } = runDesignChecks({ updateBaseline: process.argv.includes('--update-baseline') })
  for (const n of notes) console.log('[check-design] note:', n)
  if (errors.length > 0) {
    for (const err of errors) console.error('[check-design] FAIL:', err)
    process.exit(1)
  }
  console.log(`[check-design] OK (${CSS_FILES.length} slices, ${total} ratcheted literal colours)`)
}
