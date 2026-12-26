#!/usr/bin/env node
// Zero-dependency ESM builder:
//  - compiles src/css/* + src/shared/* + src/runtime/* into lib/client.js
//  - compiles src/shared/* + src/host/* into lib/index.js
// Usage: node scripts/build.mjs [--check]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CSS_FILES, CSS_TOKENS } from '../src/css/tokens.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const CSS_DIR = path.join(ROOT, 'src', 'css')
const SHARED_DIR = path.join(ROOT, 'src', 'shared')
const RUNTIME_DIR = path.join(ROOT, 'src', 'runtime')
const HOST_DIR = path.join(ROOT, 'src', 'host')
const TEMPLATE_PATH = path.join(ROOT, 'src', 'client.template.js')
const CLIENT_OUTPUT_PATH = path.join(ROOT, 'lib', 'client.js')
const HOST_OUTPUT_PATH = path.join(ROOT, 'lib', 'index.js')

export const SHARED_FILES = [
  'usage-core.js',
  'home-stats-core.js',
]

export const RUNTIME_FILES = [
  'constants.js',
  'surface.js',
  'prefs.js',
  'i18n.js',
  'icons.js',
  'session-stats.js',
  'dom-bus.js',
  'mode-detector.js',
  'window-title.js',
  'glow-switcher.js',
  'header-band.js',
  'composer-mic.js',
  'composer-dock.js',
  'smooth-caret.js',
  'brand-menu.js',
  'sidebar-pins.js',
  'views-more.js',
  'weight-map.js',
  'effort-engine.js',
  'model-directory.js',
  'model-picker.js',
  'usage-bridge.js',
  'usage-client.js',
  'context-pulse.js',
  'home-guide.js',
  'settings-usage.js',
  'settings-page.js',
]

export const HOST_FILES = [
  'usage-sources.js',
  'source-antigravity.js',
  'source-ccswitch.js',
  'usage-config-store.js',
  'usage-credentials.js',
  'usage-store.js',
  'home-stats.js',
  'index.js',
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
    const compact = expanded.replace(/\r?\n/g, '').trim()
    parts.push(compact)
  }
  return parts.join('')
}

function stripLocalImportsAndExports(code, file, options = {}) {
  const normalized = code.replace(/\r\n/g, '\n')
  const nodeImports = options.nodeImports || null
  const keepExports = options.keepExports === true

  // Match top-level static import declarations (single-line or multi-line).
  let body = normalized.replace(
    /^import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]\s*;?\s*$/gm,
    (full, clause, specifier) => {
      if (specifier.startsWith('./') || specifier.startsWith('../shared/')) {
        return ''
      }
      if (nodeImports && specifier.startsWith('node:')) {
        const entry = nodeImports.get(specifier) || { defaultName: null, named: new Set() }
        const trimmed = clause.trim()
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          const inner = trimmed.slice(1, -1)
          for (const part of inner.split(',')) {
            const clean = part.trim()
            if (clean) entry.named.add(clean)
          }
        } else if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(trimmed)) {
          if (entry.defaultName && entry.defaultName !== trimmed) {
            throw new Error('Conflicting default import for ' + specifier + ' in ' + file)
          }
          entry.defaultName = trimmed
        } else {
          throw new Error('Unsupported node import clause in ' + file + ': ' + full)
        }
        nodeImports.set(specifier, entry)
        return ''
      }
      throw new Error('Disallowed external import in ' + file + ': ' + full)
    },
  )

  if (!keepExports) {
    // Strip re-export blocks (`export { a, b }`) inside concatenated bundles.
    body = body.replace(/^export\s*\{[\s\S]*?\}\s*;?\s*$/gm, '')
    // Strip leading `export ` keyword from declarations.
    body = body.replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, '')
  }

  return body.trim()
}

export function buildRuntime() {
  const chunks = []
  for (const file of SHARED_FILES) {
    const raw = fs.readFileSync(path.join(SHARED_DIR, file), 'utf8')
    const body = stripLocalImportsAndExports(raw, 'shared/' + file)
    chunks.push('// --- src/shared/' + file + ' ---\n' + body)
  }
  for (const file of RUNTIME_FILES) {
    const raw = fs.readFileSync(path.join(RUNTIME_DIR, file), 'utf8')
    const body = stripLocalImportsAndExports(raw, 'runtime/' + file)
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
    .replace('    /* __VERSION__ */', () => indentBlock(versionDecl, 4))
    .replace('    /* __CSS__ */', () => indentBlock(cssDecl, 4))
    .replace('    /* __RUNTIME__ */', () => indentBlock(runtime, 4))
  return { output, css, version }
}

export function buildHostSource() {
  const nodeImports = new Map()
  const chunks = []
  for (const file of SHARED_FILES) {
    const raw = fs.readFileSync(path.join(SHARED_DIR, file), 'utf8')
    const body = stripLocalImportsAndExports(raw, 'shared/' + file, { nodeImports, keepExports: false })
    chunks.push('// --- src/shared/' + file + ' ---\n' + body)
  }
  for (const file of HOST_FILES) {
    const raw = fs.readFileSync(path.join(HOST_DIR, file), 'utf8')
    const keepExports = file === 'index.js'
    const body = stripLocalImportsAndExports(raw, 'host/' + file, { nodeImports, keepExports })
    chunks.push('// --- src/host/' + file + ' ---\n' + body)
  }

  const importLines = []
  for (const specifier of [...nodeImports.keys()].sort()) {
    const entry = nodeImports.get(specifier)
    const parts = []
    if (entry.defaultName) parts.push(entry.defaultName)
    if (entry.named.size > 0) parts.push('{ ' + [...entry.named].sort().join(', ') + ' }')
    importLines.push('import ' + parts.join(', ') + " from '" + specifier + "'")
  }

  const header = [
    '// dsh-illuminating-skin — HOST half.',
    '// GENERATED FILE — built from src/shared/* + src/host/* via `npm run build` (`scripts/build.mjs`).',
    '// Do not edit lib/index.js directly; edit src/ and rebuild.',
    '',
    ...importLines,
    '',
  ].join('\n')

  return { output: header + chunks.join('\n\n') + '\n' }
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const checkOnly = process.argv.includes('--check')
  const { output: clientOutput, css } = buildClientSource()
  const { output: hostOutput } = buildHostSource()
  if (checkOnly) {
    const existingClient = fs.existsSync(CLIENT_OUTPUT_PATH) ? fs.readFileSync(CLIENT_OUTPUT_PATH, 'utf8').replace(/\r\n/g, '\n') : ''
    const existingHost = fs.existsSync(HOST_OUTPUT_PATH) ? fs.readFileSync(HOST_OUTPUT_PATH, 'utf8').replace(/\r\n/g, '\n') : ''
    let ok = true
    if (existingClient !== clientOutput) {
      console.error('[build --check] lib/client.js is out of date with src/. Run `npm run build`.')
      ok = false
    }
    if (existingHost !== hostOutput) {
      console.error('[build --check] lib/index.js is out of date with src/. Run `npm run build`.')
      ok = false
    }
    if (!ok) process.exit(1)
    console.log(`[build --check] OK (lib/client.js + lib/index.js match src/, CSS ${Buffer.byteLength(css, 'utf8')} B)`)
  } else {
    fs.writeFileSync(CLIENT_OUTPUT_PATH, clientOutput, 'utf8')
    fs.writeFileSync(HOST_OUTPUT_PATH, hostOutput, 'utf8')
    console.log(
      `[build] wrote lib/client.js (${Buffer.byteLength(clientOutput, 'utf8')} B, CSS ${Buffer.byteLength(css, 'utf8')} B) + lib/index.js (${Buffer.byteLength(hostOutput, 'utf8')} B)`,
    )
  }
}
