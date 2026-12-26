// Settings Group 5: Account Balance & Quota Monitoring UI for `Settings → Illuminating Skin`.
// Renders inside IlluminatingSettingsPage using the shared `.is-settings__*` visual system.
// Zero plaintext API key writing (read-only credential status + optional apiKeyRef override).
import {
  USAGE_DEFAULT_CONFIG,
  ubIsValidCredentialRef,
  ubResolveProvider,
} from '../shared/usage-core.js'
import { t } from './i18n.js'

const USAGE_REFRESH_PRESETS = Object.freeze([1, 5, 30, 0])

function suModeLabel(mode, lang) {
  if (mode === 'auto') return t('usageModeAuto', lang)
  if (mode === 'hidden') return t('usageModeHidden', lang)
  if (mode === 'account') return t('cpModeAccount', lang)
  if (mode === 'api') return t('cpModeApi', lang)
  if (mode === 'coding-plan') return t('cpModePlan', lang)
  if (mode === 'oauth') return t('cpModeOAuth', lang)
  return mode
}

function suProviderDisplayName(providerId, lang) {
  if (providerId === 'deepseek-account') return t('providerAccount', lang)
  if (providerId === 'deepseek-official') return 'DeepSeek API'
  if (providerId === 'openai-codex') return 'OpenAI Codex (OAuth)'
  if (providerId === 'local-claude-code') return 'Claude Code (Local)'
  if (providerId === 'local-antigravity') return 'Antigravity (Local)'
  return providerId
}

function suStatusChipInfo(resolution, cred, snap, lang) {
  if (resolution.reason === 'hidden') return { state: 'muted', text: t('usageModeHidden', lang) }
  if (resolution.reason === 'needs-endpoint') return { state: 'missing', text: t('usageNeedsEndpointShort', lang) }
  if (resolution.reason === 'capability-unavailable') return { state: 'muted', text: t('usageUnavailableShort', lang) }
  if (resolution.reason === 'unknown-source' || resolution.reason === 'unsupported') {
    return { state: 'muted', text: t('usageUnrecognized', lang) }
  }
  if (snap && snap.error) {
    return { state: 'error', text: t('usageStatusError', lang), title: snap.error.detail || snap.error.kind }
  }
  if (cred && cred.configured) {
    const src = cred.source ? ' · ' + cred.source : ''
    return { state: 'ok', text: t('usageStatusReady', lang) + src }
  }
  if (snap && (snap.balances?.length > 0 || snap.windows?.length > 0 || snap.note)) {
    return { state: 'ok', text: t('usageStatusReady', lang) }
  }
  if (cred && !cred.configured) return { state: 'missing', text: t('usageStatusUnconfigured', lang) }
  return { state: 'muted', text: t('usageStatusChecking', lang) }
}

function suModesForProvider(providerId, resolution, catalog) {
  const source = resolution.sourceId ? catalog.find((c) => c && c.id === resolution.sourceId) : null
  const out = ['auto']
  if (source && Array.isArray(source.modes)) {
    for (const m of source.modes) {
      if (!out.includes(m)) out.push(m)
    }
  } else if (providerId === 'deepseek-account') {
    out.push('account')
  }
  out.push('hidden')
  return out
}

export function createUsageSettingsGroup({ React }) {
  const h = React.createElement

  function ProviderOverrideRow({ providerId, snap, config, lang, usageStore, renderBtnDisabled }) {
    const catalog = Array.isArray(snap.catalog) ? snap.catalog : []
    const entry = (config.providers && config.providers[providerId]) || {}
    const endpointHint = snap.endpointHints ? snap.endpointHints[providerId] : undefined
    const resolution = ubResolveProvider({ provider: providerId, config, catalog, endpointHint })
    const cred = resolution.key && snap.credentials ? snap.credentials[resolution.key] : undefined
    const reading = resolution.key && snap.snapshots ? snap.snapshots[resolution.key] : undefined
    const modes = suModesForProvider(providerId, resolution, catalog)
    const selectedMode = entry.mode || 'auto'

    const [expanded, setExpanded] = React.useState(false)
    const [sourceId, setSourceId] = React.useState(entry.sourceId || '')
    const [baseUrl, setBaseUrl] = React.useState(entry.baseUrl || '')
    const [apiKeyRef, setApiKeyRef] = React.useState(entry.apiKeyRef || '')
    const [ccswitchProviderId, setCcswitchProviderId] = React.useState(entry.ccswitchProviderId || '')
    const [dbPath, setDbPath] = React.useState((config.sources?.ccswitch?.dbPath) || '')
    const [agyPath, setAgyPath] = React.useState((config.sources?.antigravity?.agyPath) || '')

    const syncKey = JSON.stringify([
      entry.sourceId || '',
      entry.baseUrl || '',
      entry.apiKeyRef || '',
      entry.ccswitchProviderId || '',
      config.sources?.ccswitch?.dbPath || '',
      config.sources?.antigravity?.agyPath || '',
    ])
    React.useEffect(() => {
      setSourceId(entry.sourceId || '')
      setBaseUrl(entry.baseUrl || '')
      setApiKeyRef(entry.apiKeyRef || '')
      setCcswitchProviderId(entry.ccswitchProviderId || '')
      setDbPath(config.sources?.ccswitch?.dbPath || '')
      setAgyPath(config.sources?.antigravity?.agyPath || '')
    }, [syncKey])

    const resolvedSource = resolution.sourceId ? catalog.find((c) => c && c.id === resolution.sourceId) : null
    const sourceLabel = resolvedSource ? resolvedSource.displayName : (resolution.sourceId || '')
    const summaryText = resolution.reason === 'hidden'
      ? t('usageModeHidden', lang)
      : (sourceLabel && resolution.mode
          ? sourceLabel + ' · ' + suModeLabel(resolution.mode, lang)
          : (sourceLabel || t('usageUnrecognized', lang)))
    const chip = suStatusChipInfo(resolution, cred, reading, lang)

    const effectiveSourceId = sourceId || resolution.sourceId || ''
    const isAgy = effectiveSourceId === 'antigravity'
    const isCcSwitch = effectiveSourceId === 'ccswitch'
    const isAccount = resolution.mode === 'account' && !isAgy
    const isOAuth = resolution.mode === 'oauth' || effectiveSourceId === 'openai'
    const invalidRef = apiKeyRef.trim() !== '' && !ubIsValidCredentialRef(apiKeyRef.trim())

    const dirty =
      sourceId !== (entry.sourceId || '') ||
      baseUrl.trim() !== (entry.baseUrl || '') ||
      apiKeyRef.trim() !== (entry.apiKeyRef || '') ||
      ccswitchProviderId !== (entry.ccswitchProviderId || '') ||
      (isCcSwitch && dbPath.trim() !== (config.sources?.ccswitch?.dbPath || '')) ||
      (isAgy && agyPath.trim() !== (config.sources?.antigravity?.agyPath || ''))

    const saveOverrides = () => {
      if (invalidRef || renderBtnDisabled) return
      const providerPatch = {
        mode: selectedMode,
        sourceId: sourceId || null,
        baseUrl: baseUrl.trim() || null,
        apiKeyRef: apiKeyRef.trim() || null,
        ccswitchProviderId: ccswitchProviderId || null,
      }
      const patch = { providers: { [providerId]: providerPatch } }
      if (isCcSwitch) patch.sources = { ccswitch: { dbPath: dbPath.trim() || null } }
      if (isAgy) patch.sources = { ...(patch.sources || {}), antigravity: { agyPath: agyPath.trim() || null } }
      void usageStore.saveConfig(patch)
    }

    const clearOverrides = () => {
      if (renderBtnDisabled) return
      const patch = { providers: { [providerId]: null } }
      if (isCcSwitch && config.sources?.ccswitch?.dbPath) patch.sources = { ccswitch: { dbPath: null } }
      if (isAgy && config.sources?.antigravity?.agyPath) patch.sources = { ...(patch.sources || {}), antigravity: { agyPath: null } }
      void usageStore.saveConfig(patch)
    }

    const ccList = Array.isArray(snap.ccswitchProviders) ? snap.ccswitchProviders : []
    const displayName = suProviderDisplayName(providerId, lang)

    return h(
      'div',
      { className: 'is-settings__provRow', 'data-usage-provider': providerId },
      h(
        'div',
        { className: 'is-settings__provHead' },
        h(
          'div',
          { className: 'is-settings__provInfo' },
          h(
            'div',
            { className: 'is-settings__rowTitle' },
            h('span', null, displayName),
            displayName !== providerId ? h('code', { className: 'is-settings__code' }, providerId) : null,
            h('span', { className: 'is-settings__chip', 'data-state': chip.state, title: chip.title }, chip.text),
          ),
          h('div', { className: 'is-settings__rowDesc' }, summaryText),
        ),
        h(
          'div',
          { className: 'is-settings__provControls' },
          h(
            'select',
            {
              className: 'is-settings__select',
              'aria-label': displayName + ' ' + t('usageModeLabel', lang),
              disabled: renderBtnDisabled,
              value: modes.includes(selectedMode) ? selectedMode : 'auto',
              onChange: (ev) => {
                const nextMode = ev.target.value
                void usageStore.saveConfig({ providers: { [providerId]: { mode: nextMode } } })
              },
            },
            modes.map((m) => h('option', { key: m, value: m }, suModeLabel(m, lang))),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'is-settings__btn',
              'aria-expanded': expanded ? 'true' : 'false',
              onClick: () => setExpanded((v) => !v),
            },
            expanded ? t('usageCollapse', lang) : t('usageAdvanced', lang),
          ),
        ),
      ),
      expanded
        ? h(
            'div',
            { className: 'is-settings__provDrawer' },
            h(
              'div',
              { className: 'is-settings__provField' },
              h('span', { className: 'is-settings__provLabel' }, t('usageSourceLabel', lang)),
              h(
                'select',
                {
                  className: 'is-settings__select',
                  disabled: renderBtnDisabled,
                  value: sourceId,
                  onChange: (ev) => setSourceId(ev.target.value),
                },
                h('option', { value: '' }, t('usageSourceAuto', lang)),
                catalog.map((c) => h('option', { key: c.id, value: c.id }, c.displayName)),
              ),
            ),
            cred
              ? h(
                  'div',
                  { className: 'is-settings__credLine' },
                  h('span', null, t('usageCredStatus', lang) + ':'),
                  cred.ref ? h('code', { className: 'is-settings__code' }, cred.ref) : null,
                  h(
                    'span',
                    null,
                    cred.configured
                      ? t('usageCredConfigured', lang).replace('{source}', cred.source || 'host')
                      : t('usageCredMissing', lang),
                  ),
                )
              : null,
            isAgy
              ? h(
                  'div',
                  { className: 'is-settings__provField' },
                  h('span', { className: 'is-settings__provLabel' }, t('usageAgyPath', lang)),
                  h('input', {
                    type: 'text',
                    className: 'is-settings__input is-settings__input--wide',
                    value: agyPath,
                    placeholder: t('usageAgyPathPlaceholder', lang),
                    disabled: renderBtnDisabled,
                    onChange: (ev) => setAgyPath(ev.target.value),
                  }),
                )
              : isCcSwitch
                ? [
                    h(
                      'div',
                      { key: 'ccs-sel', className: 'is-settings__provField' },
                      h('span', { className: 'is-settings__provLabel' }, t('usageCcSwitchProvider', lang)),
                      h(
                        'select',
                        {
                          className: 'is-settings__select',
                          disabled: renderBtnDisabled,
                          value: ccswitchProviderId,
                          onChange: (ev) => setCcswitchProviderId(ev.target.value),
                        },
                        h('option', { value: '' }, t('usageCcSwitchAuto', lang)),
                        h('option', { value: '@current' }, t('usageCcSwitchCurrent', lang)),
                        ccList.map((item) =>
                          h(
                            'option',
                            { key: item.id, value: item.id },
                            item.name + (item.isCurrent ? ' · ' + t('usageCcSwitchCurrent', lang) : '') + (item.hasUsageScript ? '' : ' (' + t('usageCcSwitchNoScript', lang) + ')'),
                          ),
                        ),
                      ),
                    ),
                    h(
                      'div',
                      { key: 'ccs-db', className: 'is-settings__provField' },
                      h('span', { className: 'is-settings__provLabel' }, t('usageCcSwitchDbPath', lang)),
                      h('input', {
                        type: 'text',
                        className: 'is-settings__input is-settings__input--wide',
                        value: dbPath,
                        placeholder: '~/.cc-switch/cc-switch.db',
                        disabled: renderBtnDisabled,
                        onChange: (ev) => setDbPath(ev.target.value),
                      }),
                    ),
                  ]
                : (isAccount || isOAuth)
                  ? h('div', { className: 'is-settings__rowNote' }, isOAuth ? t('usageOAuthHint', lang) : t('usageAccountHint', lang))
                  : [
                      h(
                        'div',
                        { key: 'url', className: 'is-settings__provField' },
                        h('span', { className: 'is-settings__provLabel' }, t('usageBaseUrl', lang)),
                        h('input', {
                          type: 'text',
                          className: 'is-settings__input is-settings__input--wide',
                          value: baseUrl,
                          placeholder: resolution.baseUrl || t('usageBaseUrlPlaceholder', lang),
                          disabled: renderBtnDisabled,
                          onChange: (ev) => setBaseUrl(ev.target.value),
                        }),
                      ),
                      h(
                        'div',
                        { key: 'ref', className: 'is-settings__provField' },
                        h('span', { className: 'is-settings__provLabel' }, t('usageApiKeyRef', lang)),
                        h('input', {
                          type: 'text',
                          className: 'is-settings__input is-settings__input--wide',
                          value: apiKeyRef,
                          'aria-invalid': invalidRef ? 'true' : undefined,
                          placeholder: (resolvedSource?.credentialRefs?.[resolution.mode || 'api']?.[0]) || 'PROVIDER_API_KEY',
                          disabled: renderBtnDisabled,
                          onChange: (ev) => setApiKeyRef(ev.target.value),
                        }),
                      ),
                      invalidRef ? h('div', { key: 'err', className: 'is-settings__usageStatus', 'data-error': '1' }, t('usageInvalidRef', lang)) : null,
                      h('div', { key: 'hint', className: 'is-settings__rowNote' }, t('usageCredReadOnlyHint', lang)),
                    ],
            h(
              'div',
              { className: 'is-settings__provActions' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'is-settings__btn',
                  disabled: renderBtnDisabled,
                  onClick: clearOverrides,
                },
                t('usageClearOverride', lang),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'is-settings__btn is-settings__btn--primary',
                  disabled: renderBtnDisabled || !dirty || invalidRef,
                  onClick: saveOverrides,
                },
                t('usageSave', lang),
              ),
            ),
          )
        : null,
    )
  }

  return function UsageSettingsGroup({ usageStore, lang, renderSwitch }) {
    const snap = usageStore
      ? React.useSyncExternalStore(usageStore.subscribe, usageStore.getSnapshot, usageStore.getSnapshot)
      : null

    const config = (snap && snap.config) || USAGE_DEFAULT_CONFIG
    const [warnDraft, setWarnDraft] = React.useState(String(config.display.thresholdWarnPercent))
    const [critDraft, setCritDraft] = React.useState(String(config.display.thresholdCriticalPercent))
    const [refreshing, setRefreshing] = React.useState(false)
    const [providersOpen, setProvidersOpen] = React.useState(false)

    React.useEffect(() => {
      if (!usageStore) return
      usageStore.ensureLoaded()
      void usageStore.refreshCredentials()
    }, [usageStore])

    React.useEffect(() => {
      setWarnDraft(String(config.display.thresholdWarnPercent))
      setCritDraft(String(config.display.thresholdCriticalPercent))
    }, [config.display.thresholdWarnPercent, config.display.thresholdCriticalPercent])

    if (!usageStore || !snap) return null

    const busy = Boolean(snap.saving)
    const enabled = Boolean(config.enabled)

    const commitThresholds = () => {
      const w = Math.round(Number(warnDraft))
      const c = Math.round(Number(critDraft))
      if (!Number.isFinite(w) || !Number.isFinite(c) || w < 1 || c > 100 || w >= c) {
        setWarnDraft(String(config.display.thresholdWarnPercent))
        setCritDraft(String(config.display.thresholdCriticalPercent))
        return
      }
      if (w === config.display.thresholdWarnPercent && c === config.display.thresholdCriticalPercent) return
      void usageStore.saveConfig({ display: { thresholdWarnPercent: w, thresholdCriticalPercent: c } })
    }

    const handleRefreshNow = () => {
      if (refreshing || !enabled) return
      setRefreshing(true)
      Promise.allSettled([usageStore.refresh(true), usageStore.refreshCredentials()])
        .finally(() => setRefreshing(false))
    }

    const providerSet = new Set([...(Array.isArray(snap.providers) ? snap.providers : []), ...Object.keys(config.providers || {})])
    const providerIds = [...providerSet].sort((a, b) => a.localeCompare(b))
    const catalog = Array.isArray(snap.catalog) ? snap.catalog : []
    let readyCount = 0
    for (let i = 0; i < providerIds.length; i++) {
      const pid = providerIds[i]
      const res = ubResolveProvider({
        provider: pid,
        config,
        catalog,
        endpointHint: snap.endpointHints ? snap.endpointHints[pid] : undefined,
      })
      const cred = res.key && snap.credentials ? snap.credentials[res.key] : undefined
      const reading = res.key && snap.snapshots ? snap.snapshots[res.key] : undefined
      if (suStatusChipInfo(res, cred, reading, lang).state === 'ok') readyCount += 1
    }
    const statusChip = !enabled
      ? { state: 'muted', text: t('usageStateDisabled', lang) }
      : snap.status === 'error'
        ? { state: 'error', text: t('usageStatusError', lang) }
        : snap.status === 'ready'
          ? { state: 'ok', text: t('usageStateActive', lang) }
          : { state: 'muted', text: t('usageStatusChecking', lang) }

    const checkedText = snap.saveError
      ? snap.saveError
      : snap.error
        ? snap.error
        : snap.checkedAt
          ? t('usageLastChecked', lang).replace('{time}', new Date(snap.checkedAt).toLocaleTimeString())
          : t('usageNeverChecked', lang)

    return h(
      'div',
      { className: 'is-settings__group' },
      h('div', { className: 'is-settings__groupHead' }, t('groupUsage', lang)),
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
              t('usageEnable', lang),
              h('span', { className: 'is-settings__chip', 'data-state': statusChip.state }, statusChip.text),
            ),
            h('div', { className: 'is-settings__rowDesc' }, t('usageEnableDesc', lang)),
          ),
          renderSwitch(enabled, t('usageEnable', lang), () => void usageStore.saveConfig({ enabled: !enabled }), busy),
        ),
        h(
          'div',
          { className: 'is-settings__row', 'data-muted': !enabled ? 'true' : undefined },
          h(
            'div',
            { className: 'is-settings__rowText' },
            h('div', { className: 'is-settings__rowTitle' }, t('usageShowRemaining', lang)),
            h('div', { className: 'is-settings__rowDesc' }, t('usageShowRemainingDesc', lang)),
          ),
          renderSwitch(
            Boolean(config.display.showRemaining),
            t('usageShowRemaining', lang),
            () => void usageStore.saveConfig({ display: { showRemaining: !config.display.showRemaining } }),
            busy || !enabled,
          ),
        ),
        h(
          'div',
          { className: 'is-settings__row', 'data-muted': !enabled ? 'true' : undefined },
          h(
            'div',
            { className: 'is-settings__rowText' },
            h('div', { className: 'is-settings__rowTitle' }, t('usageRefreshInterval', lang)),
            h('div', { className: 'is-settings__rowDesc' }, t('usageRefreshIntervalDesc', lang)),
          ),
          h(
            'div',
            { className: 'is-settings__seg', role: 'group', 'aria-label': t('usageRefreshInterval', lang) },
            USAGE_REFRESH_PRESETS.map((minutes) =>
              h(
                'button',
                {
                  key: String(minutes),
                  type: 'button',
                  className: 'is-settings__segBtn',
                  disabled: busy || !enabled,
                  'aria-pressed': config.refresh.intervalMinutes === minutes ? 'true' : 'false',
                  onClick: () => void usageStore.saveConfig({ refresh: { intervalMinutes: minutes } }),
                },
                minutes === 0 ? t('usageIntervalManual', lang) : t('usageIntervalMin', lang).replace('{m}', String(minutes)),
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'is-settings__row', 'data-muted': !enabled ? 'true' : undefined },
          h(
            'div',
            { className: 'is-settings__rowText' },
            h('div', { className: 'is-settings__rowTitle' }, t('usageThresholds', lang)),
            h('div', { className: 'is-settings__rowDesc' }, t('usageThresholdsDesc', lang)),
          ),
          h(
            'div',
            { className: 'is-settings__numPair' },
            h(
              'label',
              { className: 'is-settings__numField' },
              h('span', null, t('usageThresholdWarn', lang)),
              h('input', {
                type: 'number',
                min: 1,
                max: 99,
                className: 'is-settings__input is-settings__input--num',
                disabled: busy || !enabled,
                value: warnDraft,
                onChange: (ev) => setWarnDraft(ev.target.value),
                onBlur: commitThresholds,
                onKeyDown: (ev) => { if (ev.key === 'Enter') ev.currentTarget.blur() },
              }),
            ),
            h(
              'label',
              { className: 'is-settings__numField' },
              h('span', null, t('usageThresholdCritical', lang)),
              h('input', {
                type: 'number',
                min: 2,
                max: 100,
                className: 'is-settings__input is-settings__input--num',
                disabled: busy || !enabled,
                value: critDraft,
                onChange: (ev) => setCritDraft(ev.target.value),
                onBlur: commitThresholds,
                onKeyDown: (ev) => { if (ev.key === 'Enter') ev.currentTarget.blur() },
              }),
            ),
          ),
        ),
        h(
          'div',
          { className: 'is-settings__row', 'data-muted': !enabled ? 'true' : undefined },
          h(
            'div',
            { className: 'is-settings__rowText' },
            h(
              'div',
              { className: 'is-settings__rowTitle' },
              t('usageProviderDetails', lang),
              enabled && providerIds.length > 0
                ? h(
                    'span',
                    { className: 'is-settings__chip', 'data-state': readyCount > 0 ? 'ok' : 'muted' },
                    t('usageProviderSummary', lang)
                      .replace('{ready}', String(readyCount))
                      .replace('{total}', String(providerIds.length)),
                  )
                : null,
            ),
            h('div', { className: 'is-settings__rowDesc' }, t('usageProviderDetailsDesc', lang)),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'is-settings__btn is-settings__foldBtn',
              disabled: !enabled,
              'aria-expanded': enabled && providersOpen ? 'true' : 'false',
              onClick: () => setProvidersOpen((v) => !v),
            },
            h('span', null, enabled && providersOpen ? t('usageCollapse', lang) : t('usageExpand', lang)),
            h('span', { className: 'is-settings__foldArrow', 'data-open': enabled && providersOpen ? '1' : undefined, 'aria-hidden': true }, '▾'),
          ),
        ),
        enabled && providersOpen
          ? h(
              'div',
              { className: 'is-settings__provList' },
              providerIds.length === 0
                ? h('div', { className: 'is-settings__provRow' }, h('div', { className: 'is-settings__rowDesc' }, t('usageNoProviders', lang)))
                : providerIds.map((pid) =>
                    h(ProviderOverrideRow, {
                      key: pid,
                      providerId: pid,
                      snap,
                      config,
                      lang,
                      usageStore,
                      renderBtnDisabled: busy,
                    }),
                  ),
            )
          : null,
        h(
          'div',
          { className: 'is-settings__usageToolbar' },
          h(
            'span',
            { className: 'is-settings__usageStatus', 'data-error': snap.error || snap.saveError ? '1' : undefined },
            checkedText,
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'is-settings__btn',
              disabled: busy || !enabled || refreshing,
              onClick: handleRefreshNow,
            },
            refreshing ? t('usageRefreshing', lang) : t('usageRefreshNow', lang),
          ),
        ),
      ),
    )
  }
}
