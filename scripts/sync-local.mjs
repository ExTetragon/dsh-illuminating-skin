#!/usr/bin/env node
// Safe one-way whitelist sync from this repo to the local DSH running plugin directory.
// Never deletes extra files (such as HANDOFF.md) in the target directory.
// Usage: node scripts/sync-local.mjs [--target <path>] [--check]

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DEFAULT_TARGET = process.env.DSH_SKIN_TARGET || 'F:\\dsh\\home\\plugins\\dsh-illuminating-skin'

const SYNC_FILES = [
  'lib/client.js',
  'lib/index.js',
  'package.json',
  'cordis.patch.yml',
  'skin.json',
  'locale/zh.json',
  'locale/en.json',
  'assets/icon-180.png',
  'README.md',
  'CHANGELOG.md',
]

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

const args = process.argv.slice(2)
const checkOnly = args.includes('--check')
const targetIdx = args.indexOf('--target')
const targetDir = targetIdx !== -1 && args[targetIdx + 1] ? path.resolve(args[targetIdx + 1]) : DEFAULT_TARGET

if (!fs.existsSync(targetDir)) {
  console.error('[sync-local] target directory does not exist:', targetDir)
  process.exit(1)
}

let ok = true
for (const rel of SYNC_FILES) {
  const src = path.join(ROOT, rel)
  const dst = path.join(targetDir, rel)
  if (!fs.existsSync(src)) {
    console.error('[sync-local] missing source file:', rel)
    ok = false
    continue
  }
  const srcHash = sha256(src)
  if (checkOnly) {
    if (!fs.existsSync(dst) || sha256(dst) !== srcHash) {
      console.error('[sync-local --check] MISMATCH:', rel)
      ok = false
    } else {
      console.log('[sync-local --check] OK', rel, srcHash.slice(0, 16))
    }
    continue
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  fs.copyFileSync(src, dst)
  const dstHash = sha256(dst)
  if (dstHash !== srcHash) {
    console.error('[sync-local] COPY VERIFY FAILED:', rel)
    ok = false
  } else {
    console.log('[sync-local] SYNCED', rel, dstHash.slice(0, 16))
  }
}

if (!ok) process.exit(1)
console.log(checkOnly ? '[sync-local --check] ALL MATCH' : '[sync-local] ALL SYNCED & VERIFIED')
