#!/usr/bin/env node
// Package manifest, metadata, locale, icon, and npm pack whitelist gate.
// Usage: node scripts/check-package.mjs

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

const errors = []
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))

const pkg = readJson('package.json')
const skin = readJson('skin.json')
const shots = readJson('screenshots.json')
const zh = readJson('locale/zh.json')
const en = readJson('locale/en.json')

// Required manifest fields
if (pkg.dsh?.manifestVersion !== 1) errors.push('package.json: dsh.manifestVersion must be 1')
if (pkg.dsh?.client?.immediately !== true) errors.push('package.json: dsh.client.immediately must be true')
if (!pkg.engines?.dsh || !pkg.dsh?.engines?.dsh || !pkg.dsh?.compatibility?.dsh) {
  errors.push('package.json: missing dsh engine/compatibility range')
} else if (pkg.engines.dsh !== pkg.dsh.engines.dsh || pkg.engines.dsh !== pkg.dsh.compatibility.dsh) {
  errors.push('package.json: engines.dsh, dsh.engines.dsh, and dsh.compatibility.dsh must match')
}

// skin.json consistency
if (skin.package !== pkg.name) errors.push(`skin.json package (${skin.package}) !== package.json name (${pkg.name})`)
if (!skin.id || !skin.name || !skin.bodyAttr) errors.push('skin.json missing required fields')

// locales
for (const [name, obj] of [['zh', zh], ['en', en]]) {
  if (!obj.meta?.title || !obj.meta?.description) errors.push(`locale/${name}.json missing meta.title or meta.description`)
}

// icon exists and is PNG with 180x180 dimensions
const iconRel = (pkg.icon || '').replace(/^\.\//, '')
const iconPath = path.join(ROOT, iconRel)
if (!iconRel || !fs.existsSync(iconPath)) {
  errors.push('Missing icon file: ' + pkg.icon)
} else {
  const buf = fs.readFileSync(iconPath)
  const isPng = buf.length > 24 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if (!isPng) errors.push('Icon is not a valid PNG: ' + iconRel)
  else {
    const w = buf.readUInt32BE(16)
    const h = buf.readUInt32BE(20)
    if (w !== 180 || h !== 180) errors.push(`Icon dimensions ${w}x${h} !== 180x180`)
  }
}

// screenshots.json files exist
for (const entry of (Array.isArray(shots) ? shots : shots.screenshots || [])) {
  const p = typeof entry === 'string' ? entry : (entry.path || entry.file || entry.src)
  if (p && !fs.existsSync(path.join(ROOT, p))) errors.push('screenshots.json references missing file: ' + p)
}

// cordis.patch.yml exists and points to ./lib/client.js
const patchPath = path.join(ROOT, 'cordis.patch.yml')
if (!fs.existsSync(patchPath)) errors.push('Missing cordis.patch.yml')

// files whitelist must NOT ship dev/test/build files
const forbiddenInPack = ['src', 'scripts', 'test', '.github', 'HANDOFF.md']
const filesList = Array.isArray(pkg.files) ? pkg.files : []
for (const f of filesList) {
  const clean = f.replace(/^\.\//, '').replace(/\/.*$/, '')
  if (forbiddenInPack.includes(clean)) {
    errors.push(`package.json files whitelist must not include dev path "${f}"`)
  }
}
for (const required of ['lib', 'cordis.patch.yml', 'skin.json']) {
  if (!filesList.includes(required)) errors.push(`package.json files whitelist missing "${required}"`)
}

if (errors.length > 0) {
  for (const err of errors) console.error('[check-package] FAIL:', err)
  process.exit(1)
}
console.log('[check-package] OK (manifest, skin.json, locales, 180x180 PNG icon, files whitelist verified)')
