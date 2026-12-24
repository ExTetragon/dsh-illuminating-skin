// Smooth composer caret controller (Standalone + DS-Bot).
// Paints a glow-synced gliding caret overlay at the collapsed selection rect
// inside [data-composer-input] while keeping native caret safety invariants:
// - Never suppresses native caret unless [data-is-caret-active] is set.
// - Instantly restores native caret on IME composition, selected command chip,
//   non-collapsed selection, window blur, reduced motion, foreign caret plugin,
//   skin yield/disable, or unmount.
// - Ignores chat-stream scrolls and unfocused DOM noise (0 idle callbacks).
import { CARET_ACTIVE_ATTR, DISABLED_ATTR, PLUGIN_ATTR, PLUGIN_ID, SMOOTH_CARET_ATTR } from './constants.js'
import { SMOOTH_CARET_KEY, prefs } from './prefs.js'

const COMPOSER_INPUT_SEL = '[data-composer-input]'
const COMPOSER_SCROLL_SEL = '[data-input-scroll]'
const COMPOSER_CARD_SEL = '[data-composer-card]'
const EDIT_STATE_ATTRS = new Set(['aria-disabled', 'contenteditable', 'data-composer-composing', 'data-composer-chip-selected'])

export function isForeignCaretAttribute(name) {
  if (typeof name !== 'string') return false
  const lower = name.toLowerCase()
  if (!lower.startsWith('data-') || lower.startsWith('data-is-')) return false
  return lower.includes('caret')
}

export function hasForeignCaretIn(scope) {
  if (!scope || scope.nodeType !== 1) return false
  if (scope.attributes) {
    for (const attr of scope.attributes) {
      if (isForeignCaretAttribute(attr.name)) return true
    }
  }
  if (typeof scope.querySelectorAll === 'function') {
    for (const el of scope.querySelectorAll('*')) {
      if (!el.attributes) continue
      for (const attr of el.attributes) {
        if (isForeignCaretAttribute(attr.name)) return true
      }
    }
  }
  return false
}

export function shouldJumpCaret(prevX, prevY, nextX, nextY) {
  if (Number.isNaN(prevX) || Number.isNaN(prevY)) return true
  return Math.abs(nextY - prevY) > 2
}

export function shouldHandleScrollEvent(target, activeInput, activeScroll) {
  if (activeInput === null || activeInput === undefined) return false
  if (target === null || target === undefined) return false
  if (target === activeScroll || target === activeInput) return true
  if (typeof target.contains === 'function' && target.contains(activeInput)) return true
  return false
}

function caretAnchorFor(input) {
  let node = input.parentElement
  while (node !== null && node !== document.body) {
    if (window.getComputedStyle(node).position !== 'static') return node
    node = node.parentElement
  }
  return input.parentElement
}

function caretScopeFor(input) {
  return (
    input.closest(COMPOSER_CARD_SEL) ||
    input.closest(COMPOSER_SCROLL_SEL) ||
    input.parentElement
  )
}

function isForeignCaretMutation(records) {
  for (const r of records) {
    if (r.type === 'attributes') {
      if (isForeignCaretAttribute(r.attributeName)) return true
      continue
    }
    if (r.type !== 'childList') continue
    for (const list of [r.addedNodes, r.removedNodes]) {
      if (!list) continue
      for (const node of list) {
        if (node && node.nodeType === 1 && hasForeignCaretIn(node)) return true
      }
    }
  }
  return false
}

// Lexical can put the selection on a paragraph boundary, where Chromium
// gives the collapsed Range no box. Measure the adjacent text endpoint
// without modifying the selection or inserting markers in the editor.
function boundaryRect(node, at) {
  for (const before of [false, true]) {
    let child = node.childNodes[before ? at - 1 : at]
    while (child?.nodeType === 1) {
      if (child.tagName === 'BR') {
        if (before) break
        const box = child.getBoundingClientRect()
        return box.height > 0 ? box : null
      }
      if (child.contentEditable === 'false') {
        const boxes = child.getClientRects()
        const box = boxes[before ? boxes.length - 1 : 0]
        if (!box || !box.height) return null
        const rtl = window.getComputedStyle(node).direction === 'rtl'
        return { left: before !== rtl ? box.right : box.left, top: box.top, height: box.height }
      }
      child = before ? child.lastChild : child.firstChild
    }
    if (child?.nodeType !== 3 || child.length === 0) continue
    const edge = node.ownerDocument.createRange()
    edge.setStart(child, before ? child.length : 0)
    edge.collapse(true)
    const box = edge.getBoundingClientRect()
    if (box.height > 0) return box
  }
  return null
}

function measureCaret(input) {
  const selection = window.getSelection()
  if (selection === null || selection.rangeCount === 0 || !selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  if (!input.contains(range.commonAncestorContainer)) return null
  const style = window.getComputedStyle(input)
  const lineHeight = Number.parseFloat(style.lineHeight)
  const rects = range.getClientRects()
  let rect = rects.length > 0 ? rects[rects.length - 1] : range.getBoundingClientRect()
  let fallbackBlock = false
  let emptySurface = false
  if (rect.height === 0) {
    const node = range.startContainer
    const candidate = node.nodeType === 1 ? boundaryRect(node, range.startOffset) : null
    if (candidate !== null) {
      rect = candidate
    } else {
      const element = node.nodeType === 1 ? node : node.parentElement
      const block = (element && element.closest('p, li, blockquote, h1, h2, h3, h4, h5, h6')) || input.firstElementChild || input
      // Only estimate an empty line. Never hide the native caret when an
      // unresolved boundary could be anywhere within non-empty content.
      if (block.textContent || block.querySelector('[contenteditable="false"],img,svg')) return null
      rect = block.getBoundingClientRect()
      fallbackBlock = true
      emptySurface = block === input
    }
  }
  if (rect.height === 0) return null
  const lineBox = Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : Math.max(rect.height, 16)
  const fontSize = Number.parseFloat(style.fontSize)
  const fontHeight = Number.isFinite(fontSize) && fontSize > 0 ? fontSize * 1.2 : 16
  const glyphHeight = rect.height > 0 && rect.height < lineBox ? rect.height : fontHeight
  const height = Math.max(1, Math.min(glyphHeight, lineBox))
  let left = rect.left
  let top
  if (emptySurface) {
    left += (Number.parseFloat(style.paddingLeft) || 0) + input.clientLeft
    const lineTop = rect.top + (Number.parseFloat(style.paddingTop) || 0) + input.clientTop
    top = lineTop + (lineBox - height) / 2
  } else if (fallbackBlock) {
    top = rect.top + (lineBox - height) / 2
  } else {
    top = rect.top + (rect.height - height) / 2
  }
  return { left, top, height }
}

export function createSmoothCaretController(bus) {
  let compat = Object.freeze({ status: 'unknown', missing: [] })
  const compatListeners = new Set()

  let installed = false
  let caretEl = null
  let caretAnchor = null
  let caretInput = null
  let composingInput = null
  let caretScroll = null
  let caretAnchorObserver = null
  let foreignObserver = null
  let foreignScope = null
  let probeInput = null
  let paintFrame = 0
  let jumpFrame = 0
  let idleTimer = 0
  let lastX = Number.NaN
  let lastY = Number.NaN
  let motionQuery = null

  function isSkinActive() {
    if (typeof document === 'undefined' || !document.body || !document.documentElement) return false
    const mode = document.body.getAttribute('data-is-mode')
    return (
      (mode === 'standalone' || mode === 'bot') &&
      !document.documentElement.hasAttribute('data-is-yielded') &&
      !document.documentElement.hasAttribute(DISABLED_ATTR) &&
      !document.documentElement.hasAttribute('data-dsh-skin')
    )
  }

  function prefersReducedMotion() {
    return motionQuery !== null && motionQuery.matches === true
  }

  function isEffective() {
    return (
      isSkinActive() &&
      prefs.readSmoothCaret() &&
      !prefersReducedMotion() &&
      compat.status !== 'missing' &&
      compat.status !== 'yielded'
    )
  }

  function setCompat(next) {
    if (
      next.status === compat.status &&
      next.missing.length === compat.missing.length &&
      next.missing.every((v, i) => v === compat.missing[i])
    ) {
      return
    }
    compat = Object.freeze({ status: next.status, missing: Object.freeze([...next.missing]) })
    for (const fn of [...compatListeners]) {
      try { fn(compat) } catch (error) { /* isolate */ }
    }
    syncBodyAttr()
    if (!isEffective()) dropCaret()
    else if (isComposerFocused()) schedulePaint()
  }

  function syncBodyAttr() {
    if (typeof document === 'undefined' || !document.body) return
    if (isEffective()) {
      if (!document.body.hasAttribute(SMOOTH_CARET_ATTR)) document.body.setAttribute(SMOOTH_CARET_ATTR, '')
    } else if (document.body.hasAttribute(SMOOTH_CARET_ATTR)) {
      document.body.removeAttribute(SMOOTH_CARET_ATTR)
    }
  }

  function hideCaret() {
    if (caretInput !== null && caretInput.hasAttribute(CARET_ACTIVE_ATTR)) {
      caretInput.removeAttribute(CARET_ACTIVE_ATTR)
    }
    if (caretEl !== null) caretEl.classList.remove('is-on', 'is-typing')
    if (idleTimer !== 0) { window.clearTimeout(idleTimer); idleTimer = 0 }
    lastX = Number.NaN
    lastY = Number.NaN
  }

  const onCaretResize = () => {
    if (installed && isEffective() && isComposerFocused()) schedulePaint()
  }

  function dropCaret() {
    hideCaret()
    if (caretInput !== null) {
      bus.unobserveResize(caretInput, onCaretResize)
    }
    if (caretEl !== null && caretEl.parentNode !== null) caretEl.parentNode.removeChild(caretEl)
    caretEl = null
    caretAnchor = null
    caretInput = null
    caretScroll = null
    if (caretAnchorObserver !== null) caretAnchorObserver.disconnect()
  }

  function observeForeignScope(scope) {
    if (typeof MutationObserver !== 'function' || foreignScope === scope) return
    if (foreignObserver !== null) foreignObserver.disconnect()
    foreignScope = scope
    if (!scope || scope.nodeType !== 1) return
    if (foreignObserver === null) {
      foreignObserver = new MutationObserver((records) => {
        if (!installed) return
        if (isForeignCaretMutation(records)) probeNow()
        // A command chip is selected on keydown, long before keyup.
        // Lexical can also change editability without a selection event.
        for (const record of records) {
          if (record.type !== 'attributes' || !EDIT_STATE_ATTRS.has(record.attributeName)) continue
          const input = record.target
          if (input !== caretInput && input !== activeComposerElement()) continue
          if (input !== document.activeElement || suppressOverlay(input)) hideCaret()
          else if (isEffective()) schedulePaint()
          break
        }
      })
    }
    foreignObserver.observe(scope, { childList: true, subtree: true, attributes: true })
  }

  function activeComposerElement() {
    const el = document.activeElement
    if (el && el.nodeType === 1 && typeof el.matches === 'function' && el.matches(COMPOSER_INPUT_SEL)) {
      return el
    }
    return null
  }

  function isComposerFocused() {
    return activeComposerElement() !== null
  }

  function probeNow() {
    if (prefersReducedMotion()) {
      observeForeignScope(null)
      setCompat({ status: 'reduced-motion', missing: [] })
      return compat
    }
    const input = activeComposerElement() || document.querySelector(COMPOSER_INPUT_SEL)
    const missing = []
    let foreign = false
    if (input !== null) {
      const scroll = input.closest(COMPOSER_SCROLL_SEL)
      if (scroll === null) missing.push('composer-scroll')
      const anchor = caretAnchorFor(input)
      if (
        anchor === null ||
        anchor === scroll ||
        window.getComputedStyle(anchor).position === 'static' ||
        (scroll !== null && !scroll.contains(anchor))
      ) {
        missing.push('composer-anchor')
      }
      const scope = caretScopeFor(input)
      observeForeignScope(scope)
      foreign = hasForeignCaretIn(scope)
    } else {
      observeForeignScope(null)
    }
    const status = missing.length > 0 ? 'missing' : input === null ? 'unknown' : foreign ? 'yielded' : 'ok'
    setCompat({ status, missing: foreign && missing.length === 0 ? ['foreign-caret'] : missing })
    return compat
  }

  function maybeProbe() {
    const input = activeComposerElement() || document.querySelector(COMPOSER_INPUT_SEL)
    if (input !== null && input === probeInput && compat.status === 'ok' && !prefersReducedMotion()) return
    probeInput = input
    probeNow()
  }

  function ensureCaret(input) {
    if (caretEl !== null && caretInput === input && caretEl.isConnected) return caretEl
    dropCaret()
    const anchor = caretAnchorFor(input)
    if (anchor === null) return null
    const el = document.createElement('span')
    el.className = 'is-caret'
    el.setAttribute(PLUGIN_ATTR, PLUGIN_ID)
    el.setAttribute('aria-hidden', 'true')
    anchor.appendChild(el)
    caretEl = el
    caretAnchor = anchor
    caretInput = input
    caretScroll = input.closest(COMPOSER_SCROLL_SEL)
    bus.observeResize(input, onCaretResize)
    if (typeof MutationObserver === 'function') {
      if (caretAnchorObserver === null) {
        caretAnchorObserver = new MutationObserver(() => {
          if (installed && caretEl !== null && !caretEl.isConnected && isComposerFocused()) {
            schedulePaint()
          }
        })
      }
      caretAnchorObserver.disconnect()
      caretAnchorObserver.observe(anchor, { childList: true })
    }
    return el
  }

  function markTyping(el) {
    el.classList.add('is-typing')
    if (idleTimer !== 0) window.clearTimeout(idleTimer)
    idleTimer = window.setTimeout(() => {
      idleTimer = 0
      if (caretEl === el) el.classList.remove('is-typing')
    }, 260)
  }

  function suppressOverlay(input) {
    return input === composingInput || !input.isContentEditable ||
      input.getAttribute('aria-disabled') === 'true' ||
      input.hasAttribute('data-composer-composing') ||
      input.hasAttribute('data-composer-chip-selected')
  }

  function paint() {
    paintFrame = 0
    if (!installed || !isEffective()) {
      dropCaret()
      return
    }
    const input = activeComposerElement()
    if (input === null || !document.hasFocus()) {
      if (caretEl !== null && !caretEl.isConnected) dropCaret()
      else hideCaret()
      return
    }
    if (suppressOverlay(input)) {
      hideCaret()
      return
    }
    // Re-check foreign caret if focus moved to another composer card
    const scope = caretScopeFor(input)
    if (scope !== foreignScope) {
      probeInput = input
      probeNow()
      if (!isEffective()) { dropCaret(); return }
    }
    const m = measureCaret(input)
    if (m === null) {
      hideCaret()
      return
    }
    const el = ensureCaret(input)
    if (el === null || caretAnchor === null) {
      hideCaret()
      return
    }
    const anchorRect = caretAnchor.getBoundingClientRect()
    const x = m.left - anchorRect.left - caretAnchor.clientLeft
    const y = m.top - anchorRect.top - caretAnchor.clientTop
    const changed = Number.isNaN(lastX) || Math.abs(x - lastX) > 0.1 || Math.abs(y - lastY) > 0.1
    const jumped = shouldJumpCaret(lastX, lastY, x, y)
    lastX = x
    lastY = y
    el.style.height = m.height + 'px'
    if (jumped) {
      el.classList.add('is-jump')
      if (jumpFrame !== 0) window.cancelAnimationFrame(jumpFrame)
      jumpFrame = window.requestAnimationFrame(() => {
        jumpFrame = 0
        if (caretEl === el) el.classList.remove('is-jump')
      })
    } else {
      el.classList.remove('is-jump')
    }
    el.style.transform = 'translate3d(' + x + 'px, ' + y + 'px, 0)'
    if (!input.hasAttribute(CARET_ACTIVE_ATTR)) input.setAttribute(CARET_ACTIVE_ATTR, '')
    if (changed) markTyping(el)
    el.classList.add('is-on')
  }

  function schedulePaint() {
    if (!installed || paintFrame !== 0) return
    paintFrame = window.requestAnimationFrame(paint)
  }

  function onFocusOrInput(event) {
    if (!installed) return
    if (event.type === 'compositionstart') composingInput = activeComposerElement()
    if (event.type === 'compositionend' || event.type === 'focusout') composingInput = null
    const input = activeComposerElement()
    if (input !== null) maybeProbe()
    if (input === null || suppressOverlay(input)) {
      if (caretEl !== null) hideCaret()
      return
    }
    if (isEffective()) schedulePaint()
  }

  function onBlurOrHidden() {
    if (!installed) return
    composingInput = null
    if (caretEl !== null) hideCaret()
  }

  function onScrollCapture(event) {
    if (!installed || caretEl === null || !isEffective()) return
    if (shouldHandleScrollEvent(event.target, caretInput, caretScroll)) {
      schedulePaint()
    }
  }

  function onMotionChange() {
    if (!installed) return
    probeNow()
  }

  function mount() {
    if (installed) return () => {}
    installed = true
    motionQuery = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null
    if (motionQuery !== null && typeof motionQuery.addEventListener === 'function') {
      motionQuery.addEventListener('change', onMotionChange)
    }

    probeNow()
    syncBodyAttr()

    document.addEventListener('selectionchange', onFocusOrInput)
    document.addEventListener('focusin', onFocusOrInput)
    document.addEventListener('focusout', onFocusOrInput)
    document.addEventListener('input', onFocusOrInput, true)
    document.addEventListener('keyup', onFocusOrInput, true)
    document.addEventListener('mouseup', onFocusOrInput, true)
    document.addEventListener('compositionstart', onFocusOrInput, true)
    document.addEventListener('compositionend', onFocusOrInput, true)
    document.addEventListener('scroll', onScrollCapture, true)
    document.addEventListener('visibilitychange', onFocusOrInput)
    window.addEventListener('resize', onFocusOrInput, { passive: true })
    window.addEventListener('blur', onBlurOrHidden)
    window.addEventListener('focus', onFocusOrInput)

    const unsubBus = bus.subscribe(['mode', 'yield', 'composer'], () => {
      if (!installed) return
      if (!isSkinActive()) {
        syncBodyAttr()
        dropCaret()
        return
      }
      maybeProbe()
      syncBodyAttr()
      if (isEffective() && isComposerFocused()) schedulePaint()
    }, 85)

    const unsubPrefs = prefs.subscribe((_, key) => {
      if (!installed) return
      if (key === 'smoothCaret' || key === 'enabled' || key === 'reset' || key === 'storage' || key === SMOOTH_CARET_KEY) {
        syncBodyAttr()
        if (!isEffective()) dropCaret()
        else if (isComposerFocused()) schedulePaint()
      }
    })

    if (isEffective() && isComposerFocused()) schedulePaint()

    return () => {
      installed = false
      unsubBus()
      unsubPrefs()
      if (motionQuery !== null && typeof motionQuery.removeEventListener === 'function') {
        motionQuery.removeEventListener('change', onMotionChange)
      }
      motionQuery = null
      document.removeEventListener('selectionchange', onFocusOrInput)
      document.removeEventListener('focusin', onFocusOrInput)
      document.removeEventListener('focusout', onFocusOrInput)
      document.removeEventListener('input', onFocusOrInput, true)
      document.removeEventListener('keyup', onFocusOrInput, true)
      document.removeEventListener('mouseup', onFocusOrInput, true)
      document.removeEventListener('compositionstart', onFocusOrInput, true)
      document.removeEventListener('compositionend', onFocusOrInput, true)
      document.removeEventListener('scroll', onScrollCapture, true)
      document.removeEventListener('visibilitychange', onFocusOrInput)
      window.removeEventListener('resize', onFocusOrInput)
      window.removeEventListener('blur', onBlurOrHidden)
      window.removeEventListener('focus', onFocusOrInput)
      if (paintFrame !== 0) { window.cancelAnimationFrame(paintFrame); paintFrame = 0 }
      if (jumpFrame !== 0) { window.cancelAnimationFrame(jumpFrame); jumpFrame = 0 }
      if (caretAnchorObserver !== null) { caretAnchorObserver.disconnect(); caretAnchorObserver = null }
      if (foreignObserver !== null) { foreignObserver.disconnect(); foreignObserver = null }
      foreignScope = null
      probeInput = null
      composingInput = null
      dropCaret()
      if (document.body && document.body.hasAttribute(SMOOTH_CARET_ATTR)) {
        document.body.removeAttribute(SMOOTH_CARET_ATTR)
      }
    }
  }

  return {
    mount,
    probeNow,
    getCompatSnapshot() { return compat },
    subscribeCompat(fn) {
      if (typeof fn !== 'function') return () => {}
      compatListeners.add(fn)
      return () => { compatListeners.delete(fn) }
    },
  }
}
