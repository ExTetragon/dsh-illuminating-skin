// Header band (standalone, Windows): moves session title, header utilities,
// and view-tab strip into the 40px Windows title band.
import { BAND_ATTR, BAND_OFF_ATTR, DISABLED_ATTR, SURFACE_ATTR } from './constants.js'

export function captionWidth() {
  const overlay = navigator.windowControlsOverlay
  if (overlay !== undefined && overlay.visible === true && typeof overlay.getTitlebarAreaRect === 'function') {
    const rect = overlay.getTitlebarAreaRect()
    if (rect.width > 0) return Math.max(0, Math.round(window.innerWidth - rect.right))
  }
  return 138
}

export function mountHeaderBand(bus) {
  const root = document.documentElement
  let tagged = []
  let disposed = false
  let watchedCenter = null

  function tag(el, value) {
    if (el === null) return
    if (el.getAttribute(BAND_ATTR) !== value) el.setAttribute(BAND_ATTR, value)
    tagged.push(el)
  }

  function clearEdges() {
    root.style.removeProperty('--is-band-left')
    root.style.removeProperty('--is-band-right')
    root.style.removeProperty('--is-band-corner')
    root.style.removeProperty('--is-band-tabs-half')
    root.style.removeProperty('--is-band-clear-right')
  }

  const onCenterResize = () => { if (!disposed) bus.schedule(['header']) }

  function watchCenter() {
    const center = document.querySelector('[class*="_centerCol"]')
    if (center === watchedCenter) return
    if (watchedCenter !== null) bus.unobserveResize(watchedCenter, onCenterResize)
    watchedCenter = center
    if (center !== null) bus.observeResize(center, onCenterResize)
  }

  function sync() {
    if (disposed) return
    watchCenter()
    const active =
      document.body.getAttribute('data-is-mode') === 'standalone' &&
      !root.hasAttribute('data-is-yielded') &&
      !root.hasAttribute(DISABLED_ATTR) &&
      !root.hasAttribute('data-dsh-skin') &&
      root.getAttribute(SURFACE_ATTR) !== 'web' &&
      root.hasAttribute('data-windows-titlebar') &&
      !root.hasAttribute('data-fullscreen') &&
      !root.hasAttribute(BAND_OFF_ATTR)
    const header = active ? document.querySelector('[data-slot="conversation.header"] > *') : null
    const previous = tagged
    tagged = []
    if (header !== null) {
      const crumbs = header.querySelector('[class*="_crumbs"]')
      const utilities = header.querySelector('[class*="_headerUtilities"]:not(:empty)')
      const corner = header.querySelector('[data-conversation-header-corner]:not(:empty)')
      const tabList = header.querySelector('[data-conversation-tabs]')
      const tabs = tabList !== null ? tabList.closest('[class*="_tabs"]') : null
      const bodyGlow = utilities === null ? document.querySelector('body > .is-glow') : null
      const pill = tabList
      const more = tabs === null ? null : tabs.querySelector('[class*="_viewsMore"]')
      const hasBrand = root.hasAttribute('data-is-brand')
      const fresh = hasBrand ? document.querySelector('[data-slot="sidebar"] button[class*="_newSession"]') : null
      const fallbackToggle = hasBrand ? document.querySelector('[data-sidebar-toggle]') : null
      const winMenu = document.querySelector('[data-windows-menu]')
      const center = watchedCenter || document.querySelector('[class*="_centerCol"]')
      const collapsed = document.querySelector('[class*="_frame"][data-sidebar-collapsed]') !== null

      // Tag any newly discovered band elements first (no-op once already tagged).
      let newlyTagged = false
      for (const [el, val] of [[crumbs, 'title'], [utilities, 'utilities'], [corner, 'corner'], [tabs, 'tabs']]) {
        if (el !== null) {
          if (el.getAttribute(BAND_ATTR) !== val) newlyTagged = true
          tag(el, val)
        }
      }
      for (const el of previous) if (!tagged.includes(el)) el.removeAttribute(BAND_ATTR)

      // Pure READ phase (all getBoundingClientRect calls batched together, zero interleaved writes).
      const capW = captionWidth()
      const bodyGlowW = bodyGlow === null ? 0 : Math.round(bodyGlow.getBoundingClientRect().width)
      const utilW = utilities !== null
        ? Math.round(utilities.getBoundingClientRect().width) + 8
        : (bodyGlowW > 0 ? bodyGlowW + 8 : 0)
      const cornerW = corner === null ? 0 : Math.round(corner.getBoundingClientRect().width) + 8
      let half = 0
      if (pill !== null) {
        const a = pill.getBoundingClientRect()
        const b = more === null ? a : more.getBoundingClientRect()
        half = Math.round((Math.max(a.right, b.right) - a.left) / 2) + 12
      }
      let toggleBtn = null
      let toggleRect = null
      if (hasBrand) {
        const freshRect = fresh !== null ? fresh.getBoundingClientRect() : null
        if (freshRect !== null && freshRect.width > 0) {
          toggleBtn = fresh
          toggleRect = freshRect
        } else if (fallbackToggle !== null) {
          toggleBtn = fallbackToggle
          toggleRect = fallbackToggle.getBoundingClientRect()
        }
      }
      const menuRect = toggleRect !== null ? toggleRect : (winMenu !== null ? winMenu.getBoundingClientRect() : null)
      const menuRight = menuRect === null ? 48 : Math.round(menuRect.right)
      const contentLeft = center === null || collapsed ? 0 : Math.round(center.getBoundingClientRect().left) + 20

      // Pure DIFF-WRITE phase.
      const props = [
        ['--is-band-corner', capW + 12 + utilW + 'px'],
        ['--is-band-clear-right', capW + 12 + utilW + cornerW + 'px'],
        ['--is-band-tabs-half', half + 'px'],
        ['--is-band-left', Math.max(Math.max(48, menuRight) + (toggleBtn !== null ? 12 : 16), contentLeft) + 'px'],
        ['--is-band-right', capW + 12 + 'px'],
      ]
      for (const [name, value] of props) {
        if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value)
      }
      if (newlyTagged) bus.schedule(['header'])
    } else {
      for (const el of previous) el.removeAttribute(BAND_ATTR)
      clearEdges()
    }
  }

  sync()
  const unsub = bus.subscribe(['mode', 'yield', 'shell', 'header', 'lang'], sync, 55)

  return () => {
    disposed = true
    unsub()
    if (watchedCenter !== null) { bus.unobserveResize(watchedCenter, onCenterResize); watchedCenter = null }
    for (const el of tagged) el.removeAttribute(BAND_ATTR)
    tagged = []
    clearEdges()
  }
}
