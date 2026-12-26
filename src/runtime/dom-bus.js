// Layered shared per-frame DOM scheduler, multi-subscriber ResizeObserver,
// [data-chat-flow] streaming filter, visibility coalescing, and cross-container
// shell state mirror (body[data-is-right-open / sidebar-collapsed / bt-panel-open / bt-left-open]).
import { BAND_OFF_ATTR, DISABLED_ATTR, PLUGIN_ATTR, PLUGIN_ID, SURFACE_ATTR } from './constants.js'

const STRUCTURAL_SEL =
  '[data-composer-seat],[data-composer-card],[data-composer-dock],[data-slot],' +
  '[data-sidebar-right-panel],[data-dsh-bottom-panel],[data-shell-bottom],' +
  '[class*="_frame"],[class*="_centerCol"],.bt-leftcol,.bt-head,.bt-panel,.bt-return'

const HEADER_ATTRS = new Set(['data-is-views-more-empty', 'data-open', 'aria-current', 'data-has'])
const SHELL_ATTRS = new Set(['data-sidebar-collapsed', 'data-rightbar-collapsed', 'data-rightbar-fullscreen', 'data-dsh-sidebar-fullscreen', 'data-left', 'data-leaving', 'data-overlay'])
const MODE_ATTRS = new Set(['data-dsh-claude-style', 'data-islands-ui', 'data-is-mode'])

function isElement(node) {
  return node !== null && node !== undefined && node.nodeType === 1
}

function isOwnPluginNode(node) {
  if (node === null || node === undefined) return false
  const el = isElement(node) ? node : node.parentElement
  if (!isElement(el)) return false
  if (typeof el.getAttribute === 'function' && el.getAttribute(PLUGIN_ATTR) === PLUGIN_ID) return true
  if (typeof el.closest === 'function' && el.closest('[' + PLUGIN_ATTR + '="' + PLUGIN_ID + '"]') !== null) return true
  return false
}

function containsStructural(node) {
  if (!isElement(node)) return false
  if (typeof node.matches === 'function' && node.matches(STRUCTURAL_SEL)) return true
  if (typeof node.querySelector === 'function' && node.querySelector(STRUCTURAL_SEL) !== null) return true
  return false
}

function isInsideChatFlowOnly(el) {
  if (!isElement(el) || typeof el.closest !== 'function') return false
  if (el.closest('[data-composer-seat]') !== null) return false
  return el.closest('[data-chat-flow]') !== null
}

// Pure per-record classifier (handles mixed batches without dropping structural
// records when chat-flow message appends arrive in the same mutation batch).
export function classifyMutations(records) {
  const dirty = new Set()
  for (const m of records) {
    const target = m.target
    if (isOwnPluginNode(target)) continue

    if (m.type === 'attributes') {
      const attr = m.attributeName
      if (MODE_ATTRS.has(attr)) {
        dirty.add('mode')
        dirty.add('shell')
        dirty.add('header')
        dirty.add('composer')
        continue
      }
      if (SHELL_ATTRS.has(attr)) {
        dirty.add('shell')
        dirty.add('header')
        continue
      }
      if (attr === 'data-model-compact' || attr === 'data-ds-dark-theme') {
        dirty.add('composer')
        continue
      }
      if (attr === 'data-phase' || attr === 'data-content-phase') {
        dirty.add('composer')
        dirty.add('shell')
        continue
      }
      if (attr === 'data-signed-out') {
        dirty.add('shell')
        continue
      }
      if (attr === 'data-conversation-session' || attr === 'data-conversation-variant' ||
          attr === 'data-conversation-content' || attr === 'data-sidechat') {
        dirty.add('composer-dock')
        continue
      }
      if (HEADER_ATTRS.has(attr)) {
        dirty.add('header')
        continue
      }
      continue
    }

    if (m.type === 'childList') {
      // Ignore childList mutations that only add/remove our own plugin UI nodes.
      let hasNonOwn = false
      let hasStructural = false
      for (const list of [m.addedNodes, m.removedNodes]) {
        if (!list) continue
        for (const n of list) {
          if (isOwnPluginNode(n)) continue
          hasNonOwn = true
          if (containsStructural(n)) hasStructural = true
        }
      }
      if (!hasNonOwn) continue

      // Pure content additions/removals inside [data-chat-flow] (with no
      // structural anchors such as composer-seat, slots, or panels) do not
      // wake header, mode, brand, mic, or dock modules.
      if (!hasStructural && isInsideChatFlowOnly(target)) continue

      if (hasStructural) {
        dirty.add('mode')
        dirty.add('shell')
        dirty.add('header')
        dirty.add('composer')
      } else {
        const el = isElement(target) ? target : target?.parentElement
        if (el && typeof el.closest === 'function') {
          if (el.closest('[data-composer-seat]') !== null) {
            dirty.add('composer')
          } else if (
            el.closest('[data-slot="conversation.header"],[data-slot="sidebar"],.bt-head,.bt-side-top,.bt-leftcol,.bt-panel') !== null
          ) {
            dirty.add('header')
            dirty.add('shell')
          } else {
            dirty.add('mode')
            dirty.add('shell')
            dirty.add('header')
            dirty.add('composer')
          }
        }
      }
    }
  }
  return dirty
}

function isElementVisible(el) {
  if (!isElement(el) || !el.isConnected) return false
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return false
  if (typeof el.closest === 'function' && el.closest('[hidden],[aria-hidden="true"]') !== null) return false
  if (el.style && el.style.display === 'none') return false
  return true
}

// Compute exact cross-container shell flags without cross-session false positives.
export function computeShellState(doc) {
  const d = doc || document
  const frames = [...d.querySelectorAll('[class*="_frame"]')]
  const activeFrame = frames.find(isElementVisible) || frames[0] || null

  let rightOpen = false
  let sidebarCollapsed = false
  if (activeFrame !== null) {
    sidebarCollapsed = activeFrame.hasAttribute('data-sidebar-collapsed')
    if (activeFrame.hasAttribute('data-rightbar-collapsed') || activeFrame.hasAttribute('data-rightbar-fullscreen')) {
      rightOpen = false
    } else if (activeFrame.querySelector('[data-sidebar-right-panel]') !== null) {
      // Frame has rightbar host and is neither collapsed nor fullscreen
      rightOpen = true
    } else {
      // Fallback for older hosts lacking data-rightbar-* attributes on AppFrame:
      // only count a visible, non-hidden push panel that is not leaving.
      const panels = d.querySelectorAll('[data-sidebar-right-panel="push"][data-sidebar-right-open]:not([data-leaving])')
      for (const p of panels) {
        if (isElementVisible(p)) { rightOpen = true; break }
      }
    }
  }

  let btPanelOpen = false
  for (const p of d.querySelectorAll('.bt-panel:not([data-leaving]):not([data-overlay])')) {
    if (isElementVisible(p)) { btPanelOpen = true; break }
  }
  const btLeftOpen = d.querySelector('body > .bt-leftcol[data-left="open"]') !== null

  let bottomOpen = false
  if (!d.body || !d.body.hasAttribute('data-dsh-sidebar-fullscreen')) {
    const rawH = d.documentElement?.style?.getPropertyValue?.('--dsh-sidebar-height')?.trim() || ''
    const hasZeroPush = rawH !== '' && !(parseFloat(rawH) > 0)
    if (!hasZeroPush) {
      for (const bp of d.querySelectorAll('[data-dsh-bottom-panel]')) {
        const cls = typeof bp.className === 'string' ? bp.className : ''
        if (isElementVisible(bp) && !cls.includes('Hidden')) {
          const elH = bp.style?.height || ''
          if (rawH === '' && elH === '' && d.documentElement) continue
          bottomOpen = true
          break
        }
      }
    }
  }

  return { rightOpen, sidebarCollapsed, btPanelOpen, btLeftOpen, bottomOpen }
}

const SHELL_BODY_ATTRS = [
  ['data-is-right-open', 'rightOpen'],
  ['data-is-sidebar-collapsed', 'sidebarCollapsed'],
  ['data-is-bt-panel-open', 'btPanelOpen'],
  ['data-is-bt-left-open', 'btLeftOpen'],
  ['data-is-bottom-open', 'bottomOpen'],
]

export function createDomBus() {
  const listeners = new Map() // id -> { order, channels: Set, fn }
  const resizeSubs = new Map() // Element -> Set<Function>
  const pendingChannels = new Set()
  let nextId = 1
  let frame = 0
  let disposed = false
  let started = false

  let bodyObserver = null
  let rootObserver = null
  let resizeObserver = null
  let overlay = null
  let hasOverlayListener = false

  function isHidden() {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden'
  }

  // The native shell.bottom consumes a grid row. Better Sidebar lives outside
  // that grid in a viewport overlay. Only observe the owning row, and leave
  // the peer's height, visibility and inline keyboard offset untouched.
  let nativeRow = null
  let workbench = null

  function syncNativeSpace() {
    const h = nativeRow?.getBoundingClientRect().height || 0
    const body = document.body
    const reserve = h > 0 ? h + (parseFloat(getComputedStyle(nativeRow).marginBottom) || 0) : 0
    const value = reserve > 0 ? reserve + 'px' : ''
    if (body.style.getPropertyValue('--is-native-space') !== value) body.style.setProperty('--is-native-space', value)
    if (body.hasAttribute('data-is-native-bottom') !== (reserve > 0)) {
      // When the grid row collapses, let the margin, surface and panel
      // regain their full heights together before re-enabling transitions.
      if (reserve === 0 && nativeRow) {
        body.setAttribute('data-is-native-instant', '')
        schedule(['native-settled'])
      }
      body.toggleAttribute('data-is-native-bottom', reserve > 0)
    }
  }

  function syncKeyboardInset() {
    const inset = workbench?.style.bottom || ''
    const style = document.body.style
    if (style.getPropertyValue('--is-keyboard-inset') !== inset) style.setProperty('--is-keyboard-inset', inset)
  }

  function trackBottom(row, panel) {
    if (nativeRow !== row) {
      if (nativeRow) unobserveResize(nativeRow, syncNativeSpace)
      nativeRow = row
      if (nativeRow) observeResize(nativeRow, syncNativeSpace)
      syncNativeSpace()
    }
    workbench = panel
    syncKeyboardInset()
  }

  function clearShellAttrs() {
    if (typeof document === 'undefined' || !document.body) return
    trackBottom(null, null)
    document.body.removeAttribute('data-is-native-instant')
    for (const [attr] of SHELL_BODY_ATTRS) {
      if (document.body.hasAttribute(attr)) document.body.removeAttribute(attr)
    }
  }

  function syncShellAttrs() {
    if (disposed || !document.body) return
    const mode = document.body.getAttribute('data-is-mode')
    const active =
      (mode === 'standalone' || mode === 'bot') &&
      !document.documentElement.hasAttribute('data-is-yielded') &&
      !document.documentElement.hasAttribute(DISABLED_ATTR) &&
      !document.documentElement.hasAttribute('data-dsh-skin')
    if (!active) {
      clearShellAttrs()
      return
    }
    const state = computeShellState(document)
    const panel = document.querySelector('[data-dsh-bottom-panel]')
    trackBottom(panel ? document.querySelector('[data-shell-bottom]') : null, panel)
    for (const [attr, key] of SHELL_BODY_ATTRS) {
      if (state[key]) {
        if (!document.body.hasAttribute(attr)) document.body.setAttribute(attr, '')
      } else if (document.body.hasAttribute(attr)) {
        document.body.removeAttribute(attr)
      }
    }
  }

  function flush(forceImmediate) {
    if (!forceImmediate) frame = 0
    if (disposed) return
    if (pendingChannels.size === 0) return

    const batch = new Set(pendingChannels)
    const hidden = isHidden()
    if (hidden) {
      // While hidden, always process mode/yielded cleanup immediately, and
      // retain geometry channels until visibility returns.
      const keep = new Set()
      for (const ch of batch) {
        if (ch !== 'mode' && ch !== 'yield') keep.add(ch)
      }
      pendingChannels.clear()
      for (const ch of keep) pendingChannels.add(ch)
      if (!batch.has('mode') && !batch.has('yield')) return
      batch.clear()
      batch.add('mode')
      batch.add('yield')
    } else {
      pendingChannels.clear()
    }

    const ordered = [...listeners.values()].sort((a, b) => a.order - b.order)
    for (const entry of ordered) {
      if (disposed) break
      let hit = false
      for (const ch of batch) {
        if (entry.channels.has(ch)) { hit = true; break }
      }
      if (hit) entry.fn(batch)
    }
  }

  function schedule(channels, immediate) {
    if (disposed) return
    for (const ch of channels) pendingChannels.add(ch)
    if (immediate) {
      flush(true)
      return
    }
    if (isHidden()) {
      if (pendingChannels.has('mode') || pendingChannels.has('yield')) {
        flush(true)
      }
      return
    }
    if (frame === 0) frame = window.requestAnimationFrame(() => flush(false))
  }

  const onResize = () => schedule(['header', 'composer', 'shell'])
  const onVisibility = () => {
    if (!disposed && !isHidden()) {
      schedule(['mode', 'shell', 'header', 'composer'])
    }
  }

  function start() {
    if (started || disposed) return
    started = true
    // Internal shell-attr mirror runs right after mode detector (order 15).
    subscribe(['mode', 'shell', 'yield'], syncShellAttrs, 15)
    subscribe(['native-settled'], () => document.body.removeAttribute('data-is-native-instant'), 16)

    bodyObserver = new MutationObserver((records) => {
      if (disposed) return
      const dirty = classifyMutations(records)
      if (dirty.size > 0) schedule(dirty)
    })
    bodyObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'data-dsh-claude-style',
        'data-islands-ui',
        'data-is-mode',
        'data-ds-dark-theme',
        'data-is-views-more-empty',
        'data-model-compact',
        'data-conversation-session',
        'data-conversation-variant',
        'data-conversation-content',
        'data-phase',
        'data-content-phase',
        'data-signed-out',
        'data-sidechat',
        'data-sidebar-collapsed',
        'data-rightbar-collapsed',
        'data-rightbar-fullscreen',
        'data-dsh-sidebar-fullscreen',
        'data-left',
        'data-leaving',
        'data-overlay',
        'data-open',
        'aria-current',
        'data-has',
      ],
    })

    rootObserver = new MutationObserver((records) => {
      if (disposed) return
      const dirty = new Set()
      for (const m of records) {
        const attr = m.attributeName
        if (attr === 'data-dsh-skin' || attr === 'data-is-yielded' || attr === DISABLED_ATTR) {
          dirty.add('mode')
          dirty.add('yield')
          dirty.add('shell')
          dirty.add('header')
          dirty.add('composer')
        } else if (attr === 'lang') {
          dirty.add('lang')
          dirty.add('header')
          dirty.add('composer')
        } else if (attr === 'style') {
          // Match the peer's simultaneous height + keyboard changes before paint.
          if (workbench) syncKeyboardInset()
          dirty.add('shell')
        } else {
          dirty.add('header')
          dirty.add('shell')
        }
      }
      if (dirty.size > 0) schedule(dirty)
    })
    rootObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-dsh-skin', 'data-is-yielded', DISABLED_ATTR, 'data-windows-titlebar', 'data-fullscreen', 'data-platform', SURFACE_ATTR, BAND_OFF_ATTR, 'lang', 'style'],
    })

    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver((entries) => {
        if (disposed) return
        const invoked = new Set()
        for (const entry of entries) {
          const set = resizeSubs.get(entry.target)
          if (set === undefined) continue
          for (const cb of [...set]) {
            if (!invoked.has(cb)) { invoked.add(cb); cb(entry.target) }
          }
        }
      })
    }

    window.addEventListener('resize', onResize)
    document.addEventListener('visibilitychange', onVisibility)
    overlay = navigator.windowControlsOverlay
    hasOverlayListener = overlay !== undefined && typeof overlay.addEventListener === 'function'
    if (hasOverlayListener) overlay.addEventListener('geometrychange', onResize)
  }

  function subscribe(channels, fn, order = 50) {
    const id = nextId++
    listeners.set(id, { order, channels: new Set(channels), fn })
    return () => { listeners.delete(id) }
  }

  function observeResize(el, cb) {
    if (el === null || el === undefined || resizeObserver === null) return
    let set = resizeSubs.get(el)
    if (set === undefined) {
      set = new Set()
      resizeSubs.set(el, set)
      resizeObserver.observe(el)
    }
    set.add(cb)
  }

  function unobserveResize(el, cb) {
    if (el === null || el === undefined || resizeObserver === null) return
    const set = resizeSubs.get(el)
    if (set === undefined) return
    set.delete(cb)
    if (set.size === 0) {
      resizeSubs.delete(el)
      resizeObserver.unobserve(el)
    }
  }

  function dispose() {
    disposed = true
    if (frame !== 0) { window.cancelAnimationFrame(frame); frame = 0 }
    if (bodyObserver !== null) { bodyObserver.disconnect(); bodyObserver = null }
    if (rootObserver !== null) { rootObserver.disconnect(); rootObserver = null }
    if (resizeObserver !== null) { resizeObserver.disconnect(); resizeObserver = null }
    resizeSubs.clear()
    listeners.clear()
    pendingChannels.clear()
    window.removeEventListener('resize', onResize)
    document.removeEventListener('visibilitychange', onVisibility)
    if (hasOverlayListener && overlay !== null) overlay.removeEventListener('geometrychange', onResize)
    clearShellAttrs()
  }

  return { start, subscribe, schedule, observeResize, unobserveResize, syncShellAttrs, dispose }
}
