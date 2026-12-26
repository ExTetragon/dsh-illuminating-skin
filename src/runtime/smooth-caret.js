// Smooth composer caret overlay (Standalone + DS-Bot).
// Paints a glow-synced gliding caret at the collapsed selection rect inside
// [data-composer-input], restoring the native caret on IME composition,
// command chips, non-collapsed selection, reduced motion, blur, or skin yield.
import { CARET_ACTIVE_ATTR, DISABLED_ATTR, PLUGIN_ATTR, PLUGIN_ID, SMOOTH_CARET_ATTR } from './constants.js'
import { SMOOTH_CARET_KEY, prefs } from './prefs.js'

const COMPOSER_INPUT_SEL = '[data-composer-input]'
const COMPOSER_SCROLL_SEL = '[data-input-scroll]'
const EDIT_STATE_ATTRS = ['aria-disabled', 'contenteditable', 'data-composer-composing', 'data-composer-chip-selected']

function caretAnchorFor(input) {
  let node = input.parentElement
  while (node !== null && node !== document.body) {
    if (window.getComputedStyle(node).position !== 'static') return node
    node = node.parentElement
  }
  return input.parentElement
}

// Lexical can place a collapsed Range on a paragraph boundary with a zero-height rect.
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
  let installed = false
  let caretEl = null
  let caretAnchor = null
  let caretInput = null
  let composingInput = null
  let caretScroll = null
  let inputAttrObserver = null
  let paintFrame = 0
  let jumpFrame = 0
  let idleTimer = 0
  let lastX = Number.NaN
  let lastY = Number.NaN
  let motionQuery = null

  function isSkinActive() {
    const mode = document.body?.getAttribute('data-is-mode')
    return (
      (mode === 'standalone' || mode === 'bot') &&
      !document.documentElement.hasAttribute('data-is-yielded') &&
      !document.documentElement.hasAttribute(DISABLED_ATTR) &&
      !document.documentElement.hasAttribute('data-dsh-skin')
    )
  }

  function isEffective() {
    return isSkinActive() && prefs.readSmoothCaret() && !(motionQuery && motionQuery.matches)
  }

  function syncBodyAttr() {
    if (!document.body) return
    document.body.toggleAttribute(SMOOTH_CARET_ATTR, isEffective())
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
    if (installed && isEffective() && activeComposerElement() !== null) schedulePaint()
  }

  function dropCaret() {
    hideCaret()
    if (caretInput !== null) bus.unobserveResize(caretInput, onCaretResize)
    if (inputAttrObserver !== null) inputAttrObserver.disconnect()
    if (caretEl !== null && caretEl.parentNode !== null) caretEl.remove()
    caretEl = null
    caretAnchor = null
    caretInput = null
    caretScroll = null
  }

  function activeComposerElement() {
    const el = document.activeElement
    return el && el.nodeType === 1 && el.matches(COMPOSER_INPUT_SEL) ? el : null
  }

  function suppressOverlay(input) {
    return (
      input === composingInput ||
      !input.isContentEditable ||
      input.getAttribute('aria-disabled') === 'true' ||
      input.hasAttribute('data-composer-composing') ||
      input.hasAttribute('data-composer-chip-selected')
    )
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
    if (inputAttrObserver === null) {
      inputAttrObserver = new MutationObserver(() => {
        if (!installed || caretInput === null) return
        if (caretInput !== document.activeElement || suppressOverlay(caretInput)) hideCaret()
        else if (isEffective()) schedulePaint()
      })
    }
    inputAttrObserver.observe(input, { attributes: true, attributeFilter: EDIT_STATE_ATTRS })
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

  function paint() {
    paintFrame = 0
    if (!installed || !isEffective()) { dropCaret(); return }
    const input = activeComposerElement()
    if (input === null || !document.hasFocus()) {
      if (caretEl !== null && !caretEl.isConnected) dropCaret()
      else hideCaret()
      return
    }
    if (suppressOverlay(input)) { hideCaret(); return }
    const m = measureCaret(input)
    if (m === null) { hideCaret(); return }
    const el = ensureCaret(input)
    if (el === null || caretAnchor === null) { hideCaret(); return }
    const anchorRect = caretAnchor.getBoundingClientRect()
    const x = m.left - anchorRect.left - caretAnchor.clientLeft
    const y = m.top - anchorRect.top - caretAnchor.clientTop
    const changed = Number.isNaN(lastX) || Math.abs(x - lastX) > 0.1 || Math.abs(y - lastY) > 0.1
    const jumped = Number.isNaN(lastX) || Number.isNaN(lastY) || Math.abs(y - lastY) > 2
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
    const target = event.target
    if (target === caretScroll || target === caretInput || (target && typeof target.contains === 'function' && target.contains(caretInput))) {
      schedulePaint()
    }
  }

  function onMotionChange() {
    if (!installed) return
    syncBodyAttr()
    if (!isEffective()) dropCaret()
    else if (activeComposerElement() !== null) schedulePaint()
  }

  function mount() {
    if (installed) return () => {}
    installed = true
    motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    motionQuery.addEventListener('change', onMotionChange)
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
      syncBodyAttr()
      if (!isEffective()) dropCaret()
      else if (activeComposerElement() !== null) schedulePaint()
    }, 85)

    const unsubPrefs = prefs.subscribe((_, key) => {
      if (!installed) return
      if (key === 'smoothCaret' || key === 'enabled' || key === 'reset' || key === 'storage' || key === SMOOTH_CARET_KEY) {
        syncBodyAttr()
        if (!isEffective()) dropCaret()
        else if (activeComposerElement() !== null) schedulePaint()
      }
    })

    if (isEffective() && activeComposerElement() !== null) schedulePaint()

    return () => {
      installed = false
      unsubBus()
      unsubPrefs()
      motionQuery.removeEventListener('change', onMotionChange)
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
      inputAttrObserver = null
      composingInput = null
      dropCaret()
      if (document.body) document.body.removeAttribute(SMOOTH_CARET_ATTR)
    }
  }

  return { mount }
}
