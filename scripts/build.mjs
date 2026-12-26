#!/usr/bin/env node
// Zero-dependency ESM builder: compiles src/css/* + src/runtime/* into lib/client.js.
// Usage: node scripts/build.mjs [--check]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CSS_FILES, CSS_TOKENS } from '../src/css/tokens.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const CSS_DIR = path.join(ROOT, 'src', 'css')
const RUNTIME_DIR = path.join(ROOT, 'src', 'runtime')
const TEMPLATE_PATH = path.join(ROOT, 'src', 'client.template.js')
const OUTPUT_PATH = path.join(ROOT, 'lib', 'client.js')

export const RUNTIME_FILES = [
  'constants.js',
  'surface.js',
  'prefs.js',
  'i18n.js',
  'icons.js',
  'session-stats.js',
  'dom-bus.js',
  'mode-detector.js',
  'glow-switcher.js',
  'header-band.js',
  'composer-mic.js',
  'composer-dock.js',
  'smooth-caret.js',
  'brand-menu.js',
  'views-more.js',
  'weight-map.js',
  'effort-engine.js',
  'model-directory.js',
  'model-picker.js',
  'settings-page.js',
]

// String-aware CSS block comment stripper (preserves strings/URLs untouched).
export function stripCssComments(css) {
  let out = ''
  let quote = ''
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]
    if (quote !== '') {
      out += ch
      if (ch === '\\' && i + 1 < css.length) {
        out += css[++i]
      } else if (ch === quote) {
        quote = ''
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      out += ch
      continue
    }
    if (ch === '/' && css[i + 1] === '*') {
      i += 2
      while (i < css.length && !(css[i] === '*' && css[i + 1] === '/')) i++
      i++ // skip '/'
      continue
    }
    out += ch
  }
  return out
}

export function expandCssTokens(raw, tokens = CSS_TOKENS) {
  const expanded = raw.replace(/\{\{([A-Z0-9_]+)\}\}/g, (match, name) => {
    if (!Object.prototype.hasOwnProperty.call(tokens, name)) {
      throw new Error('Unknown CSS placeholder: ' + match)
    }
    return tokens[name]
  })
  const leftover = expanded.match(/\{\{[^}]+\}\}/)
  if (leftover !== null) {
    throw new Error('Unexpanded CSS placeholder: ' + leftover[0])
  }
  return expanded
}

export function buildCss() {
  const parts = []
  for (const file of CSS_FILES) {
    const full = path.join(CSS_DIR, file)
    const raw = fs.readFileSync(full, 'utf8')
    const noComments = stripCssComments(raw)
    const expanded = expandCssTokens(noComments)
    // Remove line breaks inserted for human readability between/inside rules.
    const compact = expanded.replace(/\r?\n/g, '').trim()
    parts.push(compact)
  }
  return parts.join('')
}

function stripModuleSyntax(code, file) {
  const lines = code.replace(/\r\n/g, '\n').split('\n')
  const kept = []
  for (const line of lines) {
    if (/^\s*import\s+.+\s+from\s+['"]\.\/[^'"]+['"]\s*;?\s*$/.test(line)) continue
    if (/^\s*import\s+/.test(line)) {
      throw new Error('Disallowed external import in ' + file + ': ' + line)
    }
    kept.push(line.replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/, ''))
  }
  return kept.join('\n').trim()
}

export function buildRuntime() {
  const chunks = []
  for (const file of RUNTIME_FILES) {
    const full = path.join(RUNTIME_DIR, file)
    const raw = fs.readFileSync(full, 'utf8')
    const body = stripModuleSyntax(raw, file)
    chunks.push('// --- src/runtime/' + file + ' ---\n' + body)
  }
  return chunks.join('\n\n')
}

function indentBlock(text, spaces) {
  const pad = ' '.repeat(spaces)
  return text.split('\n').map((line) => (line === '' ? '' : pad + line)).join('\n')
}

export function buildClientSource() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const version = typeof pkg.version === 'string' ? pkg.version : '0.0.0'
  const css = buildCss()
  const runtime = buildRuntime()
  const template = fs.readFileSync(TEMPLATE_PATH, 'utf8').replace(/\r\n/g, '\n')
  const versionDecl = 'const PLUGIN_VERSION = ' + JSON.stringify(version)
  const cssDecl = 'const CSS = ' + JSON.stringify(css)
  const output = template
    .replace('    /* __VERSION__ */', indentBlock(versionDecl, 4))
    .replace('    /* __CSS__ */', indentBlock(cssDecl, 4))
    .replace('    /* __RUNTIME__ */', indentBlock(runtime, 4))
  return { output, css, version }
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const checkOnly = process.argv.includes('--check')
  const { output, css } = buildClientSource()
  if (checkOnly) {
    const existing = fs.existsSync(OUTPUT_PATH) ? fs.readFileSync(OUTPUT_PATH, 'utf8').replace(/\r\n/g, '\n') : ''
    if (existing !== output) {
      console.error('[build --check] lib/client.js is out of date with src/. Run `npm run build`.')
      process.exit(1)
    }
    console.log(`[build --check] OK (lib/client.js matches src/, CSS ${Buffer.byteLength(css, 'utf8')} B)`)
  } else {
    fs.writeFileSync(OUTPUT_PATH, output, 'utf8')
    console.log(`[build] wrote lib/client.js (${Buffer.byteLength(output, 'utf8')} B, CSS ${Buffer.byteLength(css, 'utf8')} B)`)
  }
}
