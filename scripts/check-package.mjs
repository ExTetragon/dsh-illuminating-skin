#!/usr/bin/env node
// Lean package manifest & files whitelist check.
// Usage: node scripts/check-package.mjs

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))

const errors = []
const pkg = readJson('package.json')
const skin = readJson('skin.json')

if (pkg.dsh?.manifestVersion !== 1) errors.push('package.json: dsh.manifestVersion must be 1')
if (skin.package !== pkg.name) errors.push(`skin.json package (${skin.package}) !== package.json name (${pkg.name})`)
if (!fs.existsSync(path.join(ROOT, 'cordis.patch.yml'))) errors.push('Missing cordis.patch.yml')

const forbidden = new Set(['src', 'scripts', 'test', '.github', 'HANDOFF.md'])
const filesList = Array.isArray(pkg.files) ? pkg.files : []
for (const f of filesList) {
  const clean = f.replace(/^\.\//, '').replace(/\/.*$/, '')
  if (forbidden.has(clean)) errors.push(`package.json files whitelist must not include "${f}"`)
}
for (const required of ['lib', 'cordis.patch.yml', 'skin.json']) {
  if (!filesList.includes(required)) errors.push(`package.json files whitelist missing "${required}"`)
}

if (errors.length > 0) {
  for (const err of errors) console.error('[check-package] FAIL:', err)
  process.exit(1)
}
console.log('[check-package] OK')
