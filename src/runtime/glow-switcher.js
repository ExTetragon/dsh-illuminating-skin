// Glow switcher runtime: mounts the title-bar appearance trigger & popover menu.
import { BAND_OFF_ATTR, DISABLED_ATTR, PLUGIN_ATTR, PLUGIN_ID } from './constants.js'
import { spriteIconHtml } from './icons.js'
import { GLOW_PRESETS, glowToHex, hexToGlow, normalizeGlow, prefs } from './prefs.js'
import { t } from './i18n.js'

export function findGlowHost() {
  if (document.querySelector('.bt-head') !== null) return document.body
  const header = document.querySelector('[data-slot="conversation.header"]')
  const utilities = header === null ? null : header.querySelector('[class*="_headerUtilities"]')
  if (utilities !== null) return utilities
  const corner = header === null ? null : header.querySelector('[data-conversation-header-corner]')
  if (corner !== null) return corner
  return document.body
}

export function mountGlowSwitcher(ctx, bus, settingsLink) {
  const root = document.createElement('div')
  root.className = 'is-glow'
  root.setAttribute(PLUGIN_ATTR, PLUGIN_ID)
  root.setAttribute('data-dsh-glow-switcher', '')

  const trigger = document.createElement('button')
  trigger.type = 'button'
  trigger.className = 'is-glow__trigger'
  trigger.setAttribute('aria-haspopup', 'listbox')
  trigger.setAttribute('aria-expanded', 'false')
  trigger.innerHTML =
    '<span class="is-glow__swatch"></span>' +
    spriteIconHtml('chevronDown', { className: 'is-glow__chev', size: 10 })

  const menu = document.createElement('div')
  menu.className = 'is-glow__menu'
  menu.setAttribute(PLUGIN_ATTR, PLUGIN_ID)
  menu.setAttribute('role', 'listbox')
  menu.hidden = true

  const head = document.createElement('div')
  head.className = 'is-glow__head'
  menu.appendChild(head)

  let open = false

  const optionEntries = GLOW_PRESETS.map((preset) => {
    const option = document.createElement('button')
    option.type = 'button'
    option.className = 'is-glow__opt'
    option.setAttribute('role', 'option')
    option.setAttribute('data-rgb', preset.rgb)

    const dot = document.createElement('span')
    dot.className = 'is-glow__dot'
    dot.style.background = 'rgb(' + preset.rgb + ')'

    const name = document.createElement('span')
    name.className = 'is-glow__name'

    const check = document.createElement('span')
    check.className = 'is-glow__check'
    check.innerHTML = spriteIconHtml('check', { size: 13 })

    option.append(dot, name, check)
    option.addEventListener('click', () => {
      applyGlow(preset.rgb, true)
      setOpenState(false)
      trigger.focus()
    })
    menu.appendChild(option)
    return { option, name, preset }
  })

  const custom = document.createElement('div')
  custom.className = 'is-glow__custom'
  const customLabel = document.createElement('span')
  customLabel.className = 'is-glow__custom-label'
  const picker = document.createElement('input')
  picker.type = 'color'
  picker.className = 'is-glow__color'
  const hexText = document.createElement('span')
  hexText.className = 'is-glow__hex'
  picker.addEventListener('input', () => {
    const rgb = hexToGlow(picker.value)
    if (rgb !== null) applyGlow(rgb, true)
  })
  custom.append(customLabel, picker, hexText)
  menu.appendChild(custom)

  const toggle = document.createElement('div')
  toggle.className = 'is-glow__toggle'
  const toggleLabel = document.createElement('span')
  toggleLabel.className = 'is-glow__toggle-label'
  const toggleSwitch = document.createElement('button')
  toggleSwitch.type = 'button'
  toggleSwitch.className = 'is-glow__switch'
  toggleSwitch.setAttribute('role', 'switch')
  toggleSwitch.setAttribute('aria-checked', 'false')
  const knob = document.createElement('span')
  knob.className = 'is-glow__knob'
  toggleSwitch.appendChild(knob)
  toggle.append(toggleLabel, toggleSwitch)
  menu.appendChild(toggle)

  function applyBand(on) {
    if (on) document.documentElement.removeAttribute(BAND_OFF_ATTR)
    else document.documentElement.setAttribute(BAND_OFF_ATTR, '')
  }

  const themeRow = document.createElement('div')
  themeRow.className = 'is-glow__toggle is-glow__theme'
  const themeLabel = document.createElement('span')
  themeLabel.className = 'is-glow__toggle-label'
  const themeButton = document.createElement('button')
  themeButton.type = 'button'
  themeButton.className = 'is-glow__theme-value'
  themeRow.append(themeLabel, themeButton)
  menu.appendChild(themeRow)

  const moreRow = document.createElement('button')
  moreRow.type = 'button'
  moreRow.className = 'is-glow__more'
  moreRow.innerHTML = spriteIconHtml('sliders', { className: 'is-glow__more-ico', size: 13 }) + '<span class="is-glow__more-label"></span>'
  const moreLabel = moreRow.querySelector('.is-glow__more-label')
  const syncMoreVisible = () => {
    moreRow.hidden = !(settingsLink && typeof settingsLink.isAvailable === 'function' && settingsLink.isAvailable())
  }
  syncMoreVisible()
  moreRow.addEventListener('click', () => {
    setOpenState(false)
    if (settingsLink && typeof settingsLink.open === 'function') settingsLink.open()
  })
  menu.appendChild(moreRow)

  const THEME_CYCLE = ['light', 'dark', 'system']

  function themeService() {
    return ctx !== undefined && ctx.theme !== undefined ? ctx.theme : null
  }

  function readPreference() {
    const service = themeService()
    if (service === null) return null
    try {
      const snapshot = service.getTheme()
      if (snapshot === null || snapshot === undefined) return null
      const value = snapshot.preference ?? (snapshot.active && snapshot.active.id)
      return typeof value === 'string' ? value : null
    } catch (error) {
      return null
    }
  }

  function actualScheme() {
    return document.body.hasAttribute('data-ds-dark-theme') ? 'dark' : 'light'
  }

  function nextPreference(current) {
    if (current === 'system') return actualScheme() === 'dark' ? 'light' : 'dark'
    const index = THEME_CYCLE.indexOf(current)
    if (index < 0) return 'dark'
    return THEME_CYCLE[(index + 1) % THEME_CYCLE.length]
  }

  function syncTheme() {
    const current = readPreference()
    const key = current === 'light' || current === 'dark' || current === 'system' ? 'theme.' + current : 'theme.system'
    themeButton.textContent = t(key)
    themeButton.setAttribute('data-theme', current || 'system')
  }

  const tip = document.createElement('span')
  tip.className = 'is-glow__tip'
  tip.setAttribute('role', 'tooltip')
  tip.setAttribute('data-side', 'bottom')
  tip.setAttribute('data-align', 'center')
  tip.setAttribute(PLUGIN_ATTR, PLUGIN_ID)

  function syncLocale() {
    trigger.setAttribute('aria-label', t('appearance'))
    menu.setAttribute('aria-label', t('appearance'))
    head.textContent = t('topGlow')
    for (const entry of optionEntries) {
      entry.name.textContent = t(entry.preset.labelKey)
    }
    customLabel.textContent = t('custom')
    picker.setAttribute('aria-label', t('customAria'))
    toggleLabel.textContent = t('cardGlass')
    toggleSwitch.setAttribute('aria-label', t('cardGlassAria'))
    themeLabel.textContent = t('theme')
    themeButton.setAttribute('aria-label', t('themeAria'))
    moreLabel.textContent = t('moreSettings')
    tip.textContent = t('appearance')
    syncTheme()
  }

  themeButton.addEventListener('click', () => {
    const service = themeService()
    if (service === null) return
    const current = readPreference() || 'system'
    try {
      service.setTheme(nextPreference(current))
    } catch (error) {
      return
    }
    syncTheme()
    themeButton.focus()
  })

  syncLocale()
  const themeObserver = new MutationObserver(() => { if (!disposed) syncTheme() })
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })

  let cardGlassOn = false

  function applyCardGlass(on, persist) {
    cardGlassOn = on
    if (on) document.documentElement.setAttribute('data-dsh-card-glass', 'on')
    else document.documentElement.removeAttribute('data-dsh-card-glass')
    toggleSwitch.setAttribute('aria-checked', on ? 'true' : 'false')
    if (persist) prefs.saveCardGlass(on)
  }

  toggleSwitch.addEventListener('click', () => applyCardGlass(!cardGlassOn, true))

  function syncGlow(rgb) {
    const current = normalizeGlow(rgb)
    for (const { option } of optionEntries) {
      option.setAttribute('data-active', option.getAttribute('data-rgb') === current ? 'true' : 'false')
    }
    const hex = glowToHex(current)
    picker.value = hex
    hexText.textContent = hex
  }

  function applyGlow(rgb, persist) {
    const next = normalizeGlow(rgb)
    document.documentElement.style.setProperty('--is-glow-rgb', next)
    if (persist) prefs.saveGlow(next)
    syncGlow(next)
  }

  let tipTimer = 0
  function hideTip() {
    clearTimeout(tipTimer)
    tipTimer = 0
    if (tip.isConnected) tip.remove()
  }
  function showTip() {
    if (open) return
    const r = trigger.getBoundingClientRect()
    if (r.width === 0) return
    tip.style.left = Math.round(r.left + r.width / 2) + 'px'
    tip.style.top = Math.round(r.bottom + 6) + 'px'
    document.body.appendChild(tip)
  }
  trigger.addEventListener('pointerenter', () => {
    clearTimeout(tipTimer)
    tipTimer = setTimeout(showTip, 500)
  })
  trigger.addEventListener('pointerleave', hideTip)
  trigger.addEventListener('pointerdown', hideTip)

  function positionMenu() {
    const r = trigger.getBoundingClientRect()
    if (r.width === 0) return
    const top = Math.max(8, Math.round(r.bottom + 8))
    const width = document.documentElement.clientWidth
    const height = document.documentElement.clientHeight
    const right = Math.min(Math.round(width - r.right), width - menu.offsetWidth - 8)
    menu.style.top = top + 'px'
    menu.style.right = Math.max(8, right) + 'px'
    menu.style.maxHeight = Math.max(0, height - top - 8) + 'px'
  }

  function setOpenState(next) {
    if (next) {
      hideTip()
      syncTheme()
      if (!menu.isConnected && document.body) document.body.appendChild(menu)
    }
    open = next
    menu.hidden = !next
    trigger.setAttribute('aria-expanded', next ? 'true' : 'false')
    if (next) {
      positionMenu()
      const active = optionEntries.find((e) => e.option.getAttribute('data-active') === 'true')
      if (active !== undefined) {
        active.option.focus({ preventScroll: true })
        active.option.scrollIntoView({ block: 'nearest' })
      }
    }
  }

  const onMenuResize = () => { if (open && !disposed) positionMenu() }
  window.addEventListener('resize', onMenuResize, { passive: true })

  trigger.addEventListener('click', (event) => {
    event.stopPropagation()
    setOpenState(!open)
  })
  trigger.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setOpenState(true)
    }
  })
  const onEscapeKey = (event) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation()
      setOpenState(false)
      trigger.focus()
    }
  }
  root.addEventListener('keydown', onEscapeKey)
  menu.addEventListener('keydown', onEscapeKey)

  const onPointerDown = (event) => {
    if (open && !root.contains(event.target) && !menu.contains(event.target)) setOpenState(false)
  }
  document.addEventListener('pointerdown', onPointerDown, true)

  let disposed = false
  let yieldedState = false
  const isYielded = () =>
    document.body.getAttribute('data-is-mode') === 'yielded' ||
    document.body.getAttribute('data-is-mode') === 'disabled' ||
    document.documentElement.hasAttribute('data-is-yielded') ||
    document.documentElement.hasAttribute(DISABLED_ATTR) ||
    document.documentElement.hasAttribute('data-dsh-skin')

  function applyYieldState() {
    if (disposed) return
    const nextYield = isYielded()
    if (nextYield === yieldedState) return
    yieldedState = nextYield
    if (nextYield) {
      setOpenState(false)
      hideTip()
      document.documentElement.style.removeProperty('--is-glow-rgb')
      document.documentElement.removeAttribute('data-dsh-card-glass')
      document.documentElement.removeAttribute(BAND_OFF_ATTR)
    } else {
      applyGlow(prefs.readGlow(), false)
      applyCardGlass(prefs.readCardGlass(), false)
      applyBand(prefs.readHeaderBand())
      place()
    }
  }

  root.append(trigger)
  if (document.body) document.body.appendChild(menu)
  if (isYielded()) {
    yieldedState = true
  } else {
    applyBand(prefs.readHeaderBand())
    applyGlow(prefs.readGlow(), false)
    applyCardGlass(prefs.readCardGlass(), false)
  }

  let parkedInBot = false
  function place() {
    if (disposed || isYielded()) return
    const host = findGlowHost()
    if (host === null) return
    parkedInBot = document.querySelector('.bt-head') !== null
    if (root.parentNode !== host) {
      if (host === document.body || (host.nodeType === 1 && host.hasAttribute('data-conversation-header-corner'))) {
        host.append(root)
      } else {
        host.prepend(root)
      }
    }
  }
  function parkedOnFallback() {
    if (parkedInBot || root.parentNode === null) return false
    return root.parentNode === document.body || (root.parentNode.nodeType === 1 && root.parentNode.hasAttribute('data-conversation-header-corner'))
  }
  place()

  function syncPlacement(batch) {
    if (disposed) return
    if (batch && batch.has('lang')) syncLocale()
    applyYieldState()
    if (yieldedState) return
    if (!root.isConnected) { place(); return }
    if ((document.querySelector('.bt-head') !== null) !== parkedInBot) { place(); return }
    if (parkedOnFallback() && findGlowHost() !== root.parentNode) place()
  }

  const unsub = bus.subscribe(['mode', 'yield', 'header', 'lang'], syncPlacement, 35)
  const unsubSettings = settingsLink && typeof settingsLink.subscribe === 'function'
    ? settingsLink.subscribe(syncMoreVisible)
    : () => {}
  const unsubPrefs = prefs.subscribe((snap) => {
    if (disposed || isYielded()) return
    applyGlow(snap.glow, false)
    applyCardGlass(snap.cardGlass, false)
    applyBand(snap.headerBand)
  })

  return () => {
    disposed = true
    unsub()
    unsubSettings()
    unsubPrefs()
    themeObserver.disconnect()
    window.removeEventListener('resize', onMenuResize)
    document.removeEventListener('pointerdown', onPointerDown, true)
    hideTip()
    setOpenState(false)
    if (menu.parentNode !== null) menu.parentNode.removeChild(menu)
    if (root.parentNode !== null) root.parentNode.removeChild(root)
    document.documentElement.style.removeProperty('--is-glow-rgb')
    document.documentElement.removeAttribute('data-dsh-card-glass')
    document.documentElement.removeAttribute(BAND_OFF_ATTR)
  }
}
