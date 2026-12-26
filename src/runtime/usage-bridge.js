// Pure view-model builder for the unified Context & Account Usage popover.
// Completely independent from `dsh-usage-state`: consumes our own Host/Client
// store (`usage-client.js`) and shared core primitives (`../shared/usage-core.js`).
import {
  UB_DEFAULT_DISPLAY,
  ubContextOccupancy,
  ubFormatAge,
  ubFormatBalance,
  ubFormatCountdown,
  ubFormatPercent,
  ubFormatTokens,
  ubOriginOf,
  ubResolveProvider,
  ubSeverityOf,
  ubSplitAntigravityPools,
  ubSuggestSourceId,
} from '../shared/usage-core.js'

export {
  UB_DEFAULT_DISPLAY,
  ubContextOccupancy,
  ubFormatAge,
  ubFormatBalance,
  ubFormatCountdown,
  ubFormatPercent,
  ubFormatTokens,
  ubOriginOf,
  ubResolveProvider,
  ubSeverityOf,
  ubSplitAntigravityPools,
  ubSuggestSourceId,
}

function ubMapWindowRow(win, display, nowMs) {
  const used = Number.isFinite(win.usedPercent) ? Math.min(100, Math.max(0, win.usedPercent)) : 0
  const showRemaining = Boolean(display && display.showRemaining)
  const shown = showRemaining ? 100 - used : used
  const hasFutureReset = typeof win.resetsAt === 'number' && win.resetsAt > nowMs
  return {
    id: win.id,
    usedPercent: used,
    displayPercent: shown,
    percentText: ubFormatPercent(shown),
    severity: ubSeverityOf(used, display),
    resetsAt: hasFutureReset ? win.resetsAt : undefined,
    countdown: hasFutureReset ? ubFormatCountdown(win.resetsAt, nowMs) : undefined,
    showRemaining,
  }
}

export function ubBuildUsageViewModel({ provider, model, sessionId, storeState, config, now, swapSecondaryPool }) {
  const nowMs = typeof now === 'number' ? now : Date.now()
  const cfg = config || (storeState && storeState.config) || null
  if (!storeState || !cfg || !provider) return { visible: false, reason: 'inactive' }
  if (cfg.enabled === false || storeState.enabled === false) return { visible: false, reason: 'disabled' }
  if (sessionId && storeState.groupSessionIds && typeof storeState.groupSessionIds.has === 'function' && storeState.groupSessionIds.has(sessionId)) {
    return { visible: false, reason: 'group-chat' }
  }

  const catalog = Array.isArray(storeState.catalog) ? storeState.catalog : []
  const resolution = ubResolveProvider({
    provider,
    config: cfg,
    catalog,
    endpointHint: storeState.endpointHints ? storeState.endpointHints[provider] : undefined,
  })

  if (resolution.reason === 'hidden') return { visible: false, reason: 'hidden' }
  if (resolution.reason === 'unknown-source' || resolution.reason === 'unsupported') {
    if (resolution.sourceId === null) return { visible: false, reason: 'unconfigured' }
    if (catalog.length === 0) {
      if (storeState.status === 'error' && storeState.error) {
        return { visible: true, kind: 'error', sourceId: resolution.sourceId, mode: null, sourceLabel: resolution.sourceId, error: { kind: 'network', detail: storeState.error }, windows: [], balances: [] }
      }
      return { visible: true, kind: 'loading', sourceId: resolution.sourceId, mode: null, sourceLabel: resolution.sourceId, windows: [], balances: [] }
    }
    return { visible: true, kind: 'unsupported', sourceId: resolution.sourceId, mode: null, sourceLabel: resolution.sourceId, windows: [], balances: [] }
  }
  if (resolution.reason === 'needs-endpoint' || resolution.reason === 'capability-unavailable') {
    const entry = catalog.find((c) => c && c.id === resolution.sourceId)
    return {
      visible: true,
      kind: resolution.reason,
      sourceId: resolution.sourceId,
      mode: resolution.mode,
      sourceLabel: (entry && entry.displayName) || resolution.sourceId || provider,
      windows: [],
      balances: [],
    }
  }
  if (!resolution.key || !resolution.sourceId || !resolution.mode) {
    return { visible: false, reason: 'unconfigured' }
  }

  const display = cfg.display || UB_DEFAULT_DISPLAY
  const catEntry = catalog.find((c) => c && c.id === resolution.sourceId)
  const baseLabel = (catEntry && catEntry.displayName) || resolution.sourceId
  const rawSnap = storeState.snapshots ? storeState.snapshots[resolution.key] : undefined
  const snapshot = rawSnap && storeState.error
    ? { ...rawSnap, stale: true, error: { kind: 'network', detail: storeState.error } }
    : rawSnap

  const accountSuffix = snapshot && typeof snapshot.accountLabel === 'string' && snapshot.accountLabel.trim()
    ? snapshot.accountLabel.trim()
    : ''
  const sourceLabel = accountSuffix ? (baseLabel ? baseLabel + ' · ' + accountSuffix : accountSuffix) : baseLabel

  const common = {
    visible: true,
    sourceId: resolution.sourceId,
    mode: resolution.mode,
    sourceLabel,
    showRemaining: Boolean(display.showRemaining),
    needsOAuth: resolution.mode === 'oauth',
    fetchedAt: snapshot ? snapshot.fetchedAt : undefined,
    stale: Boolean(snapshot && snapshot.stale === true),
    error: snapshot ? snapshot.error : undefined,
  }

  if (catalog.length === 0 && storeState.status === 'error' && storeState.error) {
    return { ...common, kind: 'error', error: { kind: 'network', detail: storeState.error }, windows: [], balances: [] }
  }
  if (!snapshot) return { ...common, kind: 'loading', windows: [], balances: [] }

  const rawBalances = Array.isArray(snapshot.balances) ? snapshot.balances : []
  const rawWindows = Array.isArray(snapshot.windows) ? snapshot.windows : []
  const hasNote = typeof snapshot.note === 'string' && snapshot.note.trim() !== ''

  if (rawBalances.length === 0 && rawWindows.length === 0 && !hasNote) {
    return { ...common, kind: snapshot.error ? 'error' : 'loading', windows: [], balances: [] }
  }

  let activePoolLabel = ''
  let isDualPool = false
  let primaryRawWindows = rawWindows
  let secondaryPool = null

  if (resolution.sourceId === 'antigravity') {
    const split = ubSplitAntigravityPools(rawWindows, model)
    isDualPool = split.isDualPool
    const chosenPrimary = swapSecondaryPool && split.secondary ? split.secondary : split.primary
    const chosenSecondary = swapSecondaryPool && split.secondary ? split.primary : split.secondary
    activePoolLabel = chosenPrimary.label
    primaryRawWindows = chosenPrimary.windows
    if (chosenSecondary) {
      secondaryPool = {
        id: chosenSecondary.id,
        label: chosenSecondary.label,
        windows: chosenSecondary.windows.map((w) => ubMapWindowRow(w, display, nowMs)),
      }
    }
  }

  const windows = primaryRawWindows.map((w) => ubMapWindowRow(w, display, nowMs))
  const balances = rawBalances.map((b) => {
    const hasUsedTotal = typeof b.used === 'number' && typeof b.total === 'number' && b.total > 0
    const usedRatio = hasUsedTotal ? Math.min(100, Math.max(0, (b.used / b.total) * 100)) : null
    return {
      amountText: ubFormatBalance(b.amount, b.currency),
      currency: b.currency,
      rawAmount: b.amount,
      label: b.label || '',
      grantedText: typeof b.granted === 'number' ? ubFormatBalance(b.granted, b.currency) : '',
      toppedUpText: typeof b.toppedUp === 'number' ? ubFormatBalance(b.toppedUp, b.currency) : '',
      usedText: hasUsedTotal ? ubFormatBalance(b.used, b.currency) : '',
      totalText: hasUsedTotal ? ubFormatBalance(b.total, b.currency) : '',
      usedRatio,
      usedSeverity: usedRatio !== null ? ubSeverityOf(usedRatio, display) : 'normal',
      extra: b.extra || '',
    }
  })

  let health = 'neutral'
  if (common.stale) {
    health = 'stale'
  } else if (windows.length > 0) {
    let worst = 'normal'
    for (let i = 0; i < windows.length; i++) {
      if (windows[i].severity === 'critical') { worst = 'critical'; break }
      if (windows[i].severity === 'warn') { worst = 'warn' }
    }
    health = worst === 'normal' ? 'good' : worst
  } else if (balances.length > 0) {
    const first = balances[0]
    health = first.usedRatio !== null
      ? (first.usedSeverity === 'normal' ? 'good' : first.usedSeverity)
      : (first.rawAmount > 0 ? 'good' : 'critical')
  }

  return {
    ...common,
    kind: 'ready',
    health,
    activePoolLabel,
    isDualPool,
    secondaryPool,
    windows,
    balances,
    note: hasNote ? snapshot.note.trim() : '',
  }
}
