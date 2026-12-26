import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  hsBuildHeatmap,
  hsComputeView,
  hsDayKey,
  hsFoldSession,
  hsFormatCompact,
  hsFormatInt,
  hsMergeSessionDays,
  hsNiceAxisMax,
  hsPickBook,
  hsSummarizeDays,
} from '../src/shared/home-stats-core.js'
import {
  createHomeStatsCollector,
  hsDecodeSessionDir,
  hsEncodeSessionDir,
} from '../src/host/home-stats.js'
import { createIlluminatingHostUsage } from '../src/host/index.js'

function makeTs(y, m, d, hour) {
  return new Date(y, m - 1, d, hour, 15, 0, 0).getTime()
}

describe('home-stats-core folding, window slicing & formatting', () => {
  it('folds session events with turn/step replacement, retries, and inherited seed reset', () => {
    const events = [
      { seq: 0, type: 'assistant/message', time: makeTs(2026, 12, 10, 9), data: { turn: 1, step: 1, usage: { inputTokens: 1000, outputTokens: 200 }, message: { source: { model: 'old-model' } } } },
      // Inherited seed wipes prior prefix
      { seq: 1, type: 'session/end-seed', time: makeTs(2026, 12, 11, 10), data: { inherited: true } },
      // First attempt replaced by final message on same turn/step
      { seq: 2, type: 'assistant/attempt', time: makeTs(2026, 12, 20, 14), data: { turn: 2, step: 1, stream: [{ type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 100, outputTokens: 50 } } }], message: { source: { model: 'deepseek-chat' } } } },
      { seq: 3, type: 'assistant/message', time: makeTs(2026, 12, 20, 14), data: { turn: 2, step: 1, usage: { inputTokens: 300, outputTokens: 150, cacheReadTokens: 50 }, message: { source: { model: 'deepseek-chat' } } } },
      // Retry resets cursor.last so next attempt adds rather than replaces
      { seq: 4, type: 'llm/retry-started', time: makeTs(2026, 12, 20, 14), data: { turn: 2, step: 1 } },
      { seq: 5, type: 'assistant/message', time: makeTs(2026, 12, 20, 14), data: { turn: 2, step: 1, usage: { inputTokens: 200, outputTokens: 100 }, message: { source: { model: 'deepseek-reasoner' } } } },
    ]
    const folded = hsFoldSession(events)
    assert.equal(folded.days.size, 1)
    const day = folded.days.get('2026-12-20')
    assert.equal(day.input, 500)
    assert.equal(day.output, 250)
    assert.equal(day.cacheRead, 50)
    assert.equal(day.calls, 2)
    assert.equal(folded.hours[14], 2)
    assert.equal(day.models.get('deepseek-chat').input, 300)
    assert.equal(day.models.get('deepseek-reasoner').input, 200)
  })

  it('deduplicates multi-day sessions and recomputes KPIs, peak hour, heatmap, and model days per range', () => {
    const nowMs = makeTs(2026, 12, 26, 12)
    const s1 = hsFoldSession([
      { seq: 0, type: 'assistant/message', time: makeTs(2026, 11, 1, 9), data: { turn: 1, step: 1, usage: { inputTokens: 50_000, outputTokens: 10_000 }, message: { source: { model: 'model-old' } } } },
      { seq: 1, type: 'assistant/message', time: makeTs(2026, 12, 24, 22), data: { turn: 2, step: 1, usage: { inputTokens: 20_000, outputTokens: 5_000 }, message: { source: { model: 'deepseek-flash' } } } },
      { seq: 2, type: 'assistant/message', time: makeTs(2026, 12, 25, 22), data: { turn: 3, step: 1, usage: { inputTokens: 30_000, outputTokens: 5_000 }, message: { source: { model: 'deepseek-flash' } } } },
    ])
    const s2 = hsFoldSession([
      { seq: 0, type: 'assistant/message', time: makeTs(2026, 12, 25, 11), data: { turn: 1, step: 1, usage: { inputTokens: 10_000, outputTokens: 2_000 }, message: { source: { model: 'claude-sonnet' } } } },
    ])
    const sessions = new Map([['s1', s1], ['s2', s2]])
    const merged = hsMergeSessionDays(sessions)
    const allHours = new Array(24).fill(0)
    for (const d of merged.values()) for (let h = 0; h < 24; h += 1) allHours[h] += d.hours[h]
    const summary = hsSummarizeDays(merged, 2, 'local', allHours)

    const allView = hsComputeView(summary, null, 'all', nowMs, 0.3)
    assert.equal(allView.known, true)
    assert.equal(allView.sessions, 2)
    assert.equal(allView.calls, 4)
    assert.equal(allView.activeDays, 3)
    assert.equal(allView.tokens, 132_000)
    assert.equal(allView.peakHour, 22)
    assert.equal(allView.topModel, 'deepseek-flash')
    assert.ok(allView.book !== null && allView.book.count >= 1)

    const view7d = hsComputeView(summary, null, '7d', nowMs, 0.3)
    // s1 spanned Dec 24 & Dec 25 — must still count as 1 session (+ s2 = 2)
    assert.equal(view7d.sessions, 2)
    assert.equal(view7d.activeDays, 2)
    assert.equal(view7d.tokens, 72_000)
    assert.equal(view7d.peakHour, 22)
    assert.equal(view7d.topModel, 'deepseek-flash')
    assert.equal(view7d.modelDays.length, 2)

    const heat = hsBuildHeatmap(summary.days, nowMs)
    assert.ok(heat.cells.length >= 26 * 7 - 6)
    const dec25 = heat.cells.find((c) => c.date === '2026-12-25')
    assert.ok(dec25 && dec25.level >= 1 && dec25.level <= 4)
  })

  it('formats compact tokens, integer counts, axis ticks, and book picks cleanly', () => {
    assert.equal(hsFormatCompact(0), '0')
    assert.equal(hsFormatCompact(850), '850')
    assert.equal(hsFormatCompact(12_400), '12.4K')
    assert.equal(hsFormatCompact(2_100_000_000), '2.1B')
    assert.equal(hsFormatInt(14540), '14,540')
    assert.equal(hsNiceAxisMax(37), 50)
    assert.equal(hsNiceAxisMax(210), 250)
    assert.equal(hsDayKey(makeTs(2026, 3, 5, 8)), '2026-03-05')
    assert.equal(hsPickBook(500, 0.5), null)
    assert.ok(hsPickBook(250_000, 0.9) !== null)
  })
})

describe('home-stats Host collector, cache & RPC integration', () => {
  it('round-trips session dir encoding/decoding and folds sessions with scope filtering + disk cache', async () => {
    assert.equal(hsDecodeSessionDir(hsEncodeSessionDir('sess:abc/1~x')), 'sess:abc/1~x')
    assert.equal(hsDecodeSessionDir(hsEncodeSessionDir('..')), '..')

    const tempHome = mkdtempSync(join(tmpdir(), 'is-home-stats-'))
    try {
      const projDir = join(tempHome, 'sessions', 'proj-a')
      const makeLog = (id) => {
        const dir = join(projDir, hsEncodeSessionDir(id))
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'session.jsonl'), '{"stub":1}\n', 'utf8')
      }
      makeLog('s-active')
      makeLog('s-archived')
      makeLog('s-subagent')

      let observeCalls = 0
      const eventMap = {
        's-active': [
          { seq: 0, type: 'assistant/message', time: makeTs(2026, 12, 25, 10), data: { turn: 1, step: 1, usage: { inputTokens: 10_000, outputTokens: 2_000 }, message: { source: { model: 'deepseek-flash' } } } },
        ],
        's-archived': [
          { seq: 0, type: 'assistant/message', time: makeTs(2026, 12, 24, 18), data: { turn: 1, step: 1, usage: { inputTokens: 30_000, outputTokens: 5_000 }, message: { source: { model: 'deepseek-reasoner' } } } },
        ],
        's-subagent': [
          { seq: 0, type: 'assistant/message', time: makeTs(2026, 12, 25, 11), data: { turn: 1, step: 1, usage: { inputTokens: 99_000, outputTokens: 1_000 }, message: { source: { model: 'sub-model' } } } },
        ],
      }

      const services = new Map([
        ['dshHomePath', () => tempHome],
        ['sessionPersistence', {
          async list() {
            return [
              { header: { id: 's-active', origin: 'user' } },
              { header: { id: 's-archived', origin: 'user' } },
              { header: { id: 's-subagent', origin: 'subagent' } },
            ]
          },
        }],
        ['workspaceRegistry', {
          archivedSessionIds: ['s-archived'],
          list: () => [{ id: 'ws-1', sessionIds: ['s-active'] }],
        }],
        ['sessionQuery', {
          async observeSession(id) {
            observeCalls += 1
            return { events: eventMap[id] ?? [], dispose() {} }
          },
        }],
      ])
      // Strict proxy simulating Cordis 4 (throws on direct ctx.timer access)
      const ctx = new Proxy(
        {
          get: (k) => services.get(k),
          on: () => () => {},
          effect: (fn) => { fn() },
          inject: () => {},
        },
        {
          get(target, prop) {
            if (prop === 'timer' || prop === 'interval') {
              throw new Error(`cannot get property "${String(prop)}" without inject`)
            }
            return target[prop]
          },
        },
      )

      const collector = createHomeStatsCollector(ctx, { readUsername: () => 'ExTetragon' })
      const activeRes = await collector.getStats('active', '', { force: true })
      assert.equal(activeRes.username, 'ExTetragon')
      assert.equal(activeRes.computing, false)
      assert.equal(activeRes.value.totals.sessions, 1)
      assert.equal(activeRes.value.totals.input, 10_000)
      assert.equal(activeRes.value.models[0].id, 'deepseek-flash')
      // Subagent must be excluded; archived session is still folded once into cache
      assert.equal(observeCalls, 2)

      // Second collector reuses persisted disk cache with zero re-reads
      const collector2 = createHomeStatsCollector(ctx, { readUsername: () => 'ExTetragon' })
      const allRes = await collector2.getStats('all', '', { force: true })
      assert.equal(observeCalls, 2)
      assert.equal(allRes.value.totals.sessions, 2)
      assert.equal(allRes.value.totals.input, 40_000)

      // Verify RPC dispatch on Host index works even when usage monitor is disabled
      const host = createIlluminatingHostUsage(ctx, {
        configPath: join(tempHome, 'state', 'illuminating-skin', 'usage-config.json'),
        initialConfig: { enabled: false },
        persist: false,
        homeStats: { readUsername: () => 'ExTetragon' },
      })
      const rpcRes = await host.rpcHandler('getHomeStats', { scope: 'workspace', workspaceId: 'ws-1', force: true })
      assert.equal(rpcRes.ok, true)
      assert.equal(rpcRes.value.username, 'ExTetragon')
      assert.equal(rpcRes.value.value.totals.sessions, 1)
      host.dispose()
      collector.dispose()
      collector2.dispose()
    } finally {
      rmSync(tempHome, { recursive: true, force: true })
    }
  })
})
