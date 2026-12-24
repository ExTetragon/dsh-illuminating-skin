// Host surface detection (Windows / macOS / Linux desktop vs Web Profile).
// Writes html[data-is-surface="web" | "desktop"] before stylesheet injection
// so non-Windows layouts paint without a 40px/138px titlebar offset flash.
import { SURFACE_ATTR } from './constants.js'

export function isBrowserSurface({ protocol, bridge }) {
  const served = protocol === 'http:' || protocol === 'https:'
  const bridged = bridge !== undefined && bridge !== null
  return served && !bridged
}

export function detectSurface(win) {
  const w = win !== undefined ? win : (typeof window !== 'undefined' ? window : null)
  const doc = w?.document || (typeof document !== 'undefined' ? document : null)
  const root = doc?.documentElement || null
  const isWeb = w !== null && isBrowserSurface({
    protocol: w.location?.protocol || '',
    bridge: w.dshDesktop,
  })
  const platformAttr = root && typeof root.getAttribute === 'function' ? (root.getAttribute('data-platform') || '') : ''
  const platform = isWeb ? 'web' : (platformAttr || (root && root.hasAttribute('data-windows-titlebar') ? 'win32' : 'desktop'))
  const hasWindowsTitlebar =
    !isWeb &&
    root !== null &&
    root.hasAttribute('data-windows-titlebar') &&
    !root.hasAttribute('data-fullscreen')
  return {
    isWeb,
    surface: isWeb ? 'web' : 'desktop',
    platform,
    hasWindowsTitlebar,
  }
}

export function mountSurface(win) {
  const w = win !== undefined ? win : (typeof window !== 'undefined' ? window : null)
  const root = w?.document?.documentElement || (typeof document !== 'undefined' ? document.documentElement : null)
  if (root === null) return () => {}
  const info = detectSurface(w)
  if (root.getAttribute(SURFACE_ATTR) !== info.surface) {
    root.setAttribute(SURFACE_ATTR, info.surface)
  }
  return () => {
    if (root.hasAttribute(SURFACE_ATTR)) root.removeAttribute(SURFACE_ATTR)
  }
}
