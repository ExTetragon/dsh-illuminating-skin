import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { DSW_ICONS, spriteIconHtml } from '../src/runtime/icons.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const RUNTIME_DIR = path.resolve(__dirname, '..', 'src', 'runtime')

describe('DSH native icon sprite reuse', () => {
  it('maps every icon key to a valid #dsw-icon-* symbol id and renders clean sprite markup', () => {
    for (const [key, symbolId] of Object.entries(DSW_ICONS)) {
      assert.match(symbolId, /^dsw-icon-[a-z0-9-]+-regular$/u, `symbol id for ${key}`)
      const html = spriteIconHtml(key, { className: 'test-ico', size: 14 })
      assert.ok(html.includes(`href="#${symbolId}"`))
      assert.ok(html.includes('aria-hidden="true"'))
      assert.ok(html.includes('class="test-ico"'))
    }
    assert.throws(() => spriteIconHtml('nonexistent'), /Unknown DSW icon key/)
  })

  it('prevents accidental hand-drawn inline SVGs outside approved bespoke exceptions', () => {
    // Only icons.js (sprite wrapper) and explicitly documented bespoke artwork
    // in brand-menu.js (DeepSeek whale emblem + DS-Bot inbox tray fallback)
    // may contain raw <svg literals in src/runtime/.
    const ALLOWED_RAW_SVG_COUNTS = new Map([
      ['icons.js', 1],
      ['brand-menu.js', 2],
    ])
    for (const file of fs.readdirSync(RUNTIME_DIR).filter((f) => f.endsWith('.js'))) {
      const src = fs.readFileSync(path.join(RUNTIME_DIR, file), 'utf8')
      const matches = src.match(/<svg\b/gi) || []
      const limit = ALLOWED_RAW_SVG_COUNTS.get(file) || 0
      assert.ok(
        matches.length <= limit,
        `src/runtime/${file} has ${matches.length} raw <svg tags (allowed: ${limit}); reuse spriteIconHtml() from icons.js`,
      )
    }
  })
})
