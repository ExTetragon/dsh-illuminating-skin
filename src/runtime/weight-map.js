// Weight map: remaps host literal font-weights onto the Google Sans Flex preset scale.
// Filters head mutations strictly to <style> and stylesheet <link> nodes, and validates
// cached CSSStyleRule entries against (selectorText, fontWeight, priority, wraps) so
// in-place CSSOM edits and equal-count rule replacements never serve stale weights.
import { DISABLED_ATTR, G, PLUGIN_ATTR, PLUGIN_ID, STYLE_ID, WEIGHTS_STYLE_ID } from './constants.js'
import { prefs } from './prefs.js'

export const WEIGHT_MAP = new Map([
  ['300', '250'], ['400', '350'], ['normal', '350'], ['500', '450'], ['510', '450'],
  ['600', '550'], ['650', '650'], ['700', '650'], ['bold', '650'], ['800', '850'], ['900', '850'],
])
export const WM_SKIP = /(?:^|[^\w.#-])(?:code|pre|kbd|samp)(?![\w-])|font-mono|code-block|_codeBlock|monaco-editor|cm-editor|cm-scroller|cm-content|xterm|katex|codicon|google-symbols|anthropicons/
export const WM_PSEUDO_EL = /::|:(?:before|after|first-line|first-letter)(?![\w-])/
export const WM_ROOTISH = /^(?:html|:root|body)(?![\w-])/

export function splitSelectorList(text) {
  const parts = []
  let depth = 0
  let quote = ''
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\\') { i++; continue }
    if (quote !== '') { if (c === quote) quote = ''; continue }
    if (c === '"' || c === "'") quote = c
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (c === ',' && depth === 0) {
      parts.push(text.slice(start, i).trim())
      start = i + 1
    }
  }
  parts.push(text.slice(start).trim())
  return parts.filter((p) => p !== '')
}

export function weightRuleLines(guard, selectorText, weight, important) {
  const decl = '{font-weight:' + weight + (important ? '!important' : '') + '}'
  const plain = []
  const pseudo = []
  for (const part of splitSelectorList(selectorText)) {
    if (part.indexOf('&') !== -1 || part[0] === '@' || WM_ROOTISH.test(part) || WM_SKIP.test(part)) continue
    if (WM_PSEUDO_EL.test(part)) pseudo.push(guard + ' ' + part)
    else plain.push(part)
  }
  const lines = []
  if (plain.length > 0) lines.push(guard + ' :is(' + plain.join(',') + ')' + decl)
  if (pseudo.length > 0) lines.push(pseudo.join(',') + decl)
  return lines
}

function isForeignStyleNode(node, outNode, mainStyleId) {
  if (node === null || node === undefined || node.nodeType !== 1) return false
  if (node === outNode || node.id === mainStyleId || node.id === WEIGHTS_STYLE_ID) return false
  const tag = (node.nodeName || '').toUpperCase()
  if (tag === 'STYLE') return true
  if (tag === 'LINK') {
    const rel = typeof node.getAttribute === 'function' ? (node.getAttribute('rel') || '') : (node.rel || '')
    return rel === '' || /\bstylesheet\b/i.test(rel)
  }
  return false
}

// Returns true only if at least one head mutation affects a foreign <style> or stylesheet <link>.
// Ignores <title>, <meta>, <link rel="icon">, <script>, and our own injected stylesheets.
export function isStyleHeadMutation(records, outNode, mainStyleId = STYLE_ID) {
  for (const m of records) {
    const target = m.target
    if (target === outNode || (outNode && typeof outNode.contains === 'function' && outNode.contains(target))) continue
    if (m.type === 'characterData') {
      const parent = target ? target.parentNode : null
      if (isForeignStyleNode(parent, outNode, mainStyleId)) return true
      continue
    }
    if (m.type === 'childList') {
      if (isForeignStyleNode(target, outNode, mainStyleId)) return true
      for (const list of [m.addedNodes, m.removedNodes]) {
        if (!list) continue
        for (const n of list) {
          if (isForeignStyleNode(n, outNode, mainStyleId)) return true
        }
      }
    }
  }
  return false
}

export function mountWeightMap() {
  const out = document.createElement('style')
  out.id = WEIGHTS_STYLE_ID
  out.setAttribute(PLUGIN_ATTR, PLUGIN_ID)
  document.head.appendChild(out)

  const cache = new WeakMap() // CSSStyleRule -> { sel, fw, imp, wrapsKey, lines }
  let last = null
  let frame = 0
  let disposed = false

  function groupHeader(rule) {
    if (typeof CSSMediaRule !== 'undefined' && rule instanceof CSSMediaRule) return '@media ' + (rule.media.mediaText || 'all')
    if (typeof CSSSupportsRule !== 'undefined' && rule instanceof CSSSupportsRule) return '@supports ' + rule.conditionText
    if (typeof CSSContainerRule !== 'undefined' && rule instanceof CSSContainerRule) {
      return '@container ' + (rule.containerName ? rule.containerName + ' ' : '') + (rule.containerQuery || rule.conditionText)
    }
    if (typeof CSSLayerBlockRule !== 'undefined' && rule instanceof CSSLayerBlockRule) return ''
    return null
  }

  function buildWrappedLines(sel, mapped, imp, wraps) {
    const lines = weightRuleLines(G, sel, mapped, imp)
    if (lines.length === 0) return null
    if (wraps.length === 0) return lines
    return lines.map((l) => wraps.join('{') + '{' + l + '}'.repeat(wraps.length))
  }

  function walk(rules, wraps, acc, depth) {
    const wrapsKey = wraps.length === 0 ? '' : wraps.join('\0')
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i]
      if (rule.selectorText !== undefined) {
        const fw = rule.style.fontWeight
        if (fw === '') continue
        const mapped = WEIGHT_MAP.get(fw)
        if (mapped === undefined) continue
        const sel = rule.selectorText
        const imp = rule.style.getPropertyPriority('font-weight') === 'important'
        let entry = cache.get(rule)
        if (
          entry === undefined ||
          entry.sel !== sel ||
          entry.fw !== fw ||
          entry.imp !== imp ||
          entry.wrapsKey !== wrapsKey
        ) {
          entry = { sel, fw, imp, wrapsKey, lines: buildWrappedLines(sel, mapped, imp, wraps) }
          cache.set(rule, entry)
        }
        if (entry.lines !== null) {
          for (let k = 0; k < entry.lines.length; k++) acc.add(entry.lines[k])
        }
      } else if (rule.styleSheet && depth < 4) {
        try { walk(rule.styleSheet.cssRules, wraps, acc, depth + 1) } catch (_) { /* cross-origin */ }
      } else if (rule.cssRules && rule.type !== 7) {
        const header = groupHeader(rule)
        if (header === null) continue
        walk(rule.cssRules, header === '' ? wraps : wraps.concat(header), acc, depth + 1)
      }
    }
  }

  function scan() {
    frame = 0
    if (disposed) return
    if (
      !prefs.readWeightMap() ||
      document.body.getAttribute('data-is-mode') === 'yielded' ||
      document.body.getAttribute('data-is-mode') === 'disabled' ||
      document.documentElement.hasAttribute('data-is-yielded') ||
      document.documentElement.hasAttribute(DISABLED_ATTR) ||
      document.documentElement.hasAttribute('data-dsh-skin')
    ) {
      if (last !== '') { last = ''; out.textContent = '' }
      return
    }
    const acc = new Set()
    const sheets = document.styleSheets
    for (let i = 0; i < sheets.length; i++) {
      const sheet = sheets[i]
      const owner = sheet.ownerNode
      if (owner === out || (owner !== null && owner.id === STYLE_ID)) continue
      if (sheet.disabled) continue
      let rules
      try { rules = sheet.cssRules } catch (_) { continue }
      if (rules === null) continue
      walk(rules, [], acc, 0)
    }
    const text = '/* dsh-illuminating-skin: weight map, ' + acc.size + ' rules */\n' + Array.from(acc).join('\n')
    if (text === last) return
    last = text
    out.textContent = text
  }

  function schedule() {
    if (disposed || frame !== 0) return
    frame = window.requestAnimationFrame(scan)
  }

  const headObserver = new MutationObserver((records) => {
    if (!disposed && isStyleHeadMutation(records, out, STYLE_ID)) schedule()
  })
  headObserver.observe(document.head, { childList: true, subtree: true, characterData: true })
  const bodyObserver = new MutationObserver((records) => {
    if (disposed) return
    for (const m of records) {
      for (const list of [m.addedNodes, m.removedNodes]) {
        for (const n of list) {
          if (isForeignStyleNode(n, out, STYLE_ID)) { schedule(); return }
        }
      }
    }
  })
  bodyObserver.observe(document.body, { childList: true })
  const yieldObserver = new MutationObserver(schedule)
  yieldObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-is-yielded', DISABLED_ATTR, 'data-dsh-skin'] })
  const unsubPrefs = prefs.subscribe((_, key) => {
    if (!disposed && (key === 'weightMap' || key === 'enabled' || key === 'reset' || key === 'storage' || key === 'dsh-illuminating-skin:weight-map' || key === 'dsh-illuminating-skin:enabled')) {
      schedule()
    }
  })
  const onLoad = (e) => {
    const target = e.target
    if (!disposed && isForeignStyleNode(target, out, STYLE_ID)) schedule()
  }
  document.addEventListener('load', onLoad, true)

  scan()

  return () => {
    disposed = true
    headObserver.disconnect()
    bodyObserver.disconnect()
    yieldObserver.disconnect()
    unsubPrefs()
    document.removeEventListener('load', onLoad, true)
    if (frame !== 0) { window.cancelAnimationFrame(frame); frame = 0 }
    if (out.parentNode !== null) out.parentNode.removeChild(out)
  }
}
