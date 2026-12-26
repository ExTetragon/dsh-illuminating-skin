import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  buildAgyEnv,
  isAllowedAgyExecutablePath,
  parseAntigravityUsage,
  readAntigravityUsage,
} from '../src/host/source-antigravity.js'
import {
  executeCcSwitchUsageScript,
  isSafeCcSwitchDbPath,
  matchCcSwitchProvider,
  normalizeCcSwitchUsageData,
} from '../src/host/source-ccswitch.js'
import {
  patchUsageConfig,
  readUsageConfigFile,
  writeUsageConfigFile,
} from '../src/host/usage-config-store.js'
import {
  parseDeepSeekAccountBalance,
  readHttpUsage,
  sourceDeepSeek,
  sourceKimi,
  sourceMiniMax,
  sourceOpenCode,
  sourceRouterHub,
  sourceSub2Api,
  sourceZai,
} from '../src/host/usage-sources.js'
import {
  createIlluminatingHostUsage,
  registerUsageTransport,
} from '../src/host/index.js'

describe('standalone Host usage subsystem (config, sources, sandboxes, RPC)', () => {
  const now = Date.UTC(2026, 11, 26, 12, 0, 0)

  it('persists usage-config.json atomically and recovers cleanly from malformed JSON', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-is-ucfg-'))
    const filePath = path.join(dir, 'state', 'usage-config.json')
    try {
      const def = readUsageConfigFile(filePath)
      assert.equal(def.enabled, true)
      assert.equal(def.display.showRemaining, true)

      const patched = patchUsageConfig(def, {
        refresh: { intervalMinutes: 10 },
        providers: { 'local-claude-code': { mode: 'api', sourceId: 'ccswitch', ccswitchProviderId: '@current' } },
      })
      writeUsageConfigFile(filePath, patched)
      const reloaded = readUsageConfigFile(filePath)
      assert.equal(reloaded.refresh.intervalMinutes, 10)
      assert.equal(reloaded.providers['local-claude-code'].ccswitchProviderId, '@current')

      const cleared = patchUsageConfig(reloaded, { providers: { 'local-claude-code': null } })
      assert.equal(cleared.providers['local-claude-code'], undefined)

      fs.writeFileSync(filePath, '{not valid json', 'utf8')
      assert.equal(readUsageConfigFile(filePath).enabled, true)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('parses all HTTP source adapters cleanly (DeepSeek, OpenCode, Z.ai, Kimi, MiniMax, Sub2API, RouterHub)', async () => {
    const dsAcc = parseDeepSeekAccountBalance({
      status: 'ready',
      value: [{ currency: 'CNY', balance: 40 }],
      bonusWallets: [{ currency: 'CNY', balance: 7.9 }],
    })
    assert.equal(dsAcc.balances[0].amount, 47.9)
    assert.equal(dsAcc.balances[0].granted, 7.9)

    const dsApi = sourceDeepSeek.parse({ balance_infos: [{ currency: 'USD', total_balance: '0' }, { currency: 'CNY', total_balance: '23.45' }] }, 'api')
    assert.equal(dsApi.balances[0].currency, 'CNY')
    assert.equal(dsApi.balances[0].amount, 23.45)

    const oc = sourceOpenCode.parse({ usage: { rolling: { percent: 18, resetsAt: now + 3600000 }, weekly: { percent: 42 } } }, 'coding-plan')
    assert.equal(oc.windows.length, 2)
    assert.equal(oc.windows[0].id, '5h')

    const zai = sourceZai.parse({ data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, percentage: 35, nextResetTime: now + 7200000 }] } }, 'coding-plan')
    assert.equal(zai.windows[0].id, '5h')
    assert.equal(zai.windows[0].usedPercent, 35)

    const kimi = sourceKimi.parse({ usages: { limit_5h: { used_ratio: 0.25 }, limit_7d: { used_ratio: 0.5 } } }, 'coding-plan')
    assert.equal(kimi.windows[0].usedPercent, 25)
    assert.equal(kimi.windows[1].id, '7d')

    const mm = sourceMiniMax.parse({ model_remains: [{ model_name: 'general', current_interval_used_percent: '12%', remains_time: 1800 }] }, 'coding-plan', { now })
    assert.equal(mm.windows[0].usedPercent, 12)

    const s2a = sourceSub2Api.parse({ balance: 15.5, unit: 'USD', rate_limits: [{ window: '5h', used: 20, limit: 100 }] }, 'api')
    assert.equal(s2a.balances[0].amount, 15.5)
    assert.equal(s2a.windows[0].usedPercent, 20)

    const rh = sourceRouterHub.parse({ currency: 'USD', available_cents: 1367 }, 'api')
    assert.equal(rh.balances[0].amount, 13.67)

    // Verify mirror fallback when primary fails with network error
    const tried = []
    const reading = await readHttpUsage(
      { source: sourceZai, mode: 'coding-plan', apiKey: 'test-key' },
      {
        fetch: async (url) => {
          tried.push(url)
          if (tried.length === 1) throw new Error('ENETUNREACH')
          return { ok: true, status: 200, json: async () => ({ data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, percentage: 12 }] } }) }
        },
        now: () => now,
      },
    )
    assert.equal(tried.length, 2)
    assert.equal(reading.windows[0].usedPercent, 12)
  })

  it('hardens Antigravity CLI path/env checks and parses dual pools + fallback flag', async () => {
    assert.equal(isAllowedAgyExecutablePath('C:\\Users\\me\\bin\\agy.exe', 'win32'), true)
    assert.equal(isAllowedAgyExecutablePath('\\\\evil\\share\\agy.exe', 'win32'), false)
    assert.equal(isAllowedAgyExecutablePath('C:\\Windows\\System32\\cmd.exe', 'win32'), false)

    const env = buildAgyEnv({ PATH: '/usr/bin', GEMINI_API_KEY: 'secret', DSH_TOKEN: 'secret2', AGY_FOO: 'x', HOME: '/home/u' })
    assert.equal(env.PATH, '/usr/bin')
    assert.equal(env.GEMINI_API_KEY, undefined)
    assert.equal(env.DSH_TOKEN, undefined)
    assert.equal(env.AGY_FOO, undefined)

    const parsed = parseAntigravityUsage({
      data: {
        groups: [
          { name: 'Gemini', buckets: [{ id: 'gemini-5h', window: '5h', remaining_fraction: 0.972, reset_time: '2026-12-26T16:00:00Z' }] },
          { name: 'Claude / GPT', buckets: [{ id: '3p-5h', window: '5h', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' }] },
        ],
        credits: { balance: 250, currency: 'CREDITS' },
      },
    })
    assert.equal(parsed.windows[0].id, 'gemini-5h')
    assert.equal(parsed.windows[0].usedPercent, 2.8)
    assert.equal(parsed.windows[1].id, '3p-5h')
    assert.equal(parsed.windows[1].resetsAt, undefined)
    assert.equal(parsed.balances[0].label, 'AI Credits')

    const calls = []
    const fallbackReading = await readAntigravityUsage({
      agyPath: '/usr/local/bin/agy',
      platform: 'linux',
      isFile: () => true,
      exec: async (_exe, args) => {
        calls.push(args)
        if (calls.length === 1) return { code: 1, stdout: '', stderr: 'unknown command "usage"' }
        return { code: 0, stdout: JSON.stringify({ data: { groups: [{ name: 'Gemini', buckets: [{ id: 'gemini-5h', window: '5h', remaining_fraction: 0.5 }] }] } }), stderr: '' }
      },
    })
    assert.equal(calls.length, 2)
    assert.equal(fallbackReading.windows[0].usedPercent, 50)
  })

  it('hardens CCSwitch paths and executes usage_script safely inside node:vm sandbox', async () => {
    assert.equal(isSafeCcSwitchDbPath('C:\\Users\\me\\.cc-switch\\cc-switch.db'), true)
    assert.equal(isSafeCcSwitchDbPath('\\\\server\\share\\cc-switch.db'), false)
    assert.equal(isSafeCcSwitchDbPath('/etc/passwd'), false)

    const providers = [
      { id: 'p1', appType: 'claude', name: 'Relay Alpha', isCurrent: false, baseUrl: 'https://a.example.com', usageScript: { enabled: true, code: '', timeoutSeconds: 5 } },
      { id: 'p2', appType: 'claude', name: 'Relay Beta', isCurrent: true, baseUrl: 'https://b.example.com', usageScript: { enabled: true, code: '', timeoutSeconds: 5 } },
    ]
    assert.equal(matchCcSwitchProvider({ providers, ccswitchProviderId: '@current' }).id, 'p2')

    const norm = normalizeCcSwitchUsageData({ remaining: 14.2, used: 5.8, total: 20, unit: '$', planName: 'Starter' }, 'Relay Beta')
    assert.equal(norm.balances[0].amount, 14.2)
    assert.equal(norm.accountLabel, 'Relay Beta')

    const reading = await executeCcSwitchUsageScript({
      record: {
        id: 'p2',
        appType: 'claude',
        name: 'Relay Beta',
        isCurrent: true,
        baseUrl: 'https://b.example.com',
        apiKey: 'sk-super-secret',
        usageScript: {
          enabled: true,
          timeoutSeconds: 5,
          code: `({
            request: { url: '{{baseUrl}}/usage', method: 'GET', headers: { Authorization: 'Bearer {{apiKey}}' } },
            extractor: (res) => ({ remaining: res.left, used: res.used, total: res.total, unit: 'USD', planName: 'Pro' })
          })`,
        },
      },
      fetch: async (url, init) => {
        assert.equal(url, 'https://b.example.com/usage')
        assert.equal(init.headers.Authorization, 'Bearer sk-super-secret')
        return { ok: true, status: 200, json: async () => ({ left: 18, used: 2, total: 20 }) }
      },
    })
    assert.equal(reading.balances[0].amount, 18)

    // Rejects non-HTTPS external URLs and redacts secrets on error
    await assert.rejects(
      executeCcSwitchUsageScript({
        record: {
          id: 'p3',
          appType: 'claude',
          name: 'Bad',
          isCurrent: true,
          apiKey: 'sk-leak-check',
          usageScript: {
            enabled: true,
            timeoutSeconds: 5,
            code: `({ request: { url: 'http://evil.example.com/u' }, extractor: () => ({}) })`,
          },
        },
        fetch: async () => { throw new Error('should not fetch') },
      }),
      /only allows HTTPS/i,
    )
  })

  it('serves authenticated /api/illuminating-usage/* RPC and stops all fetches when disabled', async () => {
    const routes = new Map()
    const fakeConnection = {
      fetch: {
        register(def) {
          routes.set(def.path, def)
          return () => routes.delete(def.path)
        },
      },
    }
    let fetchCalls = 0
    const fakeCtx = new Proxy({
      get(key) {
        if (key === 'llm') return { listProviders: () => [{ id: 'deepseek-official' }] }
        if (key === 'credentials') {
          return {
            resolve: async (ref) => (ref === 'DEEPSEEK_API_KEY' ? { value: 'sk-live-test-secret', source: 'store' } : undefined),
            describe: async (ref) => (ref === 'DEEPSEEK_API_KEY' ? { configured: true, source: 'store' } : { configured: false }),
          }
        }
        return undefined
      },
      on: () => () => {},
      effect: (fn) => fn(),
      inject(deps, fn) {
        if (deps.includes('connection')) fn({ connection: fakeConnection, effect: (cb) => cb() })
      },
    }, {
      // Simulate Cordis 4 strict Proxy: accessing any uninjected service/mixin
      // (such as `ctx.interval` / `ctx.timeout` / `ctx.timer` / `ctx.connection`) throws!
      get(target, prop, receiver) {
        if (typeof prop === 'string' && !(prop in target)) {
          throw new Error('cannot get property "' + prop + '" without inject')
        }
        return Reflect.get(target, prop, receiver)
      },
    })

    const host = createIlluminatingHostUsage(fakeCtx, {
      persist: false,
      credentialFallback: false,
      ccswitch: false,
      antigravity: false,
      now: () => now,
      fetch: async () => {
        fetchCalls += 1
        return { ok: true, status: 200, json: async () => ({ balance_infos: [{ currency: 'CNY', total_balance: '99.50' }] }) }
      },
    })

    const invokeRoute = async (endpoint, payload) => {
      const def = routes.get('/api/illuminating-usage/' + endpoint)
      assert.ok(def, 'route registered: ' + endpoint)
      const req = new Request('http://127.0.0.1/api/illuminating-usage/' + endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId: 'rpc-1', method: 'illuminating-usage/' + endpoint, payload }),
      })
      const resp = await def.fetch(req)
      assert.equal(resp.status, 200)
      const body = await resp.json()
      assert.equal(body.type, 'server-response')
      assert.equal(body.rpcId, 'rpc-1')
      return body.result
    }

    try {
      const st1 = await invokeRoute('getState', { force: false })
      assert.equal(st1.ok, true)
      assert.equal(st1.value.snapshots['deepseek:api'].balances[0].amount, 99.5)
      assert.equal(fetchCalls, 1)

      const creds = await invokeRoute('describeCredentials', {})
      assert.equal(creds.ok, true)
      assert.equal(creds.value.credentials['deepseek:api'].configured, true)
      assert.equal(creds.value.credentials['deepseek:api'].source, 'store')
      // Secret value must never leak into credential report
      assert.equal(JSON.stringify(creds).includes('sk-live-test-secret'), false)

      // Disabling via saveConfig immediately stops background polling and skips fetches
      const saved = await invokeRoute('saveConfig', { patch: { enabled: false } })
      assert.equal(saved.ok, true)
      assert.equal(saved.value.enabled, false)

      const st2 = await invokeRoute('getState', { force: true })
      assert.equal(st2.ok, true)
      assert.equal(st2.value.enabled, false)
      assert.deepEqual(st2.value.snapshots, {})
      assert.equal(fetchCalls, 1)
    } finally {
      host.dispose()
    }
  })

  it('rejects malformed RPC envelopes with HTTP 400/415', async () => {
    const routes = new Map()
    const off = registerUsageTransport({
      fetch: { register(def) { routes.set(def.path, def); return () => routes.delete(def.path) } },
    }, async () => ({ ok: true, value: {} }))
    try {
      const def = routes.get('/api/illuminating-usage/getState')
      const badType = await def.fetch(new Request('http://127.0.0.1/api/illuminating-usage/getState', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' }))
      assert.equal(badType.status, 415)
      const badEnv = await def.fetch(new Request('http://127.0.0.1/api/illuminating-usage/getState', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'wrong' }) }))
      assert.equal(badEnv.status, 400)
    } finally {
      off()
    }
  })
})
