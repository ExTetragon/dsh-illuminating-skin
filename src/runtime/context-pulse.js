// Unified Context Window & Account Balance/Quota Popover.
// Zero closed-state streaming overhead: `sessionStats`, `contextBreakdown`,
// standalone `usageStore` subscriptions, and the 30s countdown timer only mount
// inside `ContextPulsePopover` when open (with a tiny probe for empty-context
// new sessions that unmounts on the first message).
import { DISABLED_ATTR, PLUGIN_ATTR, PLUGIN_ID } from './constants.js'
import { t } from './i18n.js'
import { DSW_ICONS } from './icons.js'
import { prefs } from './prefs.js'
import { ubBuildUsageViewModel, ubContextOccupancy, ubFormatAge, ubFormatTokens } from './usage-bridge.js'

const CP_DOCK_SLOT = 'conversation.composer.dock'
const CP_SLOT_ID = 'illuminating-context-pulse'
const CP_SLOT_ORDER = 999
const CP_RING_R = 5.5
const CP_RING_C = 2 * Math.PI * CP_RING_R

function cpResolveLang() {
  return typeof document !== 'undefined' && document.documentElement ? document.documentElement.lang : 'zh'
}

function cpIsSkinActive() {
  if (typeof document === 'undefined' || !document.documentElement || !document.body) return false
  const mode = document.body.getAttribute('data-is-mode')
  return (
    (mode === 'standalone' || mode === 'bot') &&
    !document.documentElement.hasAttribute('data-is-yielded') &&
    !document.documentElement.hasAttribute(DISABLED_ATTR) &&
    !document.documentElement.hasAttribute('data-dsh-skin')
  )
}

function cpSafeService(target, key) {
  if (!target) return null
  if (typeof target.get === 'function') {
    try {
      const svc = target.get(key)
      if (svc) return svc
    } catch (error) { /* ignore */ }
  }
  try {
    return target[key] || null
  } catch (error) {
    return null
  }
}

function cpSpriteEl(React, iconKey, size, className) {
  const sym = DSW_ICONS[iconKey]
  return React.createElement(
    'svg',
    { className, width: size, height: size, viewBox: '0 0 16 16', 'aria-hidden': true },
    React.createElement('use', { href: '#' + sym }),
  )
}

function cpUseSyncStore(React, subscribe, getSnapshot) {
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

function cpWindowLabel(winId, lang) {
  const id = String(winId || '').toLowerCase()
  if (id === '5h') return t('cpWindow5h', lang)
  if (id === '1d') return t('cpWindow1d', lang)
  if (id === '7d') return t('cpWindow7d', lang)
  if (id === '30d') return t('cpWindow30d', lang)
  return winId
}

function cpWindowIconKey(winId) {
  const id = String(winId || '').toLowerCase()
  return id === '7d' || id === '30d' ? 'plan' : 'clock'
}

function cpModeLabel(mode, lang) {
  if (mode === 'account') return t('cpModeAccount', lang)
  if (mode === 'api') return t('cpModeApi', lang)
  if (mode === 'coding-plan') return t('cpModePlan', lang)
  if (mode === 'oauth') return t('cpModeOAuth', lang)
  return ''
}

function cpHealthLabel(health, lang) {
  if (health === 'good') return t('cpHealthGood', lang)
  if (health === 'warn') return t('cpHealthWarn', lang)
  if (health === 'critical') return t('cpHealthCritical', lang)
  if (health === 'stale') return t('cpHealthStale', lang)
  return ''
}

function cpUsageErrorLabel(vm, lang) {
  if (!vm) return ''
  if (vm.kind === 'loading') return t('cpUsageLoading', lang)
  if (vm.kind === 'needs-endpoint') return t('cpUsageNeedsEndpoint', lang)
  if (vm.kind === 'unsupported') return t('cpUsageUnsupported', lang)
  if (vm.kind === 'capability-unavailable') return t('cpUsageUnavailable', lang)
  const errKind = vm.error && vm.error.kind
  if (vm.sourceId === 'antigravity') {
    if (errKind === 'config') return t('cpErrAgyMissing', lang)
    if (errKind === 'auth') return t('cpErrAgyAuth', lang)
  } else if (vm.mode === 'account') {
    if (errKind === 'config') return t('cpErrAccountSignIn', lang)
    if (errKind === 'auth') return t('cpErrAccountAuth', lang)
  } else if (vm.mode === 'oauth') {
    if (errKind === 'config') return t('cpErrOAuthSignIn', lang)
    if (errKind === 'auth') return t('cpErrOAuthAuth', lang)
  } else if (vm.sourceId === 'ccswitch' && errKind === 'config') {
    return t('cpErrCcSwitchConfig', lang)
  }
  if (errKind === 'config') return t('cpErrConfig', lang)
  if (errKind === 'auth') return t('cpErrAuth', lang)
  if (errKind === 'network' || errKind === 'http') return t('cpErrNetwork', lang)
  return t('cpErrGeneric', lang)
}

function cpResolveModelHeader(seatCtx, sessionId, selection) {
  if (!selection || !selection.model) return ''
  let modelName = selection.model
  try {
    const dirs = cpSafeService(seatCtx, 'modelDirectories')
    if (dirs && typeof dirs.directoryFor === 'function' && sessionId) {
      const dir = dirs.directoryFor(sessionId)
      const snap = dir && dir.store && typeof dir.store.getSnapshot === 'function' ? dir.store.getSnapshot() : null
      if (snap && Array.isArray(snap.groups)) {
        for (let i = 0; i < snap.groups.length; i++) {
          const g = snap.groups[i]
          if (!g || (selection.provider && g.id !== selection.provider) || !Array.isArray(g.models)) continue
          const found = g.models.find((m) => m && m.id === selection.model)
          if (found && found.name) {
            modelName = found.name
            break
          }
        }
      }
    }
  } catch (error) { /* fallback to model id */ }
  const eff = selection.reasoningEffort
  if (typeof eff === 'string' && eff && eff !== 'default') {
    return modelName + ' · ' + eff[0].toUpperCase() + eff.slice(1)
  }
  return modelName
}

export function createContextPulseController({ React, ReactDOM, ctx, bus, prefStore, usageStore }) {
  const store = prefStore || prefs
  let activeScope = null

  function serviceCtx() {
    return activeScope || ctx
  }

  function buildComponents() {
    const h = React.createElement

    // Mounted ONLY on empty-context new sessions while closed; unmounts immediately
    // once the first turn produces contextPressure so active chatting has 0 usage subscriptions.
    function EmptyContextProbe({ usage, selection, sessionId, onAvailableChange }) {
      const subStore = React.useCallback((fn) => usage.subscribe(fn), [usage])
      const getStore = React.useCallback(() => usage.getSnapshot(), [usage])
      const storeSnap = cpUseSyncStore(React, subStore, getStore)

      const vm = React.useMemo(
        () => ubBuildUsageViewModel({ provider: selection.provider, model: selection.model, sessionId, storeState: storeSnap, config: storeSnap.config }),
        [selection.provider, selection.model, sessionId, storeSnap],
      )

      React.useEffect(() => {
        if (typeof usage.ensureLoaded === 'function') usage.ensureLoaded()
      }, [usage])

      React.useEffect(() => {
        if (sessionId && typeof usage.ensureSessionContext === 'function') {
          usage.ensureSessionContext(sessionId)
        }
        if (vm.needsOAuth && typeof usage.ensureOAuth === 'function') {
          usage.ensureOAuth()
        }
      }, [usage, sessionId, vm.needsOAuth])

      React.useEffect(() => {
        onAvailableChange(Boolean(vm.visible))
      }, [vm.visible, onAvailableChange])

      React.useEffect(() => () => onAvailableChange(false), [onAvailableChange])
      return null
    }

    function UsagePopoverSection({ usage, selection, sessionId, lang, nowMs, setNowMs }) {
      const [swapPool, setSwapPool] = React.useState(false)
      const [refreshing, setRefreshing] = React.useState(false)
      const subStore = React.useCallback((fn) => usage.subscribe(fn), [usage])
      const getStore = React.useCallback(() => usage.getSnapshot(), [usage])
      const storeSnap = cpUseSyncStore(React, subStore, getStore)
      const selKey = (selection.provider || '') + '\u0000' + (selection.model || '')

      React.useEffect(() => { setSwapPool(false) }, [selKey])

      React.useEffect(() => {
        if (typeof usage.ensureLoaded === 'function') usage.ensureLoaded()
      }, [usage])

      const usageVm = React.useMemo(
        () => ubBuildUsageViewModel({
          provider: selection.provider,
          model: selection.model,
          sessionId,
          storeState: storeSnap,
          config: storeSnap.config,
          now: nowMs,
          swapSecondaryPool: swapPool,
        }),
        [selection.provider, selection.model, sessionId, storeSnap, nowMs, swapPool],
      )

      React.useEffect(() => {
        if (sessionId && typeof usage.ensureSessionContext === 'function') {
          usage.ensureSessionContext(sessionId)
        }
        if (usageVm.needsOAuth && typeof usage.ensureOAuth === 'function') {
          usage.ensureOAuth()
        }
      }, [usage, sessionId, usageVm.needsOAuth])

      if (!usageVm.visible) return null

      const handleRefresh = () => {
        if (typeof usage.refresh !== 'function' || refreshing) return
        setRefreshing(true)
        Promise.resolve(usage.refresh(true))
          .catch(() => {})
          .finally(() => {
            setNowMs(Date.now())
            setRefreshing(false)
          })
      }

      const healthText = usageVm.kind === 'ready' ? cpHealthLabel(usageVm.health, lang) : ''
      const modeText = cpModeLabel(usageVm.mode, lang)
      const titleDisplay = usageVm.activePoolLabel
        ? usageVm.sourceLabel + ' · ' + usageVm.activePoolLabel
        : usageVm.sourceLabel
      const isStateMsg = usageVm.kind !== 'ready'
      const staleAge = usageVm.stale && usageVm.fetchedAt ? ubFormatAge(usageVm.fetchedAt, nowMs) : ''
      const checkedAge = usageVm.fetchedAt ? ubFormatAge(usageVm.fetchedAt, nowMs) : ''

      return h(
        'div',
        { className: 'is-cp-usage' },
        h(
          'div',
          { className: 'is-cp-uhead' },
          h(
            'span',
            { className: 'is-cp-uhead__name', title: titleDisplay },
            h('span', { className: 'is-cp-dot', 'data-health': usageVm.health || 'neutral', 'aria-hidden': true }),
            h('span', { className: 'is-cp-uhead__label' }, titleDisplay),
          ),
          healthText
            ? h(
                'span',
                {
                  className: 'is-cp-pill',
                  'data-health': usageVm.health,
                  title: usageVm.stale && usageVm.error && usageVm.error.detail ? usageVm.error.detail : undefined,
                },
                usageVm.stale ? cpSpriteEl(React, 'warning', 11, 'is-cp-pill__ico') : h('span', { className: 'is-cp-pill__dot', 'aria-hidden': true }),
                h('span', null, staleAge ? healthText + ' · ' + staleAge : healthText),
              )
            : modeText
              ? h('span', { className: 'is-cp-pill', 'data-health': 'neutral' }, modeText)
              : null,
        ),
        isStateMsg
          ? h(
              'div',
              {
                className: 'is-cp-ustate',
                'data-kind': usageVm.kind === 'loading' ? 'loading' : 'error',
                title: usageVm.error && usageVm.error.detail ? usageVm.error.detail : undefined,
              },
              cpUsageErrorLabel(usageVm, lang),
            )
          : null,
        usageVm.kind === 'ready' && usageVm.windows.length > 0
          ? h(
              'div',
              { className: 'is-cp-windows' },
              usageVm.windows.map((win) =>
                h(
                  'div',
                  { key: win.id, className: 'is-cp-win' },
                  h(
                    'div',
                    { className: 'is-cp-win__head' },
                    h(
                      'span',
                      { className: 'is-cp-win__name' },
                      cpSpriteEl(React, cpWindowIconKey(win.id), 12, 'is-cp-win__ico'),
                      h('span', null, cpWindowLabel(win.id, lang)),
                    ),
                    h(
                      'span',
                      { className: 'is-cp-win__right' },
                      win.countdown ? h('span', { className: 'is-cp-win__cd' }, win.countdown) : null,
                      h('span', { className: 'is-cp-win__pct', 'data-sev': win.severity }, win.percentText),
                      h('span', { className: 'is-cp-win__mode' }, win.showRemaining ? t('cpRemainingTag', lang) : t('cpUsedTag', lang)),
                    ),
                  ),
                  h(
                    'div',
                    { className: 'is-cp-qbar', 'aria-hidden': true },
                    h('div', {
                      className: 'is-cp-qbar__fill',
                      'data-sev': win.severity,
                      style: { width: win.displayPercent.toFixed(1) + '%' },
                    }),
                  ),
                ),
              ),
            )
          : null,
        usageVm.kind === 'ready' && usageVm.balances.length > 0
          ? h(
              'div',
              { className: 'is-cp-balances' },
              usageVm.balances.map((bal, idx) =>
                h(
                  'div',
                  { key: bal.label || bal.currency || String(idx), className: 'is-cp-bal' },
                  h(
                    'div',
                    { className: 'is-cp-bal__top' },
                    h('span', { className: 'is-cp-bal__amt' }, bal.amountText),
                    bal.label ? h('span', { className: 'is-cp-bal__tag' }, bal.label) : null,
                  ),
                  bal.toppedUpText || bal.grantedText
                    ? h(
                        'div',
                        { className: 'is-cp-bal__sub' },
                        [
                          bal.toppedUpText ? t('cpToppedUp', lang) + ' ' + bal.toppedUpText : '',
                          bal.grantedText ? t('cpGranted', lang) + ' ' + bal.grantedText : '',
                        ].filter(Boolean).join(' · '),
                      )
                    : null,
                  bal.usedRatio !== null
                    ? h(
                        'div',
                        { className: 'is-cp-bal__meter' },
                        h(
                          'div',
                          { className: 'is-cp-qbar', 'aria-hidden': true },
                          h('div', {
                            className: 'is-cp-qbar__fill',
                            'data-sev': bal.usedSeverity,
                            style: { width: bal.usedRatio.toFixed(1) + '%' },
                          }),
                        ),
                        h('div', { className: 'is-cp-bal__sub' }, t('cpUsedOfTotal', lang).replace('{used}', bal.usedText).replace('{total}', bal.totalText)),
                      )
                    : null,
                  bal.extra ? h('div', { className: 'is-cp-bal__sub' }, bal.extra) : null,
                ),
              ),
            )
          : null,
        usageVm.kind === 'ready' && usageVm.note
          ? h('div', { className: 'is-cp-note' }, usageVm.note)
          : null,
        usageVm.kind === 'ready' && usageVm.isDualPool && usageVm.secondaryPool
          ? h(
              'button',
              { type: 'button', className: 'is-cp-secondary', onClick: () => setSwapPool((v) => !v) },
              h(
                'span',
                { className: 'is-cp-secondary__lead' },
                h('span', { className: 'is-cp-dot', 'data-health': 'neutral', 'aria-hidden': true }),
                h('span', { className: 'is-cp-secondary__name' }, usageVm.secondaryPool.label),
              ),
              h(
                'span',
                { className: 'is-cp-secondary__vals' },
                usageVm.secondaryPool.windows.map((sw) =>
                  h(
                    'span',
                    { key: sw.id, className: 'is-cp-secondary__item' },
                    h('span', { className: 'is-cp-secondary__wid' }, sw.id === '7d' ? t('cpShortWeek', lang) : sw.id),
                    h('span', { className: 'is-cp-secondary__pct', 'data-sev': sw.severity }, sw.percentText),
                    h(
                      'span',
                      { className: 'is-cp-mini-bar', 'aria-hidden': true },
                      h('span', { className: 'is-cp-mini-bar__fill', 'data-sev': sw.severity, style: { width: sw.displayPercent.toFixed(0) + '%' } }),
                    ),
                  ),
                ),
              ),
            )
          : null,
        h(
          'div',
          { className: 'is-cp-foot' },
          h(
            'span',
            { className: 'is-cp-foot__age' },
            checkedAge
              ? t('cpUpdatedAgo', lang).replace('{age}', checkedAge)
              : (storeSnap && storeSnap.status === 'loading' ? t('cpUsageLoading', lang) : ''),
          ),
          typeof usage.refresh === 'function'
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'is-cp-refresh',
                  'data-spinning': refreshing ? '1' : undefined,
                  disabled: refreshing,
                  onClick: handleRefresh,
                },
                cpSpriteEl(React, 'refresh', 12, 'is-cp-refresh__ico'),
                h('span', null, t('cpRefresh', lang)),
              )
            : null,
        ),
      )
    }

    // Mounted ONLY while open === true: holds breakdown/sessionStats projections & 30s ticker.
    function ContextPulsePopover({
      seatCtx,
      sessionId,
      useProjection,
      context,
      selection,
      usage,
      lang,
      anchorCssId,
      triggerRef,
      onClose,
    }) {
      const panelRef = React.useRef(null)
      const [nowMs, setNowMs] = React.useState(() => Date.now())
      const [fallbackPos, setFallbackPos] = React.useState(null)

      const breakdown = useProjection ? useProjection('contextBreakdown') : undefined
      const sessionStats = useProjection ? useProjection('sessionStats') : undefined

      React.useEffect(() => {
        const id = setInterval(() => setNowMs(Date.now()), 30000)
        return () => clearInterval(id)
      }, [])

      React.useEffect(() => {
        const onOutside = (ev) => {
          if (triggerRef.current && triggerRef.current.contains(ev.target)) return
          if (panelRef.current && panelRef.current.contains(ev.target)) return
          onClose(false)
        }
        const onKeyDown = (ev) => {
          if (ev.key !== 'Escape' || ev.isComposing) return
          ev.preventDefault()
          ev.stopPropagation()
          onClose(true)
        }
        document.addEventListener('pointerdown', onOutside, true)
        document.addEventListener('keydown', onKeyDown, true)

        const supportsAnchor = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('anchor-name', '--a')
        if (!supportsAnchor && triggerRef.current) {
          const r = triggerRef.current.getBoundingClientRect()
          setFallbackPos({
            right: Math.max(12, Math.round(window.innerWidth - r.right)) + 'px',
            bottom: Math.max(12, Math.round(window.innerHeight - r.top + 8)) + 'px',
          })
        }
        return () => {
          document.removeEventListener('pointerdown', onOutside, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [triggerRef, onClose])

      const percent = context ? context.percent : 0
      const reading = percent + '%'
      const ctxTone = percent >= 95 ? 'critical' : percent >= 80 ? 'warn' : 'normal'
      const hasBreakdown = Boolean(
        context &&
        breakdown &&
        typeof breakdown.systemTokens === 'number' &&
        typeof breakdown.toolsTokens === 'number' &&
        typeof breakdown.messageTokens === 'number',
      )
      const breakdownTotal = hasBreakdown
        ? breakdown.systemTokens + breakdown.toolsTokens + breakdown.messageTokens
        : 0
      const ctxSegments = context
        ? (hasBreakdown && breakdownTotal > 0
            ? [
                { key: 'system', cls: 'is-cp-seg--sys', width: (percent * breakdown.systemTokens) / breakdownTotal },
                { key: 'tools', cls: 'is-cp-seg--tools', width: (percent * breakdown.toolsTokens) / breakdownTotal },
                { key: 'messages', cls: 'is-cp-seg--msg', width: (percent * breakdown.messageTokens) / breakdownTotal },
              ].filter((s) => s.width > 0)
            : [{ key: 'total', cls: 'is-cp-seg--total', width: percent }])
        : []

      const modelHeader = cpResolveModelHeader(seatCtx, sessionId, selection)
      const turnsCount = sessionStats && typeof sessionStats.turns === 'number' && sessionStats.turns > 0
        ? sessionStats.turns
        : 0

      if (typeof document === 'undefined' || !document.body) return null
      return ReactDOM.createPortal(
        h(
          'div',
          {
            ref: panelRef,
            className: 'is-cp-panel',
            role: 'dialog',
            'aria-label': t('cpTitle', lang),
            [PLUGIN_ATTR]: PLUGIN_ID,
            'data-is-context-panel': '1',
            'data-fallback-pos': fallbackPos ? '1' : undefined,
            style: { '--is-cp-anchor': anchorCssId, ...(fallbackPos || {}) },
          },
          !context
            ? h(
                'div',
                { className: 'is-cp-section is-cp-section--empty' },
                h(
                  'div',
                  { className: 'is-cp-head' },
                  h(
                    'span',
                    { className: 'is-cp-head__title' },
                    cpSpriteEl(React, 'clock', 13, 'is-cp-head__ico'),
                    h('span', null, t('cpTitle', lang)),
                    h('span', { className: 'is-cp-empty-tag' }, t('cpNoContext', lang)),
                  ),
                  modelHeader ? h('span', { className: 'is-cp-head__model', title: modelHeader }, modelHeader) : null,
                ),
              )
            : h(
                'div',
                { className: 'is-cp-section' },
                h(
                  'div',
                  { className: 'is-cp-head' },
                  h(
                    'span',
                    { className: 'is-cp-head__title' },
                    cpSpriteEl(React, 'clock', 13, 'is-cp-head__ico'),
                    h('span', null, t('cpTitle', lang)),
                  ),
                  modelHeader ? h('span', { className: 'is-cp-head__model', title: modelHeader }, modelHeader) : null,
                ),
                h(
                  'div',
                  { className: 'is-cp-hero' },
                  h(
                    'div',
                    { className: 'is-cp-hero__pct', 'data-tone': ctxTone },
                    h('span', { className: 'is-cp-hero__num' }, reading),
                    h('span', { className: 'is-cp-hero__unit' }, t('cpUsedSuffix', lang)),
                  ),
                  h(
                    'div',
                    { className: 'is-cp-hero__meta' },
                    turnsCount > 0
                      ? h('span', { className: 'is-cp-turn-chip' }, t('cpTurns', lang).replace('{count}', String(turnsCount)))
                      : null,
                    h(
                      'span',
                      { className: 'is-cp-hero__figs' },
                      '~' + ubFormatTokens(context.usedTokens) + ' / ' + ubFormatTokens(context.contextWindow),
                    ),
                  ),
                ),
                h(
                  'div',
                  { className: 'is-cp-bar', 'aria-hidden': true },
                  ctxSegments.map((seg) =>
                    h('div', { key: seg.key, className: 'is-cp-seg ' + seg.cls, style: { width: seg.width.toFixed(2) + '%' } }),
                  ),
                ),
                hasBreakdown
                  ? h(
                      'dl',
                      { className: 'is-cp-breakdown' },
                      [
                        { key: 'sys', label: t('cpBreakdownSystem', lang), cls: 'is-cp-seg--sys', val: breakdown.systemTokens },
                        { key: 'tools', label: t('cpBreakdownTools', lang), cls: 'is-cp-seg--tools', val: breakdown.toolsTokens },
                        { key: 'msg', label: t('cpBreakdownMessages', lang), cls: 'is-cp-seg--msg', val: breakdown.messageTokens },
                      ].map((row) =>
                        h(
                          'div',
                          { key: row.key, className: 'is-cp-bd-row' },
                          h(
                            'dt',
                            { className: 'is-cp-bd-row__dt' },
                            h('span', { className: 'is-cp-swatch ' + row.cls, 'aria-hidden': true }),
                            row.label,
                          ),
                          h('dd', { className: 'is-cp-bd-row__dd' }, '~' + ubFormatTokens(row.val)),
                        ),
                      ),
                    )
                  : null,
              ),
          usage && selection
            ? h(UsagePopoverSection, { usage, selection, sessionId, lang, nowMs, setNowMs })
            : null,
        ),
        document.body,
      )
    }

    function ContextPulseSeat(props) {
      const seatCtx = (props && props.__scope) || serviceCtx()
      const sessionId = props && props.sessionId ? String(props.sessionId) : null
      const useProjection = props && typeof props.useProjection === 'function' ? props.useProjection : null
      const prefSnap = cpUseSyncStore(React, store.subscribe, store.getSnapshot)
      const subUsageEnabled = React.useCallback(
        (fn) => (usageStore && typeof usageStore.subscribeEnabled === 'function' ? usageStore.subscribeEnabled(fn) : () => {}),
        [usageStore],
      )
      const getUsageEnabled = React.useCallback(
        () => (usageStore && typeof usageStore.getEnabled === 'function' ? usageStore.getEnabled() : true),
        [usageStore],
      )
      const usageEnabled = cpUseSyncStore(React, subUsageEnabled, getUsageEnabled)

      const readShellSig = () => (cpIsSkinActive() ? '1|' : '0|') + cpResolveLang()
      const [shellSig, setShellSig] = React.useState(readShellSig)
      const [open, setOpen] = React.useState(false)
      const [emptyUsageReady, setEmptyUsageReady] = React.useState(false)

      const anchorRef = React.useRef(null)
      const triggerRef = React.useRef(null)
      const dockRef = React.useRef(null)
      const shellSigRef = React.useRef(shellSig)
      shellSigRef.current = shellSig
      const anchorCssId = React.useMemo(() => '--is-cp-' + Math.random().toString(36).slice(2, 9), [])

      React.useEffect(() => {
        if (!bus || typeof bus.subscribe !== 'function') return undefined
        return bus.subscribe(['mode', 'yield', 'lang'], () => {
          const next = readShellSig()
          if (next !== shellSigRef.current) setShellSig(next)
        })
      }, [])

      const skinActive = shellSig.startsWith('1|')
      const lang = shellSig.slice(2)
      // Sync Host `enabled` state once when skin activates so a persisted `enabled: false`
      // restores the native DSH ContextMeter immediately without polling while closed.
      React.useEffect(() => {
        if (prefSnap.enabled && skinActive && usageStore && typeof usageStore.ensureLoaded === 'function') {
          usageStore.ensureLoaded()
        }
      }, [prefSnap.enabled, skinActive, usageStore])

      const active = Boolean(prefSnap.enabled && usageEnabled && skinActive)
      const usage = active && usageStore ? usageStore : null

      // Closed trigger subscribes ONLY to contextPressure + modelSelection (0 streaming token rerenders)
      const pressure = useProjection ? useProjection('contextPressure') : undefined
      const modelSel = useProjection ? useProjection('modelSelection') : undefined
      const context = ubContextOccupancy(pressure)
      const selection = (modelSel && (modelSel.next || modelSel.lastUsed)) || null

      const needEmptyProbe = Boolean(active && context === null && !open && usage && selection)
      const showTrigger = Boolean(active && (context !== null || emptyUsageReady || (open && usage && selection)))

      React.useEffect(() => {
        const anchor = anchorRef.current
        const dock = anchor && typeof anchor.closest === 'function' ? anchor.closest('[data-composer-dock]') : null
        if (dockRef.current && dockRef.current !== dock) {
          dockRef.current.removeAttribute('data-is-context-enhanced')
          dockRef.current = null
        }
        if (dock && showTrigger) {
          dockRef.current = dock
          if (dock.getAttribute('data-is-context-enhanced') !== '1') {
            dock.setAttribute('data-is-context-enhanced', '1')
            if (bus && typeof bus.schedule === 'function') bus.schedule(['composer-dock'])
          }
        } else if (dock) {
          if (dock.hasAttribute('data-is-context-enhanced')) {
            dock.removeAttribute('data-is-context-enhanced')
            if (bus && typeof bus.schedule === 'function') bus.schedule(['composer-dock'])
          }
          dockRef.current = null
        }
        if (!showTrigger && open) setOpen(false)
      }, [showTrigger, open])

      React.useEffect(() => () => {
        if (dockRef.current) {
          dockRef.current.removeAttribute('data-is-context-enhanced')
          dockRef.current = null
          if (bus && typeof bus.schedule === 'function') bus.schedule(['composer-dock'])
        }
      }, [])

      const handleClose = React.useCallback((restoreFocus) => {
        setOpen(false)
        if (restoreFocus && triggerRef.current) triggerRef.current.focus()
      }, [])

      const probeEl = needEmptyProbe
        ? h(EmptyContextProbe, { usage, selection, sessionId, onAvailableChange: setEmptyUsageReady })
        : null

      if (!showTrigger) {
        return h(
          'span',
          {
            ref: anchorRef,
            hidden: true,
            'aria-hidden': true,
            [PLUGIN_ATTR]: PLUGIN_ID,
            'data-is-cp-anchor': '',
          },
          probeEl,
        )
      }

      const percent = context ? context.percent : 0
      const reading = percent + '%'
      const ctxTone = percent >= 95 ? 'critical' : percent >= 80 ? 'warn' : 'normal'
      const triggerTitle = context
        ? t('cpTriggerAria', lang).replace('{percent}', reading)
        : t('cpTriggerEmptyAria', lang)

      return h(
        'span',
        { ref: anchorRef, className: 'is-cp-root', [PLUGIN_ATTR]: PLUGIN_ID },
        probeEl,
        h(
          'button',
          {
            ref: triggerRef,
            type: 'button',
            className: 'is-cp-trigger',
            'data-is-context-trigger': '1',
            'data-is-context-empty': context === null ? '1' : undefined,
            'data-tone': context ? ctxTone : 'empty',
            'aria-label': triggerTitle,
            'aria-haspopup': 'dialog',
            'aria-expanded': open ? 'true' : 'false',
            title: triggerTitle,
            style: { '--is-cp-anchor': anchorCssId },
            onClick: () => setOpen((v) => !v),
          },
          context
            ? h(
                'svg',
                { viewBox: '0 0 14 14', width: 14, height: 14, 'aria-hidden': true },
                h('circle', { className: 'is-cp-ring-track', cx: 7, cy: 7, r: CP_RING_R }),
                h('circle', {
                  className: 'is-cp-ring-fill',
                  cx: 7,
                  cy: 7,
                  r: CP_RING_R,
                  strokeDasharray: (CP_RING_C * percent) / 100 + ' ' + CP_RING_C,
                  transform: 'rotate(-90 7 7)',
                }),
              )
            : h(
                'svg',
                { viewBox: '0 0 14 14', width: 14, height: 14, 'aria-hidden': true },
                h('circle', { className: 'is-cp-ring-empty', cx: 7, cy: 7, r: CP_RING_R }),
                h('circle', { className: 'is-cp-ring-dot', cx: 7, cy: 7, r: 1.7 }),
              ),
          context ? h('span', null, reading) : null,
        ),
        open
          ? h(ContextPulsePopover, {
              seatCtx,
              sessionId,
              useProjection,
              context,
              selection,
              usage,
              lang,
              anchorCssId,
              triggerRef,
              onClose: handleClose,
            })
          : null,
      )
    }

    return { ContextPulseSeat }
  }

  function mount() {
    if (!React || !ReactDOM || !ctx || typeof ctx.inject !== 'function') return () => {}
    const { ContextPulseSeat } = buildComponents()
    let offSlot = null
    let offInner = null

    const disposeHandle = (handle) => {
      if (!handle) return
      try {
        if (typeof handle.dispose === 'function') handle.dispose()
        else if (typeof handle === 'function') handle()
      } catch (error) { /* ignore */ }
    }

    const registerOnScope = (scope) => {
      activeScope = scope
      const slots = cpSafeService(scope, 'slots')
      if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return undefined
      const SeatEntry = (props) => React.createElement(ContextPulseSeat, Object.assign({}, props, { __scope: scope }))
      const stopSlot = slots.inject(CP_DOCK_SLOT, () => {
        try {
          return slots.register(
            {
              name: CP_DOCK_SLOT,
              id: CP_SLOT_ID,
              order: CP_SLOT_ORDER,
              label: () => 'Context & usage',
              inject: (sessionId) => ({ sessionId }),
            },
            SeatEntry,
          )
        } catch (error) {
          return () => {}
        }
      })
      offSlot = stopSlot
      const cleanup = () => {
        if (activeScope === scope) activeScope = null
        disposeHandle(stopSlot)
        if (offSlot === stopSlot) offSlot = null
      }
      if (typeof scope.effect === 'function') {
        scope.effect(() => cleanup, 'illuminating-skin: context pulse seat')
      }
      return cleanup
    }

    const probeOpt = (scope, key) => {
      if (!scope || typeof scope.get !== 'function') return null
      try { if (scope.get(key, false)) return key } catch (error) { /* ignore */ }
      return null
    }

    const offInject = ctx.inject(['slots'], (outerScope) => {
      const optDeps = []
      for (const k of ['sessions', 'modelDirectories', 'locale']) {
        if (probeOpt(outerScope, k)) optDeps.push(k)
      }
      if (optDeps.length > 0 && typeof outerScope.inject === 'function') {
        offInner = outerScope.inject(optDeps, (innerScope) => registerOnScope(innerScope))
        return () => disposeHandle(offInner)
      }
      return registerOnScope(outerScope)
    })

    return () => {
      activeScope = null
      disposeHandle(offSlot)
      disposeHandle(offInner)
      disposeHandle(offInject)
    }
  }

  return { mount }
}
