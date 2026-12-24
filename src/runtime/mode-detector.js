// Mode detector: writes body[data-is-mode] = bot | standalone | yielded | disabled
// and mirrors html[data-is-yielded] / html[data-is-disabled] so CSS & runtime
// controllers cleanly step aside on peer skins or when the user disables the skin.
import { DISABLED_ATTR } from './constants.js'
import { prefs } from './prefs.js'

export function detectYieldReason(doc) {
  const d = doc || document
  if (d.body && d.body.hasAttribute('data-dsh-claude-style')) return 'claude-style'
  if (d.body && d.body.hasAttribute('data-islands-ui')) return 'islands-ui'
  if (d.documentElement !== null && d.documentElement !== undefined && d.documentElement.hasAttribute('data-dsh-skin')) {
    return 'external-skin'
  }
  return null
}

export function detectMode(doc, options) {
  const d = doc || document
  if (options && options.enabled === false) return 'disabled'
  if (detectYieldReason(d) !== null) return 'yielded'
  if (d.querySelector('.bt-leftcol, .bt-head') !== null) return 'bot'
  return 'standalone'
}

export function mountModeDetector(bus) {
  const ATTR = 'data-is-mode'
  const YIELD_ATTR = 'data-is-yielded'
  let disposed = false

  function write() {
    if (disposed) return
    const mode = detectMode(document, { enabled: prefs.readEnabled() })
    if (document.body.getAttribute(ATTR) !== mode) document.body.setAttribute(ATTR, mode)
    const yielded = mode === 'yielded'
    const disabled = mode === 'disabled'
    if (yielded) {
      if (!document.documentElement.hasAttribute(YIELD_ATTR)) document.documentElement.setAttribute(YIELD_ATTR, '')
    } else if (document.documentElement.hasAttribute(YIELD_ATTR)) {
      document.documentElement.removeAttribute(YIELD_ATTR)
    }
    if (disabled) {
      if (!document.documentElement.hasAttribute(DISABLED_ATTR)) document.documentElement.setAttribute(DISABLED_ATTR, '')
    } else if (document.documentElement.hasAttribute(DISABLED_ATTR)) {
      document.documentElement.removeAttribute(DISABLED_ATTR)
    }
  }

  write()
  const unsub = bus.subscribe(['mode', 'yield'], write, 10)
  const unsubPrefs = prefs.subscribe((_, key) => {
    if (disposed) return
    if (key === 'enabled' || key === 'reset' || key === 'storage' || key === 'dsh-illuminating-skin:enabled') {
      bus.schedule(['mode', 'yield', 'shell', 'header', 'composer'], true)
    }
  })

  return () => {
    disposed = true
    unsub()
    unsubPrefs()
    document.body.removeAttribute(ATTR)
    document.documentElement.removeAttribute(YIELD_ATTR)
    document.documentElement.removeAttribute(DISABLED_ATTR)
  }
}
