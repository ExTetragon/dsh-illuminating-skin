import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  USAGE_DEFAULT_CONFIG,
  ubIsValidCredentialRef,
  ubNormalizeUsageConfig,
} from '../src/shared/usage-core.js'
import {
  UB_DEFAULT_DISPLAY,
  ubBuildUsageViewModel,
  ubContextOccupancy,
  ubResolveProvider,
} from '../src/runtime/usage-bridge.js'
import {
  createUsageClientStore,
  ucExtractDsBotGroupIds,
  ucNormalizeCodexUsage,
} from '../src/runtime/usage-client.js'

const CATALOG = [
  { id: 'deepseek', displayName: 'DeepSeek', modes: ['api', 'account'], requiresBaseUrl: false },
  { id: 'opencode', displayName: 'OpenCode Zen Go', modes: ['coding-plan'], requiresBaseUrl: false },
  { id: 'openai', displayName: 'OpenAI', modes: ['oauth'], requiresBaseUrl: false, unavailable: { reason: 'openai-public-api', billingUrl: 'https://platform.openai.com/settings/organization/billing/overview' } },
  { id: 'antigravity', displayName: 'Antigravity', modes: ['account'], requiresBaseUrl: false },
  { id: 'ccswitch', displayName: 'CCSwitch (Claude Code)', modes: ['api'], requiresBaseUrl: false, perProviderKey: true },
]
const BASE_CFG = { ...USAGE_DEFAULT_CONFIG, display: { ...UB_DEFAULT_DISPLAY, showRemaining: false } }

describe('usage-bridge & usage-client standalone routing, dual-pool & bridges', () => {
  const now = Date.UTC(2026, 11, 26, 12, 0, 0)

  it('normalizes usage config safely and validates POSIX credential refs', () => {
    assert.equal(ubIsValidCredentialRef('DEEPSEEK_API_KEY'), true)
    assert.equal(ubIsValidCredentialRef('123_BAD'), false)
    assert.equal(ubIsValidCredentialRef('BAD-REF'), false)

    const norm = ubNormalizeUsageConfig({
      enabled: false,
      refresh: { intervalMinutes: 0, turnEndDelayMs: 999999 },
      display: { thresholdWarnPercent: 95, thresholdCriticalPercent: 80, showRemaining: false },
      providers: { 'local-claude-code': { mode: 'api', sourceId: 'ccswitch', ccswitchProviderId: '@current' } },
    })
    assert.equal(norm.enabled, false)
    assert.equal(norm.refresh.intervalMinutes, 0)
    assert.equal(norm.refresh.turnEndDelayMs, 60000)
    // Reversed thresholds fall back to defaults while preserving showRemaining
    assert.equal(norm.display.thresholdWarnPercent, 80)
    assert.equal(norm.display.thresholdCriticalPercent, 95)
    assert.equal(norm.display.showRemaining, false)
    assert.equal(norm.providers['local-claude-code'].ccswitchProviderId, '@current')
  })

  it('resolves provider keys and context occupancy accurately (without OpenAI admin)', () => {
    assert.deepEqual(ubContextOccupancy({ projectedTokens: 42100, contextWindow: 128000 }), {
      percent: 33, usedTokens: 42100, contextWindow: 128000,
    })
    assert.equal(ubResolveProvider({ provider: 'deepseek-account', config: BASE_CFG, catalog: CATALOG }).key, 'deepseek:account')
    assert.equal(ubResolveProvider({ provider: 'opencode-go-deepseek', config: BASE_CFG, catalog: CATALOG }).key, 'opencode:coding-plan')
    assert.equal(ubResolveProvider({ provider: 'openai-codex', config: BASE_CFG, catalog: CATALOG }).key, 'openai:oauth')
    assert.equal(ubResolveProvider({ provider: 'openai', config: BASE_CFG, catalog: CATALOG }).reason, 'capability-unavailable')
    assert.equal(ubResolveProvider({ provider: 'local-antigravity@work', config: BASE_CFG, catalog: CATALOG }).key, 'antigravity:account')
    assert.equal(ubResolveProvider({ provider: 'local-claude-code', config: BASE_CFG, catalog: CATALOG }).key, 'ccswitch:api:local-claude-code')
  })

  it('splits & swaps Antigravity dual pools while keeping severity on used percent under showRemaining', () => {
    const storeState = {
      status: 'ready',
      enabled: true,
      catalog: CATALOG,
      snapshots: {
        'antigravity:account': {
          sourceId: 'antigravity',
          mode: 'account',
          balances: [],
          windows: [
            { id: 'gemini-5h', usedPercent: 2.8, resetsAt: now + 4 * 3600 * 1000 },
            { id: '3p-5h', usedPercent: 85, resetsAt: now + 2 * 3600 * 1000 },
          ],
          fetchedAt: now - 15000,
        },
      },
    }
    const cfg = { ...BASE_CFG, display: { ...UB_DEFAULT_DISPLAY, showRemaining: true } }
    const vm = ubBuildUsageViewModel({ provider: 'local-antigravity', model: 'gemini-4-neon', sessionId: 'S1', storeState, config: cfg, now })
    assert.equal(vm.activePoolLabel, 'Gemini')
    assert.equal(vm.windows[0].percentText, '97.2%')
    assert.equal(vm.secondaryPool.label, 'Claude / GPT')
    assert.equal(vm.secondaryPool.windows[0].percentText, '15%')
    assert.equal(vm.secondaryPool.windows[0].severity, 'warn')

    const swapped = ubBuildUsageViewModel({ provider: 'local-antigravity', model: 'gemini-4-neon', sessionId: 'S1', storeState, config: cfg, now, swapSecondaryPool: true })
    assert.equal(swapped.activePoolLabel, 'Claude / GPT')
    assert.equal(swapped.health, 'warn')
    assert.equal(swapped.secondaryPool.label, 'Gemini')
  })

  it('hides usage cleanly when disabled or inside DS-Bot group chats and formats wallet splits', () => {
    const storeState = {
      status: 'ready',
      enabled: true,
      catalog: CATALOG,
      groupSessionIds: new Set(['GROUP-1']),
      snapshots: {
        'deepseek:account': {
          sourceId: 'deepseek',
          mode: 'account',
          balances: [{ amount: 47.9, currency: 'CNY', toppedUp: 40, granted: 7.9 }],
          windows: [],
          fetchedAt: now - 20000,
        },
      },
    }
    assert.equal(ubBuildUsageViewModel({ provider: 'deepseek-account', model: 'ds', sessionId: 'GROUP-1', storeState, config: BASE_CFG, now }).visible, false)
    assert.equal(ubBuildUsageViewModel({ provider: 'deepseek-account', model: 'ds', sessionId: 'S1', storeState, config: { ...BASE_CFG, enabled: false }, now }).visible, false)

    const ds = ubBuildUsageViewModel({ provider: 'deepseek-account', model: 'ds', sessionId: 'S1', storeState, config: BASE_CFG, now })
    assert.equal(ds.balances[0].amountText, '¥47.90')
    assert.equal(ds.balances[0].toppedUpText, '¥40.00')
    assert.equal(ds.balances[0].grantedText, '¥7.90')
  })

  it('normalizes Codex OAuth usage, extracts DS-Bot group IDs, and drives standalone client store via RPC', async () => {
    const codex = ucNormalizeCodexUsage({
      planType: 'plus',
      rateLimits: [{ id: 'codex', windows: [{ windowSeconds: 18000, usedPercent: 24.4, resetsAt: Math.floor(now / 1000) + 3600 }] }],
      credits: { unlimited: false, balance: '12.50' },
    }, now)
    assert.equal(codex.accountLabel, 'ChatGPT Plus')
    assert.equal(codex.windows[0].id, '5h')
    assert.equal(codex.windows[0].usedPercent, 24.4)
    assert.equal(codex.balances[0].amount, 12.5)

    const roster = ucExtractDsBotGroupIds({ revision: 7, rooms: [{ id: 'room-1', sessionId: 'sess-g1', ownParts: ['part-1'] }] })
    assert.equal(roster.groupSessionIds.has('sess-g1'), true)
    assert.equal(roster.groupSessionIds.has('part-1'), true)

    const calls = []
    let savedCfg = { ...USAGE_DEFAULT_CONFIG }
    const fakeRpc = {
      async call(path, method, payload) {
        calls.push({ path, method, payload })
        if (method === 'illuminating-usage/getState') {
          return {
            ok: true,
            value: {
              enabled: savedCfg.enabled,
              config: savedCfg,
              sources: CATALOG,
              providers: ['deepseek-account', 'openai-codex'],
              snapshots: { 'deepseek:account': { sourceId: 'deepseek', mode: 'account', balances: [{ amount: 18, currency: 'CNY' }], windows: [], fetchedAt: now } },
              endpointHints: {},
              checkedAt: now,
            },
          }
        }
        if (method === 'illuminating-usage/saveConfig') {
          savedCfg = ubNormalizeUsageConfig({ ...savedCfg, ...payload.patch })
          return { ok: true, value: { enabled: savedCfg.enabled, config: savedCfg, sources: CATALOG, providers: ['deepseek-account'], snapshots: {}, endpointHints: {}, checkedAt: now } }
        }
        if (method === 'codex-subscription/status') {
          return { ok: true, value: { authenticated: true, accounts: [{ id: 'acc1', email: 'u@example.com', active: true }] } }
        }
        if (method === 'codex-subscription/usage') {
          return { ok: true, value: { planType: 'pro', rateLimits: [{ id: 'codex', windows: [{ windowSeconds: 18000, usedPercent: 10 }] }] } }
        }
        return { ok: false, error: { message: 'unknown method' } }
      },
    }

    const client = createUsageClientStore({}, { rpc: fakeRpc, fetch: undefined, now: () => now })
    let enabledChanges = 0
    const offEnabled = client.subscribeEnabled(() => { enabledChanges += 1 })
    try {
      await client.refresh(true)
      assert.equal(client.getSnapshot().status, 'ready')
      assert.equal(client.getEnabled(), true)
      assert.equal(enabledChanges, 0, 'snapshot updates with unchanged enabled must not trigger enabledListeners')
      assert.equal(client.getSnapshot().snapshots['deepseek:account'].balances[0].amount, 18)
      assert.equal(client.getSnapshot().snapshots['openai:oauth'].accountLabel, 'ChatGPT Pro')
      const saveRes = await client.saveConfig({ enabled: false })
      assert.equal(saveRes.ok, true)
      assert.equal(client.getSnapshot().enabled, false)
      assert.equal(client.getEnabled(), false)
      assert.equal(enabledChanges, 1)
    } finally {
      offEnabled()
      client.dispose()
    }

    // Delayed `connection` injection (under `dsh.client.immediately: true`) auto-recovers
    let injectCallback = null
    const delayedClient = createUsageClientStore({
      inject(keys, fn) {
        if (keys.includes('connection')) injectCallback = fn
        return () => {}
      },
    }, { fetch: undefined, now: () => now })
    const unsub = delayedClient.subscribe(() => {})
    try {
      await delayedClient.refresh(false)
      assert.equal(delayedClient.getSnapshot().status, 'error')
      savedCfg = { ...USAGE_DEFAULT_CONFIG }
      injectCallback({ connection: { rpc: fakeRpc } })
      await new Promise((r) => setTimeout(r, 15))
      assert.equal(delayedClient.getSnapshot().status, 'ready')
    } finally {
      unsub()
      delayedClient.dispose()
    }
  })
})
