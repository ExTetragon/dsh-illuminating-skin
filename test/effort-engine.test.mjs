import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ES_MOTION_FAST,
  ES_MOTION_FULL,
  ES_MOTION_QUICK,
  ES_PARTICLES,
  ES_PARTICLE_COUNT,
  esBuildEffortChoices,
  esCarriedLevelIndex,
  esClaudeIntensityFor,
  esClaudeSpeedFor,
  esDetentTargetIndex,
  esEnergyForPct,
  esEnergyStopsFor,
  esFillBackgroundFor,
  esFillColorFor,
  esFilterModelGroups,
  esGlowPaletteFromRgb,
  esIndexFromPct,
  esIsAutoLevel,
  esIsClaudeModel,
  esIsOffLevel,
  esKnobOffsetOf,
  esMotionSettled,
  esMotionStep,
  esOrderModelProviders,
  esPaintClaudeDither,
  esPctFromIndex,
  esReleaseIndexFor,
  esResolveSliderTheme,
  esResolveTargetEffort,
  esSpeedFor,
  esStarCountFor,
  esStarDelayFor,
  esStarDurationFor,
  esValueColorFor,
} from '../src/runtime/effort-engine.js'

describe('effort-engine math, detents & braking physics', () => {
  it('maps single-level models to full pct=1 and empty lists to 0', () => {
    assert.equal(esPctFromIndex(0, 0), 0)
    assert.equal(esPctFromIndex(0, 1), 1)
    assert.equal(esPctFromIndex(0, 4), 0)
    assert.equal(esPctFromIndex(1, 4), 1 / 3)
    assert.equal(esPctFromIndex(3, 4), 1)
    assert.equal(esIndexFromPct(0.67, 4), 2)
    assert.equal(esIndexFromPct(0.95, 4), 3)
  })

  it('applies 1/3 forward and 2/3 backward hysteresis detent', () => {
    // 4 tiers: centers at 0, 1/3, 2/3, 1. Step = 1/3.
    // From idx 0, need >= 1/9 (~0.111) to advance to 1
    assert.equal(esDetentTargetIndex(0, 0.10, 4), 0)
    assert.equal(esDetentTargetIndex(0, 0.12, 4), 1)
    // From idx 1 (center 0.333), stay at 1 while > 2/9 (~0.222); retreat at <= 0.222
    assert.equal(esDetentTargetIndex(1, 0.24, 4), 1)
    assert.equal(esDetentTargetIndex(1, 0.21, 4), 0)
  })

  it('converges smoothly with zero overshoot in full, fast, and quick modes', () => {
    const m = { x: 0, v: 0, a: 0, target: 1 }
    let maxX = 0
    for (let i = 0; i < 120; i++) {
      esMotionStep(m, 1 / 60, ES_MOTION_FULL)
      if (m.x > maxX) maxX = m.x
    }
    assert.ok(esMotionSettled(m, ES_MOTION_FULL))
    assert.equal(m.x, 1)
    assert.ok(maxX <= 1.0001, 'must never overshoot target 1')

    const mf = { x: 0, v: 0, a: 0, target: 0.5 }
    for (let i = 0; i < 20; i++) esMotionStep(mf, 1 / 60, ES_MOTION_FAST)
    assert.ok(esMotionSettled(mf, ES_MOTION_FAST))
    assert.equal(mf.x, 0.5)

    const mq = { x: 0, v: 0, a: 0, target: 1 }
    esMotionStep(mq, 1 / 60, ES_MOTION_QUICK)
    assert.equal(mq.x, 1)
  })

  it('projects release index with velocity decay and formats knob offset CSS', () => {
    assert.equal(esReleaseIndexFor(0.42, 1.8, 0.01, 4), 2)
    assert.equal(esReleaseIndexFor(0.42, 1.8, 0.5, 4), 1)
    assert.equal(esKnobOffsetOf(0.5, 14), 'calc(14px + (100% - 28px) * 0.5)')
  })
})

describe('effort-engine DSH level rules, Auto separation & memory resolution', () => {
  const dsModel = {
    id: 'deepseek-r1',
    name: 'DeepSeek R1',
    reasoning: {
      defaultEffort: 'medium',
      efforts: [
        { id: 'off', name: 'Off' },
        { id: 'low', name: 'Low' },
        { id: 'medium', name: 'Medium' },
        { id: 'high', name: 'High' },
        { id: 'auto', name: 'Auto' },
      ],
    },
  }

  it('hides Off on DeepSeek routes by default unless showOff, default, or currently selected', () => {
    const hidden = esBuildEffortChoices(dsModel, 'deepseek-account', 'medium', false)
    assert.equal(hidden.hasReasoning, true)
    assert.equal(hidden.autoOption.id, 'auto')
    assert.deepEqual(hidden.manual.map((l) => l.id), ['low', 'medium', 'high'])

    const shownByPref = esBuildEffortChoices(dsModel, 'deepseek-account', 'medium', true)
    assert.deepEqual(shownByPref.manual.map((l) => l.id), ['off', 'low', 'medium', 'high'])

    const shownByCurrent = esBuildEffortChoices(dsModel, 'deepseek-official', 'off', false)
    assert.deepEqual(shownByCurrent.manual.map((l) => l.id), ['off', 'low', 'medium', 'high'])

    const thirdParty = esBuildEffortChoices(dsModel, 'opencode', 'medium', false)
    assert.deepEqual(thirdParty.manual.map((l) => l.id), ['off', 'low', 'medium', 'high'])
  })

  it('prepends provider-default choice when defaultEffort is undefined and marks auto-only models', () => {
    const m = {
      id: 'gpt-x',
      name: 'GPT-X',
      reasoning: {
        efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }],
      },
    }
    const built = esBuildEffortChoices(m, 'openai', undefined, false, '默认')
    assert.equal(built.manual[0].effort, undefined)
    assert.equal(built.manual[0].name, '默认')
    assert.equal(built.manual.length, 3)

    const autoOnlyModel = { id: 'm-auto', name: 'M Auto', reasoning: { defaultEffort: 'auto', efforts: [{ id: 'auto', name: 'Auto' }] } }
    const ao = esBuildEffortChoices(autoOnlyModel, 'other', 'auto', false)
    assert.equal(ao.autoOnly, true)
    assert.equal(ao.manual.length, 0)
    assert.equal(ao.autoOption.id, 'auto')

    const noReason = esBuildEffortChoices({ id: 'plain', name: 'Plain' }, 'other')
    assert.equal(noReason.hasReasoning, false)
  })

  it('carries effort across models without ever mapping a normal tier onto Off', () => {
    const target = [
      { id: 'off', effort: 'off', name: 'Off' },
      { id: 'minimal', effort: 'minimal', name: 'Minimal' },
      { id: 'high', effort: 'high', name: 'High' },
    ]
    // Exact id match
    assert.equal(esCarriedLevelIndex({ id: 'high', name: 'High', index: 2, count: 3 }, target), 2)
    // Relative fallback from low (pct 0 on 3-tier non-Off model) must skip Off -> Minimal (index 1)
    assert.equal(esCarriedLevelIndex({ id: 'low', name: 'Low', index: 0, count: 3 }, target), 1)
    // Off from previous model does not force positional match onto non-Off target
    assert.equal(esCarriedLevelIndex({ id: 'off', name: 'Off', index: 0, count: 4 }, [{ id: 'low', effort: 'low', name: 'Low' }, { id: 'high', effort: 'high', name: 'High' }]), -1)
  })

  it('resolves single-RPC target effort across per-model, carry, and default strategies', () => {
    const perModelMap = new Map([['opencode\u0000deepseek-r1', 'high']])
    assert.equal(
      esResolveTargetEffort({ memoryMode: 'per-model', providerId: 'opencode', model: dsModel, perModelMap }),
      'high',
    )
    assert.equal(
      esResolveTargetEffort({ memoryMode: 'default', providerId: 'opencode', model: dsModel, perModelMap }),
      'medium',
    )
    assert.equal(
      esResolveTargetEffort({
        memoryMode: 'carry',
        providerId: 'opencode',
        model: dsModel,
        previousEffort: { id: 'max', name: 'Max', index: 2, count: 3 },
      }),
      'high',
    )
  })
})

describe('effort-engine starfield, tri-theme colors & Claude dither', () => {
  it('builds 22 deterministic well-spaced golden-ratio particles with fixed durations', () => {
    assert.equal(ES_PARTICLES.length, ES_PARTICLE_COUNT)
    for (const p of ES_PARTICLES) {
      assert.ok(p.y >= 8 && p.y <= 92)
      assert.ok(p.brightness >= 0.5 && p.brightness <= 1)
      const dur = esStarDurationFor(p.id)
      assert.ok(dur >= 1.8 && dur <= 2.2)
      assert.ok(esStarDelayFor(p.id, dur) <= 0)
    }
  })

  it('starts energy at tier 1 when tier 0 is Off or Default, and supports codex/claude/glow themes', () => {
    const fourWithOff = [{ id: 'off', name: 'Off' }, { id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }]
    const stops = esEnergyStopsFor(fourWithOff)
    assert.equal(stops.hasNeutralFirst, true)
    assert.ok(Math.abs(stops.start - 1 / 3) < 1e-6)
    assert.equal(esEnergyForPct(0, stops.start), 0)
    assert.equal(esEnergyForPct(1 / 3, stops.start), 0)
    assert.equal(esEnergyForPct(1, stops.start), 1)
    assert.equal(esStarCountFor(1, stops.start), 22)
    assert.ok(esSpeedFor(0, stops.start) >= 0.55)
    assert.equal(esSpeedFor(1, stops.start), 2)
    assert.equal(esClaudeIntensityFor(0, stops.start), 0)
    assert.equal(esClaudeIntensityFor(1, stops.start), 1)
    assert.equal(esClaudeSpeedFor(1, stops.start), 1)

    assert.equal(esIsClaudeModel('claude-opus-4-6'), true)
    assert.equal(esResolveSliderTheme('auto', 'claude-sonnet'), 'claude')
    assert.equal(esResolveSliderTheme('auto', 'deepseek-r1'), 'codex')
    assert.equal(esResolveSliderTheme('glow', 'claude-sonnet'), 'glow')
    assert.equal(esResolveSliderTheme('codex', 'claude-sonnet'), 'codex')

    const pal = esGlowPaletteFromRgb('72, 100, 193')
    assert.match(pal.startHex, /^#[0-9a-f]{6}$/)
    assert.match(esFillColorFor(0.8, 0, 0.5, 'glow', '72, 100, 193'), /^#[0-9a-f]{6}$/)
    assert.ok(esFillBackgroundFor(1, 0, 0.5, 'codex').startsWith('linear-gradient'))
    assert.ok(esFillBackgroundFor(1, 0, 0.5, 'glow', '72, 100, 193').startsWith('linear-gradient'))

    // Off / Auto / single-tier never force text color
    assert.equal(esValueColorFor({ id: 'off', name: 'Off' }, 0, 4, false, true, 'codex'), '')
    assert.equal(esValueColorFor({ id: 'auto', name: 'Auto' }, 0, 4, false, false, 'codex'), '')
    assert.equal(esValueColorFor({ id: 'high', name: 'High' }, 0, 1, true, false, 'codex'), '')
    assert.equal(esValueColorFor({ id: 'high', name: 'High' }, 2, 3, true, false, 'codex', '', true), '#8b5cf6')
    assert.equal(esValueColorFor({ id: 'high', name: 'High' }, 2, 3, true, false, 'claude', '', true), '#c4b5fd')
    assert.match(esValueColorFor({ id: 'high', name: 'High' }, 2, 3, true, false, 'glow', '72, 100, 193', true), /^#[0-9a-f]{6}$/)
    assert.equal(esIsOffLevel('关闭'), true)
    assert.equal(esIsAutoLevel('自动'), true)
  })

  it('paints Claude dither onto a mock 2D context without throwing', () => {
    let rectCalls = 0
    let fillCalls = 0
    const mockCtx = {
      globalAlpha: 1,
      fillStyle: '',
      clearRect() {},
      createLinearGradient() { return { addColorStop() {} } },
      fillRect() { rectCalls++ },
      beginPath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      closePath() {},
      fill() { fillCalls++ },
    }
    esPaintClaudeDither(mockCtx, 220, 28, true, 1, 0.5, 0.8)
    assert.ok(rectCalls > 10)
    const darkRects = rectCalls
    esPaintClaudeDither(mockCtx, 220, 28, false, 0.6, 0.5, 0.6)
    assert.ok(rectCalls > darkRects + 5)
  })
})

describe('effort-engine provider ordering & search', () => {
  it('orders DeepSeek providers first and filters via prefix-prioritized ordered subsequence', () => {
    const groups = [
      { id: 'opencode', name: 'OpenCode', models: [{ id: 'claude-opus-4-6', name: 'Claude Opus 4.6' }, { id: 'gpt-6', name: 'GPT-6.2-Sol' }] },
      { id: 'deepseek-official', name: 'DeepSeek API', models: [{ id: 'ds-chat', name: 'DeepSeek Chat' }] },
      { id: 'deepseek-account', name: 'DeepSeek Account', models: [{ id: 'ds-v41', name: 'DeepSeek V4.1 Flash' }] },
    ]
    assert.deepEqual(esOrderModelProviders(groups).map((g) => g.id), ['deepseek-account', 'deepseek-official', 'opencode'])

    const filtered = esFilterModelGroups(groups, 'co46')
    assert.equal(filtered.length, 1)
    assert.equal(filtered[0].models[0].id, 'claude-opus-4-6')
  })
})
