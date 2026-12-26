// Brand menu (standalone S2 & DS-Bot B1/B2).
import { DISABLED_ATTR, PLUGIN_ATTR, PLUGIN_ID, SURFACE_ATTR } from './constants.js'
import { spriteIconHtml } from './icons.js'
import { BOT_TOOLS_KEY, BRAND_ART_KEY, prefs } from './prefs.js'
import { t } from './i18n.js'
import { captionWidth } from './header-band.js'

const FISH_PATH = 'M22.9168 1.43018C22.6713 1.31018 22.5658 1.53918 22.4223 1.65519C22.3733 1.69269 22.3318 1.74169 22.2903 1.78669C21.9317 2.1697 21.5127 2.42121 20.9657 2.39121C20.1657 2.34621 19.4827 2.59771 18.8787 3.20973C18.7502 2.45521 18.3236 2.0047 17.6746 1.71569C17.3351 1.56568 16.9916 1.41518 16.7536 1.08867C16.5876 0.856163 16.5421 0.597155 16.4591 0.341647C16.4061 0.187643 16.3536 0.0301382 16.1761 0.00363739C15.9836 -0.0263635 15.9081 0.135141 15.8326 0.270145C15.5306 0.822162 15.4136 1.43018 15.4251 2.0462C15.4516 3.43174 16.0366 4.53527 17.1991 5.3203C17.3311 5.4103 17.3651 5.5003 17.3236 5.63181C17.2441 5.90231 17.1501 6.16482 17.0671 6.43533C17.0141 6.60784 16.9351 6.64584 16.7501 6.57033C16.1121 6.30383 15.5611 5.90931 15.074 5.4328C14.2475 4.63328 13.5 3.75075 12.568 3.05973C12.349 2.89822 12.13 2.74822 11.9034 2.60522C10.9524 1.68169 12.028 0.923165 12.277 0.833162C12.5375 0.739159 12.3675 0.41615 11.5259 0.42015C10.6844 0.42365 9.91439 0.705658 8.93286 1.08117C8.78935 1.13767 8.63835 1.17867 8.48384 1.21267C7.59332 1.04367 6.66829 1.00617 5.70226 1.11517C3.88321 1.31768 2.43016 2.1777 1.36213 3.64575C0.0790928 5.4103 -0.222916 7.41536 0.146595 9.50642C0.535106 11.7105 1.66014 13.535 3.38869 14.9616C5.18125 16.4406 7.24581 17.1657 9.60138 17.0266C11.0319 16.9441 12.6245 16.7526 14.421 15.2321C14.874 15.4576 15.3496 15.5476 16.1381 15.6151C16.7456 15.6716 17.3306 15.5851 17.7836 15.4911C18.4931 15.3411 18.4441 14.6841 18.1876 14.5636C16.1081 13.595 16.5646 13.9891 16.1496 13.67C17.2061 12.42 18.8202 10.1979 19.3182 7.17235C19.3672 6.83834 19.4297 6.36783 19.4222 6.09732C19.4182 5.93231 19.4562 5.86831 19.6447 5.84931C20.1657 5.78931 20.6712 5.64681 21.1357 5.3913C22.4833 4.65528 23.0268 3.44624 23.1548 1.9972C23.1738 1.77569 23.1508 1.54668 22.9168 1.43018ZM11.1749 14.4736C9.15936 12.889 8.18184 12.3675 7.77832 12.39C7.40081 12.4125 7.46881 12.8445 7.55182 13.126C7.63882 13.404 7.75182 13.5955 7.91033 13.8396C8.01983 14.0011 8.09533 14.2411 7.80083 14.4216C7.15181 14.8231 6.02327 14.2866 5.97027 14.2601C4.65673 13.4865 3.5587 12.4655 2.78467 11.069C2.03715 9.72493 1.60314 8.28289 1.53164 6.74384C1.51264 6.37233 1.62214 6.24082 1.99215 6.17332C2.47916 6.08332 2.98118 6.06432 3.46769 6.13582C5.52476 6.43633 7.27581 7.35586 8.74385 8.8129C9.58188 9.64243 10.2159 10.634 10.8689 11.6025C11.5634 12.631 12.3105 13.611 13.262 14.4146C13.598 14.6961 13.866 14.9101 14.1225 15.0681C13.349 15.1546 12.058 15.1731 11.1749 14.4746L11.1749 14.4736ZM12.141 8.25988C12.141 8.09488 12.273 7.96338 12.439 7.96338C12.4765 7.96338 12.5105 7.97088 12.541 7.98188C12.5825 7.99688 12.6205 8.01938 12.6505 8.05338C12.7035 8.10588 12.7335 8.18088 12.7335 8.25988C12.7335 8.42489 12.6015 8.55639 12.4355 8.55639C12.2695 8.55639 12.141 8.42489 12.141 8.25988ZM15.1415 9.79893C14.949 9.87793 14.7565 9.94544 14.5715 9.95294C14.2845 9.96794 13.9715 9.85143 13.8015 9.70893C13.5375 9.48742 13.3485 9.36342 13.2695 8.97691C13.2355 8.8119 13.2545 8.55639 13.2845 8.40989C13.3525 8.09438 13.277 7.89187 13.0545 7.70787C12.8735 7.55786 12.643 7.51636 12.39 7.51636C12.2955 7.51636 12.209 7.47486 12.1445 7.44136C12.039 7.38886 11.9519 7.25735 12.035 7.09585C12.0615 7.04335 12.19 6.91584 12.22 6.89334C12.5635 6.69784 12.9595 6.76184 13.326 6.90834C13.6655 7.04735 13.9225 7.30236 14.292 7.66287C14.6695 8.09838 14.7375 8.21838 14.9525 8.54539C15.1225 8.8009 15.277 9.06341 15.3831 9.36392C15.4471 9.55142 15.3641 9.70493 15.1415 9.79893Z'
const FISH_SVG = '<svg class="is-brand__fish" viewBox="0 0 23.16 17.04" fill="none" aria-hidden="true"><path fill="currentColor" d="' + FISH_PATH + '"/></svg>'

export function mountBrandMenu(bus) {
  const root = document.documentElement
  const CHEV = spriteIconHtml('chevronDown', { className: 'is-brand__chev', size: 10 })
  const own = document.createElement('button')
  own.type = 'button'
  own.className = 'is-brand'
  own.setAttribute(PLUGIN_ATTR, PLUGIN_ID)
  own.setAttribute('aria-label', t('appMenu'))
  own.setAttribute('aria-haspopup', 'menu')
  own.setAttribute('aria-expanded', 'false')
  own.innerHTML = '<span class="is-brand__mark"></span><span class="is-brand__name"></span>' + CHEV
  let artwork = false

  function setArtwork(markHtml, nameHtml) {
    own.querySelector('.is-brand__mark').innerHTML = markHtml
    own.querySelector('.is-brand__name').innerHTML = nameHtml
    artwork = true
  }
  function copyArtwork() {
    const mark = document.querySelector('[data-slot="sidebar"] [class*="_brandMark"] svg')
    const name = document.querySelector('[data-slot="sidebar"] [class*="_brandName"] svg')
    if (mark !== null && name !== null) {
      if (artwork) return
      setArtwork(mark.outerHTML, name.outerHTML)
      prefs.writeJson(BRAND_ART_KEY, [mark.outerHTML, name.outerHTML])
      return
    }
    if (artwork) return
    const cached = prefs.readJson(BRAND_ART_KEY)
    if (Array.isArray(cached) && cached.length === 2) setArtwork(cached[0], cached[1])
  }

  const TOOL_SPECS = [
    {
      id: 'search',
      labelKey: 'botSearch',
      fallbackSvg: spriteIconHtml('search', { size: 16 }),
    },
    {
      id: 'inbox',
      labelKey: 'botInbox',
      // Bespoke inbox tray fallback (DS-Bot live SVG is cloned once mounted; ui-primitives only has envelope glyphs)
      fallbackSvg: '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.875" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 11.5L5.2 4.8A1.5 1.5 0 0 1 6.65 3.7h6.7a1.5 1.5 0 0 1 1.45 1.1l1.7 6.7"/><path d="M3.5 11.5h3.6l1.1 2h3.6l1.1-2h3.6v3.3a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-3.3z"/></svg>',
    },
    {
      id: 'new',
      labelKey: 'botNew',
      fallbackSvg: spriteIconHtml('plus', { size: 16 }),
    },
  ]
  const toolArt = new Map()
  const cachedTools = prefs.readJson(BOT_TOOLS_KEY)
  if (cachedTools !== null && typeof cachedTools === 'object' && !Array.isArray(cachedTools)) {
    for (const spec of TOOL_SPECS) {
      if (typeof cachedTools[spec.id] === 'string') toolArt.set(spec.id, cachedTools[spec.id])
    }
  }
  let brandMode = ''
  let toolsRoot = null
  let toolBusy = false
  let disposed = false
  const tools = new Map()
  const appliedArt = new Map()
  const activeWaiters = new Set()
  let activeNativeDone = null
  let activeNativeItem = null

  function cancelWaiters() {
    for (const abort of [...activeWaiters]) abort()
    activeWaiters.clear()
  }

  function cancelNativeWatch() {
    if (activeNativeDone !== null) {
      activeNativeDone.disconnect()
      activeNativeDone = null
    }
    if (activeNativeItem !== null) {
      activeNativeItem.removeAttribute('data-open')
      activeNativeItem = null
    }
    if (settle !== 0) {
      clearTimeout(settle)
      settle = 0
    }
  }

  function renderBrand(mode) {
    if (mode === 'bot') {
      if (brandMode === 'bot') return
      if (brandMode !== '') closeMenu()
      brandMode = 'bot'
      own.innerHTML = FISH_SVG
      const label = document.createElement('span')
      label.className = 'is-brand__label'
      label.textContent = 'DS Bot'
      own.appendChild(label)
      own.insertAdjacentHTML('beforeend', CHEV)
      own.setAttribute('aria-label', t('botMenu'))
      return
    }
    if (brandMode === 'standalone') return
    if (brandMode !== '') closeMenu()
    brandMode = 'standalone'
    artwork = false
    own.innerHTML = '<span class="is-brand__mark"></span><span class="is-brand__name"></span>' + CHEV
    own.setAttribute('aria-label', t('appMenu'))
  }

  function plainTopButtons() {
    return [...document.querySelectorAll('.bt-side-top > button.bt-round:not(.bt-side-collapse):not(.bt-ib-trigger):not(.bt-update)')]
  }

  function sourceTool(id) {
    if (id === 'inbox') {
      const inbox =
        document.querySelector('.bt-side-top > button.bt-ib-trigger') ||
        document.querySelector('.bt-leftcol-foot-rail > button.bt-ib-trigger')
      if (inbox !== null) return inbox
      for (const button of plainTopButtons()) {
        if (/新建分组|new section/i.test((button.getAttribute('aria-label') || '').trim())) return button
      }
      return null
    }
    const plain = plainTopButtons()
    if (id === 'search') {
      for (const button of plain) {
        if (/搜索|search|検索|검색|rechercher|buscar/i.test((button.getAttribute('aria-label') || '').trim())) return button
      }
      return plain.length >= 2 ? plain[0] : null
    }
    if (id === 'new') {
      for (const button of plain) {
        const label = (button.getAttribute('aria-label') || '').trim()
        if (/^(?:新建(?:…|\.\.\.)?$|new(?:…|\.\.\.)?$|新規|새로|nouveau|nuevo)/i.test(label) && !/分组|section/i.test(label)) return button
      }
      if (plain.length >= 2) return plain[plain.length - 1]
      return document.querySelector('.bt-leftcol-foot-rail > button.bt-round:not(.bt-ib-trigger):not(.bt-update)')
    }
    return null
  }

  function saveToolArt() {
    prefs.writeJson(BOT_TOOLS_KEY, Object.fromEntries(toolArt))
  }

  function makeTools() {
    const box = document.createElement('div')
    box.className = 'is-bot-tools'
    box.setAttribute(PLUGIN_ATTR, PLUGIN_ID)
    for (const spec of TOOL_SPECS) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'is-bot-tool'
      button.setAttribute('data-is-bot-tool', spec.id)
      const label = t(spec.labelKey)
      button.setAttribute('aria-label', label)
      button.title = label
      const icon = document.createElement('span')
      icon.className = 'is-bot-tool__icon'
      const badge = document.createElement('span')
      badge.className = 'is-bot-tool__badge'
      badge.setAttribute('aria-hidden', 'true')
      badge.hidden = true
      button.append(icon, badge)
      button.addEventListener('mousedown', (event) => event.preventDefault())
      button.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        activateTool(spec.id)
      })
      tools.set(spec.id, { button, icon, badge, spec })
      box.appendChild(button)
    }
    toolsRoot = box
    return box
  }

  function removeTools() {
    if (toolsRoot !== null) { toolsRoot.remove(); toolsRoot = null }
    tools.clear()
    appliedArt.clear()
  }

  function waitFor(find, timeout) {
    return new Promise((resolve) => {
      if (disposed) { resolve(null); return }
      let done = false
      let frame = 0
      const started = Date.now()
      const observer = new MutationObserver(check)
      const abort = () => finish(null)
      activeWaiters.add(abort)
      function finish(found) {
        if (done) return
        done = true
        activeWaiters.delete(abort)
        observer.disconnect()
        if (frame !== 0) window.cancelAnimationFrame(frame)
        resolve(found)
      }
      function check() {
        if (done || disposed) { finish(null); return }
        const found = find()
        if (found !== null) { finish(found); return }
        if (Date.now() - started >= timeout) { finish(null); return }
        if (frame === 0) frame = window.requestAnimationFrame(() => { frame = 0; check() })
      }
      observer.observe(document.body, { childList: true, subtree: true })
      check()
    })
  }

  async function activateTool(id) {
    if (disposed || toolBusy) return
    const direct = sourceTool(id)
    if (direct !== null) { direct.click(); return }
    const toggle = document.querySelector('.bt-title-toggle')
    if (toggle === null) return
    const expanded = document.querySelector('.bt-leftcol[data-left="open"]') !== null
    toolBusy = true
    try {
      if (!expanded) toggle.click()
      const target = await waitFor(() => sourceTool(id), 800)
      if (disposed) return
      if (target !== null) target.click()
      if (!expanded) {
        await new Promise((resolve) => window.requestAnimationFrame(resolve))
        if (disposed || document.body.getAttribute('data-is-mode') !== 'bot') return
        const back = document.querySelector('.bt-title-toggle')
        if (back !== null && document.querySelector('.bt-leftcol[data-left="open"]') !== null) back.click()
      }
    } finally {
      toolBusy = false
    }
  }

  function surfaceSwitch() {
    if (brandMode === 'bot') return { label: t('toAgentSurface'), run: toAgentSurface }
    if (document.querySelector('.bt-return') !== null) return { label: t('toBotSurface'), run: toBotSurface }
    return null
  }

  function toBotSurface() {
    const back = document.querySelector('.bt-return')
    if (back !== null) back.click()
  }

  async function toAgentSurface() {
    if (disposed || toolBusy) return
    const ACCOUNT = 'button.bt-account[aria-haspopup="menu"]'
    toolBusy = true
    try {
      let account = document.querySelector(ACCOUNT)
      if (account === null) {
        const toggle = document.querySelector('.bt-title-toggle')
        if (toggle === null) return
        toggle.click()
        account = await waitFor(() => document.querySelector(ACCOUNT), 800)
      }
      if (account === null || disposed) return
      if (account.getAttribute('aria-expanded') !== 'true') account.click()
      const item = await waitFor(() => {
        const list = document.querySelector('.bt-account-menu')
        if (list === null) return null
        return [...list.querySelectorAll('button')].find((b) => /agent/i.test(b.textContent || '')) || null
      }, 800)
      if (item !== null && !disposed) item.click()
    } finally {
      toolBusy = false
    }
  }

  const sidebarCollapsed = () => document.querySelector('[class*="_frame"][data-sidebar-collapsed]') !== null

  const KEY_NAMES = { Control: 'Ctrl', Meta: 'Meta', Alt: 'Alt', Shift: 'Shift', Escape: 'Esc', Space: 'Space' }
  const bandTip = document.createElement('span')
  bandTip.className = 'is-glow__tip is-band-tip'
  bandTip.setAttribute('role', 'tooltip')
  bandTip.setAttribute('data-side', 'bottom')
  bandTip.setAttribute('data-align', 'center')
  bandTip.setAttribute(PLUGIN_ATTR, PLUGIN_ID)
  let tipAnchor = null
  let tipTimer = 0
  function hideBandTip() {
    clearTimeout(tipTimer)
    tipTimer = 0
    tipAnchor = null
    if (bandTip.isConnected) bandTip.remove()
  }
  function tipFor(target) {
    if (!(target instanceof Element)) return null
    const brandVal = root.getAttribute('data-is-brand')
    if (brandVal === 'standalone' && !sidebarCollapsed()) {
      const fresh = target.closest('[data-slot="sidebar"] button[class*="_newSession"]')
      if (fresh !== null) return { anchor: fresh, label: fresh.getAttribute('aria-label') || t('newSession'), keys: fresh.getAttribute('aria-keyshortcuts') }
    }
    return null
  }
  function showBandTip(info) {
    const r = info.anchor.getBoundingClientRect()
    if (r.width === 0) return
    bandTip.textContent = ''
    const label = document.createElement('span')
    label.textContent = info.label
    bandTip.appendChild(label)
    const combo = (info.keys || '').split(' ')[0]
    const parts = combo ? combo.split('+').filter(Boolean) : []
    if (parts.length > 0) {
      const keys = document.createElement('span')
      keys.className = 'is-band-tip__keys'
      parts.forEach((part, index) => {
        if (index > 0) {
          const sep = document.createElement('kbd')
          sep.className = 'is-band-tip__sep'
          sep.textContent = '+'
          keys.appendChild(sep)
        }
        const key = document.createElement('kbd')
        key.className = 'is-band-tip__key'
        key.textContent = KEY_NAMES[part] || (part.length === 1 ? part.toUpperCase() : part)
        keys.appendChild(key)
      })
      bandTip.appendChild(keys)
      bandTip.setAttribute('data-has-shortcut', '')
    } else {
      bandTip.removeAttribute('data-has-shortcut')
    }
    bandTip.style.left = Math.round(r.left + r.width / 2) + 'px'
    bandTip.style.top = Math.round(r.bottom + 6) + 'px'
    document.body.appendChild(bandTip)
  }
  const onTipOver = (event) => {
    const info = tipFor(event.target)
    if (info === null) { if (tipAnchor !== null && !tipAnchor.contains(event.target)) hideBandTip(); return }
    if (info.anchor === tipAnchor) return
    hideBandTip()
    tipAnchor = info.anchor
    tipTimer = setTimeout(() => { if (tipAnchor === info.anchor) showBandTip(info) }, 500)
  }
  const onTipOut = (event) => {
    if (tipAnchor !== null && !(event.relatedTarget instanceof Node && tipAnchor.contains(event.relatedTarget))) hideBandTip()
  }

  function syncTools(on) {
    if (!on) { removeTools(); return }
    if (toolsRoot === null) document.body.appendChild(makeTools())
    else if (!toolsRoot.isConnected) document.body.appendChild(toolsRoot)
    for (const spec of TOOL_SPECS) {
      const entry = tools.get(spec.id)
      if (entry === undefined) continue
      const { button, icon, badge } = entry
      const fallbackLabel = t(spec.labelKey)
      const source = sourceTool(spec.id)
      if (source !== null) {
        const svg = source.querySelector('svg')
        if (svg !== null) {
          const html = svg.outerHTML
          if (toolArt.get(spec.id) !== html) {
            toolArt.set(spec.id, html)
            saveToolArt()
          }
        }
        const text = (source.getAttribute('aria-label') || fallbackLabel).trim() || fallbackLabel
        const title = (source.getAttribute('title') || text).trim() || text
        if (button.title !== title) button.title = title
        if (button.getAttribute('aria-label') !== text) button.setAttribute('aria-label', text)
        const current = source.getAttribute('aria-current')
        if (current === 'page') {
          if (button.getAttribute('aria-current') !== 'page') button.setAttribute('aria-current', 'page')
        } else if (button.hasAttribute('aria-current')) {
          button.removeAttribute('aria-current')
        }
        if (source.hasAttribute('data-has')) {
          if (!button.hasAttribute('data-has')) button.setAttribute('data-has', '')
        } else if (button.hasAttribute('data-has')) {
          button.removeAttribute('data-has')
        }
        const srcBadge = source.querySelector('.bt-ib-badge')
        const countText = srcBadge !== null ? (srcBadge.textContent || '').trim() : ''
        if (countText !== '') {
          if (badge.textContent !== countText) badge.textContent = countText
          if (badge.hidden) badge.hidden = false
        } else {
          if (!badge.hidden) badge.hidden = true
          if (badge.textContent !== '') badge.textContent = ''
        }
      } else {
        if (button.title !== fallbackLabel) button.title = fallbackLabel
        if (button.getAttribute('aria-label') !== fallbackLabel) button.setAttribute('aria-label', fallbackLabel)
        if (spec.id === 'inbox') {
          const open = document.querySelector('.bt-ib-pane') !== null
          if (open) {
            if (button.getAttribute('aria-current') !== 'page') button.setAttribute('aria-current', 'page')
          } else if (button.hasAttribute('aria-current')) {
            button.removeAttribute('aria-current')
          }
        }
      }
      const art = toolArt.get(spec.id) || spec.fallbackSvg
      if (appliedArt.get(spec.id) !== art) {
        icon.innerHTML = art
        appliedArt.set(spec.id, art)
      }
    }
  }

  let brand = null
  let menu = null
  let pinned = null
  let settle = 0
  let watchedCenter = null
  const onBoxResize = () => { if (!disposed) bus.schedule(['header']) }
  const watchCenter = (on) => {
    const center = on ? document.querySelector('[class*="_centerCol"]') : null
    if (center === watchedCenter) return
    if (watchedCenter !== null) bus.unobserveResize(watchedCenter, onBoxResize)
    watchedCenter = center
    if (center !== null) bus.observeResize(center, onBoxResize)
  }
  const watchedBotHosts = new Set()
  const botToolsObserver = new MutationObserver(() => {
    if (!disposed) bus.schedule(['header'])
  })
  function watchBotHosts(on) {
    const next = new Set()
    if (on) {
      for (const sel of ['.bt-side-top', '.bt-leftcol-foot-rail']) {
        const el = document.querySelector(sel)
        if (el !== null) next.add(el)
      }
    }
    let changed = next.size !== watchedBotHosts.size
    if (!changed) {
      for (const el of next) { if (!watchedBotHosts.has(el)) { changed = true; break } }
    }
    if (!changed) return
    botToolsObserver.disconnect()
    watchedBotHosts.clear()
    for (const el of next) {
      botToolsObserver.observe(el, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['aria-current', 'data-has', 'aria-label', 'title'],
      })
      watchedBotHosts.add(el)
    }
  }

  function nativeButtons() {
    const host = document.querySelector('[data-windows-menu]')
    if (host === null || host.shadowRoot === null) return { host, buttons: [] }
    return { host, buttons: [...host.shadowRoot.querySelectorAll('[role="menuitem"]')] }
  }

  function closeMenu() {
    if (menu !== null) { menu.remove(); menu = null }
    if (brand !== null) brand.setAttribute('aria-expanded', 'false')
  }

  function unpin() {
    if (pinned === null) return
    pinned.removeAttribute('data-is-menu-open')
    pinned.style.removeProperty('left')
    pinned.style.removeProperty('top')
    pinned = null
  }

  function openNative(index, item) {
    const { host, buttons } = nativeButtons()
    const button = buttons[index]
    if (host === null || button === undefined) return
    const r = item.getBoundingClientRect()
    host.setAttribute('data-is-menu-open', '')
    host.style.setProperty('left', '0px', 'important')
    host.style.setProperty('top', '0px', 'important')
    const b = button.getBoundingClientRect()
    const h = host.getBoundingClientRect()
    host.style.setProperty('left', Math.round(r.right + 4 - (b.left - h.left)) + 'px', 'important')
    host.style.setProperty('top', Math.round(r.top - (b.bottom - h.top)) + 'px', 'important')
    cancelNativeWatch()
    pinned = host
    item.setAttribute('data-open', '')
    activeNativeItem = item
    const done = new MutationObserver(() => {
      if (disposed || button.getAttribute('aria-expanded') === 'true') return
      cancelNativeWatch()
      unpin()
      settle = setTimeout(() => {
        settle = 0
        if (!disposed) closeMenu()
      }, 250)
    })
    activeNativeDone = done
    done.observe(button, { attributes: true, attributeFilter: ['aria-expanded'] })
    button.click()
    if (button.getAttribute('aria-expanded') !== 'true') { cancelNativeWatch(); unpin() }
  }

  function openMenu() {
    closeMenu()
    const { buttons } = nativeButtons()
    menu = document.createElement('div')
    menu.className = 'is-brand-menu'
    menu.setAttribute('role', 'menu')
    menu.setAttribute(PLUGIN_ATTR, PLUGIN_ID)
    const labels = buttons.length > 0 ? buttons.map((b) => (b.textContent || '').trim()) : [t('fallbackApp'), t('fallbackEdit')]
    const swap = surfaceSwitch()
    if (swap !== null) {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'is-brand-menu__item is-brand-menu__item--surface'
      item.setAttribute('role', 'menuitem')
      item.innerHTML = '<span class="is-brand-menu__label"></span>'
      item.firstChild.textContent = swap.label
      item.addEventListener('mousedown', (event) => event.preventDefault())
      item.addEventListener('click', (event) => {
        event.stopPropagation()
        closeMenu()
        swap.run()
      })
      item.addEventListener('keydown', (event) => {
        const items = [...menu.querySelectorAll('.is-brand-menu__item')]
        const at = items.indexOf(item)
        if (event.key === 'ArrowDown') { event.preventDefault(); items[(at + 1) % items.length].focus() }
        else if (event.key === 'ArrowUp') { event.preventDefault(); items[(at + items.length - 1) % items.length].focus() }
      })
      const sep = document.createElement('div')
      sep.className = 'is-brand-menu__sep'
      sep.setAttribute('role', 'separator')
      menu.append(item, sep)
    }
    labels.forEach((label, index) => {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'is-brand-menu__item'
      item.setAttribute('role', 'menuitem')
      item.setAttribute('aria-haspopup', 'menu')
      item.innerHTML = '<span class="is-brand-menu__label"></span>' +
        spriteIconHtml('chevronRight', { className: 'is-brand-menu__chev', size: 10 })
      item.firstChild.textContent = label
      item.addEventListener('mousedown', (event) => event.preventDefault())
      item.addEventListener('click', (event) => { event.stopPropagation(); openNative(index, item) })
      item.addEventListener('keydown', (event) => {
        const items = [...menu.querySelectorAll('.is-brand-menu__item')]
        const at = items.indexOf(item)
        if (event.key === 'ArrowDown') { event.preventDefault(); items[(at + 1) % items.length].focus() }
        else if (event.key === 'ArrowUp') { event.preventDefault(); items[(at + items.length - 1) % items.length].focus() }
        else if (event.key === 'ArrowRight') { event.preventDefault(); openNative(index, item) }
      })
      menu.appendChild(item)
    })
    const r = brand.getBoundingClientRect()
    menu.style.left = Math.round(r.left) + 'px'
    menu.style.top = Math.round(r.bottom + 6) + 'px'
    document.body.appendChild(menu)
    brand.setAttribute('aria-expanded', 'true')
  }

  const onClick = (event) => {
    if (brand === null || !brand.contains(event.target)) return
    event.preventDefault()
    event.stopPropagation()
    if (menu !== null) closeMenu(); else openMenu()
  }
  const onKeyUp = (event) => {
    if (event.key === 'Escape' && settle !== 0) { clearTimeout(settle); settle = 0 }
  }
  const onKey = (event) => {
    if (brand !== null && brand.contains(event.target) && (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown')) {
      event.preventDefault()
      event.stopPropagation()
      openMenu()
      const first = menu && menu.querySelector('.is-brand-menu__item')
      if (first) first.focus()
      return
    }
    if (event.key === 'Escape' && settle !== 0) { clearTimeout(settle); settle = 0; return }
    if (event.key === 'Escape' && menu !== null && pinned === null) { closeMenu(); if (brand) brand.focus() }
  }
  const onDown = (event) => {
    if (settle !== 0) { clearTimeout(settle); settle = 0 }
    if (menu === null || pinned !== null) return
    if (menu.contains(event.target) || (brand !== null && brand.contains(event.target))) return
    closeMenu()
  }

  function setTitleVar(name, value) {
    if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value)
  }

  function clearTitleVars() {
    root.style.removeProperty('--is-bot-head-left')
    root.style.removeProperty('--is-bot-head-right')
    root.style.removeProperty('--is-bot-pod-center')
    root.style.removeProperty('--is-bot-pod-max')
    root.style.removeProperty('--is-bot-pod-open-width')
  }

  function syncTitle(ownRight, toggleW) {
    const toolsRect = toolsRoot !== null && toolsRoot.isConnected ? toolsRoot.getBoundingClientRect() : null
    const toolsAnchor = toolsRect !== null && toolsRect.width > 0 ? toolsRect : null
    const glow = document.querySelector('body > .is-glow')
    const glowRect = glow === null ? null : glow.getBoundingClientRect()
    const btHead = document.querySelector('.bt-head')
    const card = document.querySelector('[class*="_centerCol"]') ?? (btHead !== null ? btHead.closest('header[class*="_header"]') : null)
    const cardRect = card !== null ? card.getBoundingClientRect() : null

    const headLeft = toolsAnchor !== null
      ? Math.round(toolsAnchor.right) + 12
      : Math.round(ownRight) + 6 + (toggleW > 0 ? toggleW + 12 : 12)
    const headRight = glowRect !== null && glowRect.left > 0
      ? Math.round(glowRect.left) - 12
      : window.innerWidth - captionWidth() - 12
    setTitleVar('--is-bot-head-left', headLeft + 'px')
    setTitleVar('--is-bot-head-right', headRight + 'px')
    if (cardRect === null) {
      root.style.removeProperty('--is-bot-pod-center')
      root.style.removeProperty('--is-bot-pod-max')
      root.style.removeProperty('--is-bot-pod-open-width')
      return
    }
    if (cardRect.width <= 0) return
    const available = Math.max(0, Math.round(cardRect.width) - 48)
    const openWidth = Math.min(560, available)
    const center = cardRect.left + cardRect.width / 2
    setTitleVar('--is-bot-pod-center', Math.round(center) + 'px')
    setTitleVar('--is-bot-pod-max', available + 'px')
    setTitleVar('--is-bot-pod-open-width', openWidth + 'px')
  }

  function release() {
    cancelWaiters()
    cancelNativeWatch()
    closeMenu()
    unpin()
    brand = null
    own.remove()
    root.removeAttribute('data-is-brand')
    root.style.removeProperty('--is-brand-right')
    root.style.removeProperty('--is-bot-tools-left')
    clearTitleVars()
    removeTools()
    hideBandTip()
  }

  function labelBotReturn() {
    const back = document.querySelector('button.bt-return')
    if (back === null) return
    const name = back.querySelector('.bt-return-name')
    const label = (name !== null && name.textContent ? name.textContent.trim() : '') || t('toBotSurface')
    if (back.title !== label) back.title = label
  }

  function sync() {
    if (disposed) return
    labelBotReturn()
    const mode = document.body.getAttribute('data-is-mode')
    const yielded =
      mode === 'yielded' ||
      mode === 'disabled' ||
      root.hasAttribute('data-is-yielded') ||
      root.hasAttribute(DISABLED_ATTR) ||
      root.hasAttribute('data-dsh-skin')
    const winBand =
      root.getAttribute(SURFACE_ATTR) !== 'web' &&
      root.hasAttribute('data-windows-titlebar') &&
      !root.hasAttribute('data-fullscreen')
    const active = !yielded && (mode === 'standalone' || mode === 'bot') && winBand
    if (!active) {
      watchCenter(false)
      watchBotHosts(false)
      clearTitleVars()
      if (brand !== null) release()
      syncTools(false)
      return
    }
    if (mode === 'bot') {
      renderBrand('bot')
      if (own.getAttribute('aria-label') !== t('botMenu')) own.setAttribute('aria-label', t('botMenu'))
    } else {
      renderBrand('standalone')
      if (own.getAttribute('aria-label') !== t('appMenu')) own.setAttribute('aria-label', t('appMenu'))
      copyArtwork()
      if (!artwork) {
        watchCenter(false)
        watchBotHosts(false)
        clearTitleVars()
        if (brand !== null) release()
        syncTools(false)
        return
      }
    }
    const wasConnected = brand !== null && own.isConnected
    if (brand === null) {
      brand = own
      document.body.appendChild(own)
    } else if (!own.isConnected) {
      document.body.appendChild(own)
    }
    const brandChanged = root.getAttribute('data-is-brand') !== mode || !wasConnected
    if (brandChanged) root.setAttribute('data-is-brand', mode)

    // Batch geometry reads before CSS var writes (computes toolsLeft arithmetically
    // from ownRight + toggleW instead of forcing a post-write reflow).
    const ownRect = own.getBoundingClientRect()
    const ownRight = Math.round(ownRect.right)
    const rightPx = ownRight + 6 + 'px'
    if (mode !== 'bot') {
      if (root.style.getPropertyValue('--is-brand-right') !== rightPx) root.style.setProperty('--is-brand-right', rightPx)
      watchCenter(false)
      watchBotHosts(false)
      clearTitleVars()
      syncTools(false)
      return
    }
    const toggle = document.querySelector('.bt-title-toggle')
    const toggleW = toggle !== null ? Math.round(toggle.getBoundingClientRect().width) : 28
    const toolsLeft = ownRight + 6 + (toggleW > 0 ? toggleW : 28) + 6 + 'px'
    if (root.style.getPropertyValue('--is-brand-right') !== rightPx) root.style.setProperty('--is-brand-right', rightPx)
    if (root.style.getPropertyValue('--is-bot-tools-left') !== toolsLeft) root.style.setProperty('--is-bot-tools-left', toolsLeft)
    watchCenter(true)
    watchBotHosts(true)
    syncTools(true)
    syncTitle(ownRight, toggleW)
  }

  const onBlur = () => { if (!disposed && pinned === null) closeMenu() }

  sync()
  window.addEventListener('click', onClick, true)
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('keyup', onKeyUp, true)
  document.addEventListener('pointerdown', onDown, true)
  document.addEventListener('pointerover', onTipOver, true)
  document.addEventListener('pointerout', onTipOut, true)
  document.addEventListener('pointerdown', hideBandTip, true)
  window.addEventListener('blur', onBlur)
  const unsub = bus.subscribe(['mode', 'yield', 'shell', 'header', 'lang'], sync, 45)
  bus.observeResize(own, onBoxResize)
  return () => {
    disposed = true
    unsub()
    botToolsObserver.disconnect()
    watchedBotHosts.clear()
    bus.unobserveResize(own, onBoxResize)
    if (watchedCenter !== null) { bus.unobserveResize(watchedCenter, onBoxResize); watchedCenter = null }
    window.removeEventListener('click', onClick, true)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('blur', onBlur)
    document.removeEventListener('pointerdown', onDown, true)
    document.removeEventListener('pointerover', onTipOver, true)
    document.removeEventListener('pointerout', onTipOut, true)
    document.removeEventListener('pointerdown', hideBandTip, true)
    release()
  }
}
