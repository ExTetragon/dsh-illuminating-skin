// Native DSH Settings section (settings.section + settings.section.icon)
// and safe non-blocking "openSettings" helper for the .is-glow quick menu.
// Uses optional host React + @deepseek-ai/dsh-client-ui-primitives (zero hard
// runtime dependency: offline probes & non-React tests skip cleanly).
import { DSW_ICONS } from './icons.js'
import { t } from './i18n.js'
import { detectMode, detectYieldReason } from './mode-detector.js'
import { GLOW_PRESETS, STATS_MODES, glowToHex, hexToGlow, prefs } from './prefs.js'
import { detectSurface } from './surface.js'

const SETTINGS_MODAL_SEL = '[data-shortcut-modal="settings"]'
const SETTINGS_SECTION_ID = 'illuminating-skin'

// The host can use a different locale from the skin. Its account item
// normally carries the settings sprite, but some themes replace the icon.
const ACCOUNT_SETTINGS_LABEL = /^(?:设置|設定|settings|configuración|paramètres|einstellungen|настройки|configurações)(?:\s*(?:ctrl|control|cmd|meta|⌘)[\s+,⌘\w]*)?$/iu
const ACCOUNT_MENUS = '.bt-account-menu, [role="menu"]:not([data-context-menu])'

export function isSettingsMenuItem(el) {
  if (!el) return false
  if (typeof el.querySelector === 'function') {
    if (el.querySelector('use[href="#dsw-icon-settings-outline-regular"]')) return true
    const labelEl = el.querySelector('.bt-menu-label')
    if (labelEl !== null) {
      const labelTxt = (labelEl.textContent || '').replace(/\s+/g, ' ').trim()
      return ACCOUNT_SETTINGS_LABEL.test(labelTxt)
    }
  }
  let text = ''
  if (typeof el.cloneNode === 'function') {
    const clone = el.cloneNode(true)
    if (typeof clone.querySelectorAll === 'function') {
      for (const hint of clone.querySelectorAll('.bt-menu-hint, kbd, [class*="shortcut"], [class*="kbd"], [aria-hidden="true"]')) {
        hint.remove()
      }
    }
    text = (clone.textContent || '').replace(/\s+/g, ' ').trim()
  } else {
    text = (el.textContent || '').replace(/\s+/g, ' ').trim()
  }
  return ACCOUNT_SETTINGS_LABEL.test(text)
}

export function createSettingsNavigator() {
  let pendingObserver = null
  let pendingTimer = 0
  let sectionObserver = null
  let sectionTimer = 0

  function cancelPending() {
    if (pendingObserver !== null) { pendingObserver.disconnect(); pendingObserver = null }
    if (pendingTimer !== 0) { window.clearTimeout(pendingTimer); pendingTimer = 0 }
    if (sectionObserver !== null) { sectionObserver.disconnect(); sectionObserver = null }
    if (sectionTimer !== 0) { window.clearTimeout(sectionTimer); sectionTimer = 0 }
  }

  function clickNavSection(label) {
    const modal = document.querySelector(SETTINGS_MODAL_SEL)
    if (modal === null) return false
    const needle = String(label || 'Illuminating Skin').toLowerCase()
    const nav = modal.querySelector('.bt-settings-nav, nav') || modal
    for (const btn of nav.querySelectorAll('button, [role="tab"], [role="menuitem"]')) {
      const txt = (btn.textContent || '').trim().toLowerCase()
      if (txt === needle || txt.includes('illuminating skin')) {
        btn.click()
        return true
      }
    }
    return false
  }

  function revealSection(label) {
    if (clickNavSection(label)) return
    const stopSection = () => {
      if (sectionObserver !== null) { sectionObserver.disconnect(); sectionObserver = null }
      if (sectionTimer !== 0) { window.clearTimeout(sectionTimer); sectionTimer = 0 }
    }
    if (typeof MutationObserver === 'function' && document.body) {
      sectionObserver = new MutationObserver(() => {
        if (clickNavSection(label)) stopSection()
      })
      sectionObserver.observe(document.body, { childList: true, subtree: true })
    }
    let tries = 0
    const poll = () => {
      sectionTimer = 0
      if (clickNavSection(label)) { stopSection(); return }
      if (++tries < 20) sectionTimer = window.setTimeout(poll, 60)
      else stopSection()
    }
    sectionTimer = window.setTimeout(poll, 40)
  }

  function findAccountSettingsItem(trigger, existing, alreadyOpen) {
    const controlled = trigger.getAttribute('aria-controls')
    for (const menu of document.querySelectorAll(ACCOUNT_MENUS)) {
      if (menu.closest('[hidden], [aria-hidden="true"], [inert]')) continue
      // Native and DS-Bot both portal into body. Do not select an item in
      // an unrelated menu that was already open when the user clicked.
      if (controlled) {
        if (menu.id !== controlled) continue
      } else if (trigger.matches('.bt-account')) {
        if (!menu.matches('.bt-account-menu')) continue
      } else if (existing.has(menu) &&
                 !(alreadyOpen && (menu.contains(document.activeElement) ||
                   menu.matches('.bt-account-menu, [data-anchor-side="top"]')))) {
        continue
      }
      for (const item of menu.querySelectorAll('[role="menuitem"], .bt-account-menu button')) {
        if (item.closest(ACCOUNT_MENUS) !== menu || item.matches(':disabled, [aria-disabled="true"]')) continue
        if (isSettingsMenuItem(item)) return item
      }
    }
    return null
  }

  function open(label) {
    cancelPending()
    if (document.querySelector(SETTINGS_MODAL_SEL) !== null) {
      revealSection(label)
      return
    }
    const launcher = document.querySelector('[data-slot="settings.launcher"]')
    const menuTrigger =
      (launcher ? launcher.querySelector('button[aria-haspopup="menu"]') : null) ||
      document.querySelector('button.bt-account[aria-haspopup="menu"], .bt-leftcol button.bt-account')
    if (menuTrigger !== null) {
      const existing = new Set(document.querySelectorAll(ACCOUNT_MENUS))
      const alreadyOpen = menuTrigger.getAttribute('aria-expanded') === 'true'
      const tryMenuClick = () => {
        if (document.querySelector(SETTINGS_MODAL_SEL) !== null) {
          cancelPending()
          revealSection(label)
          return true
        }
        const item = findAccountSettingsItem(menuTrigger, existing, alreadyOpen)
        if (item === null) return false
        cancelPending()
        item.click()
        revealSection(label)
        return true
      }
      if (!alreadyOpen) menuTrigger.click()
      if (!tryMenuClick() && typeof MutationObserver === 'function' && document.body) {
        pendingObserver = new MutationObserver(() => { tryMenuClick() })
        pendingObserver.observe(document.body, { childList: true, subtree: true })
        pendingTimer = window.setTimeout(cancelPending, 1200)
      }
      return
    }
    launcher?.querySelector('button[aria-haspopup="dialog"], button:not([aria-haspopup])')?.click()
    revealSection(label)
  }

  return { open, dispose: cancelPending }
}

function useExternalStoreCompat(React, subscribe, getSnapshot) {
  if (typeof React.useSyncExternalStore === 'function') {
    return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  }
  const [val, setVal] = React.useState(getSnapshot)
  React.useEffect(() => {
    setVal(getSnapshot())
    return subscribe(() => setVal(getSnapshot()))
  }, [subscribe, getSnapshot])
  return val
}

export function createSettingsComponents({ React, UIPrimitives, ctx, prefStore, sessionBridge, caretCtrl, pluginVersion }) {
  const h = React.createElement
  const store = prefStore || prefs

  function IlluminatingSectionIcon() {
    if (UIPrimitives && typeof UIPrimitives.IconSparkleRegular === 'function') {
      return h(UIPrimitives.IconSparkleRegular, { size: 16 })
    }
    return h(
      'svg',
      { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': true },
      h('use', { href: '#' + DSW_ICONS.sparkle }),
    )
  }

  function readThemePreference() {
    const svc = ctx && ctx.theme ? ctx.theme : null
    if (!svc || typeof svc.getTheme !== 'function') return 'system'
    try {
      const snap = svc.getTheme()
      const val = snap && (snap.preference ?? (snap.active && snap.active.id))
      return val === 'light' || val === 'dark' || val === 'system' ? val : 'system'
    } catch (error) {
      return 'system'
    }
  }

  function IlluminatingSettingsPage() {
    const snap = useExternalStoreCompat(React, store.subscribe, store.getSnapshot)
    const dockSource = sessionBridge
      ? useExternalStoreCompat(React, sessionBridge.subscribeSource, sessionBridge.getSource)
      : 'dom'
    const caretSnap = caretCtrl
      ? useExternalStoreCompat(React, caretCtrl.subscribeCompat, caretCtrl.getCompatSnapshot)
      : { status: 'unknown' }

    const [themePref, setThemePref] = React.useState(readThemePreference)
    const [langTick, setLangTick] = React.useState(0)
    const [confirmReset, setConfirmReset] = React.useState(false)

    React.useEffect(() => {
      if (caretCtrl && typeof caretCtrl.probeNow === 'function') caretCtrl.probeNow()
    }, [])

    React.useEffect(() => {
      const cleanups = []
      if (ctx && typeof ctx.on === 'function') {
        try {
          const off = ctx.on('theme/change', () => setThemePref(readThemePreference()))
          if (typeof off === 'function') cleanups.push(off)
        } catch (error) { /* ignore */ }
      }
      if (typeof MutationObserver === 'function' && typeof document !== 'undefined') {
        const obs = new MutationObserver(() => {
          setThemePref(readThemePreference())
          setLangTick((n) => n + 1)
        })
        if (document.documentElement) {
          obs.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['lang', 'data-is-yielded', 'data-is-disabled', 'data-dsh-skin', 'data-windows-titlebar', 'data-fullscreen', 'data-is-surface'],
          })
        }
        if (document.body) {
          obs.observe(document.body, {
            attributes: true,
            attributeFilter: ['data-ds-dark-theme', 'data-is-mode', 'data-dsh-claude-style', 'data-islands-ui'],
          })
        }
        cleanups.push(() => obs.disconnect())
      }
      return () => {
        for (const fn of cleanups) {
          try { fn() } catch (error) { /* ignore */ }
        }
      }
    }, [])

    // Keep langTick referenced so locale re-renders cleanly
    const doc = typeof document !== 'undefined' ? document : null
    const lang = langTick >= 0 && doc && doc.documentElement ? doc.documentElement.lang : 'zh'
    const mode = doc && doc.body ? detectMode(doc, { enabled: snap.enabled }) : (snap.enabled ? 'standalone' : 'disabled')
    const yieldReason = doc && doc.body ? detectYieldReason(doc) : null
    const surfaceInfo = detectSurface(typeof window !== 'undefined' ? window : null)
    const hex = glowToHex(snap.glow)

    const setHostTheme = (next) => {
      const svc = ctx && ctx.theme ? ctx.theme : null
      if (!svc || typeof svc.setTheme !== 'function') return
      try {
        svc.setTheme(next)
        setThemePref(next)
      } catch (error) { /* ignore */ }
    }

    const renderSwitch = (checked, label, onToggle, disabled) =>
      h(
        'button',
        {
          type: 'button',
          role: 'switch',
          className: 'is-settings__switch',
          'aria-checked': checked ? 'true' : 'false',
          'aria-label': label,
          disabled: Boolean(disabled),
          onClick: onToggle,
        },
        h('span', { className: 'is-settings__knob' }),
      )

    const themeChoices = ['light', 'dark', 'system']
    const active = mode === 'standalone' || mode === 'bot'
    const statsSource = !active ? 'paused' : mode === 'bot' || snap.statsMode === 'full' ? 'host' : dockSource
    const caretStatus = active ? (caretSnap.status || 'unknown') : 'paused'
    const caretStatusKey = 'caretStatus.' + caretStatus
    const surfaceKey = 'surface.' + (surfaceInfo.platform || 'desktop')

    return h(
      'div',
      { className: 'is-settings', 'data-is-settings-page': '' },
      // Header
      h(
        'div',
        { className: 'is-settings__head' },
        h('span', { className: 'is-settings__badge', 'aria-hidden': true }, h(IlluminatingSectionIcon)),
        h(
          'div',
          { className: 'is-settings__headText' },
          h('div', { className: 'is-settings__title' }, t('settingsNav', lang)),
          h('div', { className: 'is-settings__subtitle' }, t('settingsSubtitle', lang)),
        ),
      ),
      // Status meta bar
      h(
        'div',
        { className: 'is-settings__meta' },
        h(
          'span',
          { className: 'is-settings__metaItem' },
          t('metaVersion', lang),
          h('code', { className: 'is-settings__metaVal' }, 'v' + (pluginVersion || '0.0.0')),
        ),
        h(
          'span',
          { className: 'is-settings__metaItem' },
          t('metaMode', lang),
          h('code', { className: 'is-settings__metaVal' }, t('mode.' + mode, lang)),
        ),
        h(
          'span',
          { className: 'is-settings__metaItem' },
          t('metaSurface', lang),
          h('code', { className: 'is-settings__metaVal' }, t(surfaceKey, lang)),
        ),
        h(
          'span',
          { className: 'is-settings__metaItem' },
          t('metaStats', lang),
          h('code', { className: 'is-settings__metaVal' }, t('statsSource.' + statsSource, lang)),
        ),
      ),
      // Yield banner (only when enabled & yielded to another skin)
      snap.enabled && mode === 'yielded'
        ? h(
            'div',
            { className: 'is-settings__banner', role: 'status' },
            h('div', { className: 'is-settings__bannerTitle' }, t('yieldBannerTitle', lang)),
            h('div', { className: 'is-settings__bannerBody' }, t('yieldReason.' + (yieldReason || 'external-skin'), lang)),
          )
        : null,
      // Master switch card
      h(
        'div',
        { className: 'is-settings__card' },
        h(
          'div',
          { className: 'is-settings__row' },
          h(
            'div',
            { className: 'is-settings__rowText' },
            h('div', { className: 'is-settings__rowTitle' }, t('masterEnable', lang)),
            h('div', { className: 'is-settings__rowDesc' }, t('masterEnableDesc', lang)),
          ),
          renderSwitch(snap.enabled, t('masterEnable', lang), () => store.saveEnabled(!snap.enabled), false),
        ),
      ),
      // Group 1: Appearance & Glow
      h(
        'div',
        { className: 'is-settings__group' },
        h('div', { className: 'is-settings__groupHead' }, t('groupAppearance', lang)),
        h(
          'div',
          { className: 'is-settings__card' },
          // Theme row
          h(
            'div',
            { className: 'is-settings__row' },
            h(
              'div',
              { className: 'is-settings__rowText' },
              h('div', { className: 'is-settings__rowTitle' }, t('theme', lang)),
              h('div', { className: 'is-settings__rowDesc' }, t('themeDesc', lang)),
            ),
            h(
              'div',
              { className: 'is-settings__seg', role: 'group', 'aria-label': t('theme', lang) },
              themeChoices.map((choice) =>
                h(
                  'button',
                  {
                    key: choice,
                    type: 'button',
                    className: 'is-settings__segBtn',
                    'aria-pressed': themePref === choice ? 'true' : 'false',
                    onClick: () => setHostTheme(choice),
                  },
                  t('theme.' + choice, lang),
                ),
              ),
            ),
          ),
          // Glow colour row
          h(
            'div',
            { className: 'is-settings__row' },
            h(
              'div',
              { className: 'is-settings__rowText' },
              h('div', { className: 'is-settings__rowTitle' }, t('topGlow', lang)),
              h('div', { className: 'is-settings__rowDesc' }, t('topGlowDesc', lang)),
            ),
            h(
              'div',
              { className: 'is-settings__swatches' },
              GLOW_PRESETS.map((preset) =>
                h('button', {
                  key: preset.id,
                  type: 'button',
                  className: 'is-settings__swatch',
                  style: { background: 'rgb(' + preset.rgb + ')' },
                  title: t(preset.labelKey, lang),
                  'aria-label': t(preset.labelKey, lang),
                  'aria-pressed': snap.glow === preset.rgb ? 'true' : 'false',
                  onClick: () => store.saveGlow(preset.rgb),
                }),
              ),
              h(
                'label',
                { className: 'is-settings__customWrap', title: t('customAria', lang) },
                h('input', {
                  type: 'color',
                  className: 'is-settings__colorInput',
                  value: hex,
                  'aria-label': t('customAria', lang),
                  onChange: (event) => {
                    const rgb = hexToGlow(event.target.value)
                    if (rgb !== null) store.saveGlow(rgb)
                  },
                }),
                h('span', { className: 'is-settings__hex' }, hex),
              ),
            ),
          ),
          // Tinted cards row
          h(
            'div',
            { className: 'is-settings__row' },
            h(
              'div',
              { className: 'is-settings__rowText' },
              h('div', { className: 'is-settings__rowTitle' }, t('cardGlass', lang)),
              h('div', { className: 'is-settings__rowDesc' }, t('cardGlassDesc', lang)),
            ),
            renderSwitch(snap.cardGlass, t('cardGlassAria', lang), () => store.saveCardGlass(!snap.cardGlass), false),
          ),
        ),
      ),
      // Group 2: Layout & Typography
      h(
        'div',
        { className: 'is-settings__group' },
        h('div', { className: 'is-settings__groupHead' }, t('groupLayout', lang)),
        h(
          'div',
          { className: 'is-settings__card' },
          h(
            'div',
            { className: 'is-settings__row', 'data-muted': !surfaceInfo.hasWindowsTitlebar ? 'true' : undefined },
            h(
              'div',
              { className: 'is-settings__rowText' },
              h('div', { className: 'is-settings__rowTitle' }, t('headerBand', lang)),
              h('div', { className: 'is-settings__rowDesc' }, t('headerBandDesc', lang)),
              !surfaceInfo.hasWindowsTitlebar
                ? h('div', { className: 'is-settings__rowNote' }, t('headerBandWinOnly', lang))
                : null,
            ),
            renderSwitch(
              snap.headerBand,
              t('headerBandAria', lang),
              () => store.saveHeaderBand(!snap.headerBand),
              !surfaceInfo.hasWindowsTitlebar,
            ),
          ),
          h(
            'div',
            { className: 'is-settings__row' },
            h(
              'div',
              { className: 'is-settings__rowText' },
              h('div', { className: 'is-settings__rowTitle' }, t('weightMap', lang)),
              h('div', { className: 'is-settings__rowDesc' }, t('weightMapDesc', lang)),
            ),
            renderSwitch(snap.weightMap, t('weightMap', lang), () => store.saveWeightMap(!snap.weightMap), false),
          ),
        ),
      ),
      // Group 3: Composer & Stats
      h(
        'div',
        { className: 'is-settings__group' },
        h('div', { className: 'is-settings__groupHead' }, t('groupComposer', lang)),
        h(
          'div',
          { className: 'is-settings__card' },
          h(
            'div',
            { className: 'is-settings__row' },
            h(
              'div',
              { className: 'is-settings__rowText' },
              h(
                'div',
                { className: 'is-settings__rowTitle' },
                t('smoothCaret', lang),
                snap.smoothCaret
                  ? h('span', { className: 'is-settings__chip', 'data-state': caretStatus }, t(caretStatusKey, lang))
                  : null,
              ),
              h('div', { className: 'is-settings__rowDesc' }, t('smoothCaretDesc', lang)),
            ),
            renderSwitch(snap.smoothCaret, t('smoothCaret', lang), () => store.saveSmoothCaret(!snap.smoothCaret), false),
          ),
          h(
            'div',
            { className: 'is-settings__row' },
            h(
              'div',
              { className: 'is-settings__rowText' },
              h('div', { className: 'is-settings__rowTitle' }, t('statsMode', lang)),
              h('div', { className: 'is-settings__rowDesc' }, t('statsModeDesc', lang)),
            ),
            h(
              'div',
              { className: 'is-settings__seg', role: 'group', 'aria-label': t('statsMode', lang) },
              STATS_MODES.map((m) =>
                h(
                  'button',
                  {
                    key: m,
                    type: 'button',
                    className: 'is-settings__segBtn',
                    'aria-pressed': snap.statsMode === m ? 'true' : 'false',
                    onClick: () => store.saveStatsMode(m),
                  },
                  t('statsMode.' + m, lang),
                ),
              ),
            ),
          ),
        ),
      ),
      // Footer: reset defaults with inline confirmation
      h(
        'div',
        { className: 'is-settings__foot' },
        confirmReset
          ? [
              h('span', { key: 'lbl', className: 'is-settings__confirmLabel' }, t('resetConfirm', lang)),
              h(
                'button',
                {
                  key: 'cancel',
                  type: 'button',
                  className: 'is-settings__btn',
                  onClick: () => setConfirmReset(false),
                },
                t('resetConfirmCancel', lang),
              ),
              h(
                'button',
                {
                  key: 'yes',
                  type: 'button',
                  className: 'is-settings__btn is-settings__btn--danger',
                  onClick: () => {
                    store.resetDefaults()
                    setConfirmReset(false)
                  },
                },
                t('resetConfirmYes', lang),
              ),
            ]
          : h(
              'button',
              {
                type: 'button',
                className: 'is-settings__btn',
                onClick: () => setConfirmReset(true),
              },
              t('resetDefaults', lang),
            ),
      ),
    )
  }

  return { IlluminatingSettingsPage, IlluminatingSectionIcon }
}

export function registerSettingsSection({ React, UIPrimitives, ctx, prefStore, sessionBridge, caretCtrl, pluginVersion }) {
  const nav = createSettingsNavigator()
  const statusListeners = new Set()
  let registered = false

  function setRegistered(next) {
    if (registered === next) return
    registered = next
    for (const fn of [...statusListeners]) {
      try { fn(registered) } catch (error) { /* ignore */ }
    }
  }

  const link = {
    isAvailable: () => registered,
    open: () => nav.open(t('settingsNav')),
    subscribe: (fn) => {
      if (typeof fn !== 'function') return () => {}
      statusListeners.add(fn)
      return () => { statusListeners.delete(fn) }
    },
    dispose: () => {
      nav.dispose()
      statusListeners.clear()
    },
  }

  if (!React || !ctx || typeof ctx.inject !== 'function') {
    return link
  }

  const { IlluminatingSettingsPage, IlluminatingSectionIcon } = createSettingsComponents({
    React,
    UIPrimitives,
    ctx,
    prefStore,
    sessionBridge,
    caretCtrl,
    pluginVersion,
  })

  ctx.inject(['slots'], (scope) => {
    const slots = scope && scope.slots
    if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return
    const offSection = slots.inject('settings.section', () => {
      const unreg = slots.register(
        { name: 'settings.section', id: SETTINGS_SECTION_ID, order: 32, label: () => t('settingsNav') },
        IlluminatingSettingsPage,
      )
      setRegistered(true)
      return () => {
        setRegistered(false)
        if (typeof unreg === 'function') unreg()
      }
    })
    const offIcon = slots.inject('settings.section.icon', () =>
      slots.register({ name: 'settings.section.icon', id: SETTINGS_SECTION_ID }, IlluminatingSectionIcon),
    )
    return () => {
      setRegistered(false)
      nav.dispose()
      if (typeof offSection === 'function') offSection()
      if (typeof offIcon === 'function') offIcon()
    }
  })

  return link
}
