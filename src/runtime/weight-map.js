// Weight map: remaps host literal font-weights onto the Google Sans Flex preset scale.
import { DISABLED_ATTR, G, PLUGIN_ATTR, PLUGIN_ID, STYLE_ID, WEIGHTS_STYLE_ID } from './constants.js'
import { prefs } from './prefs.js'

const WEIGHT_MAP = new Map([
  ['300', '250'], ['400', '350'], ['normal', '350'], ['500', '450'], ['510', '450'],
  ['600', '550'], ['650', '650'], ['700', '650'], ['bold', '650'], ['800', '850'], ['900', '850'],
])
const WM_SKIP = /(?:^|[^\w.#-])(?:code|pre|kbd|samp)(?![\w-])|font-mono|code-block|_codeBlock|monaco-editor|cm-editor|cm-scroller|cm-content|xterm|katex|codicon|google-symbols|anthropicons/
const WM_PSEUDO_EL = /::|:(?:before|after|first-line|first-letter)(?![\w-])/
const WM_ROOTISH = /^(?:html|:root|body)(?![\w-])/

function splitSelectorList(text) {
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

function weightRuleLines(guard, selectorText, weight, important) {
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

function isForeignStyleNode(node, outNode) {
  if (!node || node.nodeType !== 1 || node === outNode || node.id === STYLE_ID || node.id === WEIGHTS_STYLE_ID) return false
  const tag = node.nodeName
  if (tag === 'STYLE') return true
  if (tag === 'LINK') {
    const rel = node.getAttribute('rel') || ''
    return rel === '' || /\bstylesheet\b/i.test(rel)
  }
  return false
}

function isStyleHeadMutation(records, outNode) {
  for (const m of records) {
    const target = m.target
    if (target === outNode || outNode.contains(target)) continue
    if (m.type === 'characterData') {
      if (isForeignStyleNode(target?.parentNode, outNode)) return true
      continue
    }
    if (m.type === 'childList') {
      if (isForeignStyleNode(target, outNode)) return true
      for (const list of [m.addedNodes, m.removedNodes]) {
        for (const n of list) if (isForeignStyleNode(n, outNode)) return true
      }
    }
  }
  return false
}

export function mountWeightMap(bus) {
  const out = document.createElement('style')
  out.id = WEIGHTS_STYLE_ID
  out.setAttribute(PLUGIN_ATTR, PLUGIN_ID)
  document.head.appendChild(out)

  let last = null
  let frame = 0
  let disposed = false

  function groupHeader(rule) {
    if (rule instanceof CSSMediaRule) return '@media ' + (rule.media.mediaText || 'all')
    if (rule instanceof CSSSupportsRule) return '@supports ' + rule.conditionText
    if (typeof CSSContainerRule !== 'undefined' && rule instanceof CSSContainerRule) {
      return '@container ' + (rule.containerName ? rule.containerName + ' ' : '') + (rule.containerQuery || rule.conditionText)
    }
    if (typeof CSSLayerBlockRule !== 'undefined' && rule instanceof CSSLayerBlockRule) return ''
    return null
  }

  function walk(rules, wraps, acc, depth) {
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i]
      if (rule.selectorText !== undefined) {
        const mapped = WEIGHT_MAP.get(rule.style.fontWeight)
        if (mapped === undefined) continue
        const imp = rule.style.getPropertyPriority('font-weight') === 'important'
        const lines = weightRuleLines(G, rule.selectorText, mapped, imp)
        for (const l of lines) {
          acc.add(wraps.length === 0 ? l : wraps.join('{') + '{' + l + '}'.repeat(wraps.length))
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
    const mode = document.body.getAttribute('data-is-mode')
    if (
      !prefs.readWeightMap() ||
      prefs.readFontPreset() !== 'google-sans' ||
      mode === 'yielded' ||
      mode === 'disabled' ||
      document.documentElement.hasAttribute('data-is-yielded') ||
      document.documentElement.hasAttribute(DISABLED_ATTR) ||
      document.documentElement.hasAttribute('data-dsh-skin')
    ) {
      if (last !== '') { last = ''; out.textContent = '' }
      return
    }
    const acc = new Set()
    for (const sheet of document.styleSheets) {
      const owner = sheet.ownerNode
      if (owner === out || owner?.id === STYLE_ID || sheet.disabled) continue
      let rules
      try { rules = sheet.cssRules } catch (_) { continue }
      if (rules) walk(rules, [], acc, 0)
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
    if (!disposed && isStyleHeadMutation(records, out)) schedule()
  })
  headObserver.observe(document.head, { childList: true, subtree: true, characterData: true })

  const unsubBus = bus.subscribe(['mode', 'yield'], schedule, 60)
  const unsubPrefs = prefs.subscribe((_, key) => {
    if (!disposed && (key === 'weightMap' || key === 'fontPreset' || key === 'enabled' || key === 'reset' || key === 'storage' || key === 'dsh-illuminating-skin:weight-map' || key === 'dsh-illuminating-skin:font-preset' || key === 'dsh-illuminating-skin:enabled')) {
      schedule()
    }
  })
  const onLoad = (e) => { if (!disposed && isForeignStyleNode(e.target, out)) schedule() }
  document.addEventListener('load', onLoad, true)

  scan()

  return () => {
    disposed = true
    headObserver.disconnect()
    unsubBus()
    unsubPrefs()
    document.removeEventListener('load', onLoad, true)
    if (frame !== 0) { window.cancelAnimationFrame(frame); frame = 0 }
    if (out.parentNode !== null) out.remove()
  }
}
