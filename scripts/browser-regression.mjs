#!/usr/bin/env node
// Offline Chromium browser regression suite for dsh-illuminating-skin.
// Verifies real CSSOM, compact-state writes, 60-frame idle mic safety, lifecycle/yield/unmount,
// AppFrame rightbar isolation, DS-Bot panel states, weight-map CSSOM edits, i18n, and a11y.
// Usage: PLAYWRIGHT_PACKAGE=<path> node scripts/browser-regression.mjs [path/to/lib/client.js]

import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const require = createRequire(import.meta.url)

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_PACKAGE,
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'GeminiBridge', 'install', 'venv', 'Lib', 'site-packages', 'playwright', 'driver', 'package')
      : null,
    'playwright',
  ].filter(Boolean)
  for (const cand of candidates) {
    try { return require(cand) } catch (_) { /* try next */ }
  }
  throw new Error('Playwright not found. Set PLAYWRIGHT_PACKAGE to a local playwright package path.')
}

const clientPath = path.resolve(process.argv[2] || path.join(ROOT, 'lib', 'client.js'))
const src = fs.readFileSync(clientPath, 'utf8')
const { chromium } = loadPlaywright()

const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 820 }, offline: true })
  const pageErrors = []
  page.on('pageerror', (err) => pageErrors.push(err.message))

  await page.setContent(`<style>
    html,body{margin:0;height:100%}
    :root{--ds-transition-duration-slow:240ms;--ds-ease-in-out:cubic-bezier(.4,0,.2,1);--dsh-sidebar-height:0px}
    #frame{display:flex;flex-direction:column;height:820px}
    #c{width:760px;flex:1;min-height:0;display:flex;flex-direction:column}
    #nativeBottom{flex:none}
    #inspector{height:205px}
    #model{max-width:300px;white-space:nowrap;overflow:hidden}
    #card [data-input-scroll]{height:38px}
    #card .s_tools{height:32px}
    .s_mainPanel{display:flex;flex-direction:column;flex:1;min-width:0;min-height:0}
    [data-dsh-center-col]{margin-bottom:var(--dsh-sidebar-height,0px);transition:margin-bottom var(--ds-transition-duration-slow) var(--ds-ease-in-out)}
    body[data-dsh-sidebar-dragging] [data-dsh-center-col]{transition:none}
    .s_row,.s_trailing,.s_tools,.s_standardControls,[data-composer-dock]{display:flex;align-items:center}
    .s_row{justify-content:space-between;container-type:inline-size}
    .s_tools{width:140px} .s_label{white-space:nowrap}
    [data-slot="conversation.input.model"]>button>span{display:var(--dsh-composer-model-text-display,inline)}
    [data-composer-dock]{font-size:13px}
    .bt-panel{transition:width 280ms ease}
    [data-dsh-bottom-panel]{position:fixed;left:0;width:760px;bottom:0;height:240px;transition:transform 240ms var(--ds-ease-in-out),height 240ms var(--ds-ease-in-out),visibility 0s linear 240ms}
    [data-dsh-bottom-panel][data-dragging]{transition:none}
  </style>
  <main data-slot="root"><div id="frame" class="s_frame" data-rightbar-collapsed>
    <div id="c" class="s_centerCol"><div id="mainPanel" class="s_mainPanel" data-dsh-center-col><section id="phase" data-phase="active">
      <div data-slot="conversation.header"><header class="s_header">
        <div class="s_tabs"><div data-conversation-tabs><button role="tab" aria-selected="true">Chat</button></div></div>
      </header></div>
      <div data-conversation-content data-conversation-variant="main"><div data-conversation-scroll>
        <div id="flow" data-chat-flow><span id="msg">x</span></div>
        <div id="seat" style="display:flex;flex-direction:column" data-composer-seat><div class="s_composer" style="position:relative">
          <div id="card" data-composer-card><div data-input-scroll></div>
            <div id="row" class="s_row"><div class="s_tools">Tools</div>
              <div class="s_trailing"><div class="s_standardControls">
                <div data-slot="conversation.input.right" id="rightExtra"><span style="display:inline-block;width:60px">Extra</span></div>
                <div data-slot="conversation.input.model"><button id="model">M<span id="modelLabel"> DeepSeek V4</span></button></div>
              </div>
              <div data-slot="conversation.input.activity"><div class="s_triggerAnchor"><button id="mic">rec</button></div></div>
              </div>
            </div>
          </div>
          <div data-composer-dock id="dock"><span data-slot="conversation.composer.dock">
            <span data-composer-stat="activity"><button id="actPill" class="s_pill"><svg width="12" height="12"></svg><span id="speed" class="s_label">4 轮 · 25.0 tok/s</span></button></span>
            <span data-composer-stat="usage"><button class="s_pill"><svg width="12" height="12"></svg><span id="usage" class="s_label">82.3M tok · 缓存命中 97%</span></button></span></span>
            <button><svg width="12" height="12"><circle class="s_fill"></circle></svg><span>45%</span></button>
          </div>
        </div></div>
      </div></div>
    </section></div></div>
    <div id="nativeBottom" data-shell-bottom><div data-slot="shell.bottom"><section id="inspector" data-inspector-panel hidden></section></div></div>
  </div></main>
  <div data-dsh-bottom-panel id="bottomPanel" class="kSH7qW_bottomPanel kSH7qW_bottomPanelHidden"></div>
  <div data-shortcut-modal="settings" id="settings"></div>`)

  await page.evaluate(() => {
    window.__blurOps = []
    window.__cleanups = []
    window.__errs = []
    for (const k of ['addEventListener', 'removeEventListener']) {
      const orig = window[k]
      window[k] = function (type, ...rest) {
        if (type === 'blur') window.__blurOps.push(k)
        return orig.call(this, type, ...rest)
      }
    }
    window.__frames = async (n = 6) => {
      for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r))
    }
    window.__ModuleLoader__ = { load(m) { window.__plugin = m.factory() } }
    window.__start = () => window.__plugin.apply({
      effect(fn) { try { window.__cleanups.push(fn()) } catch (e) { window.__errs.push(String(e)) } },
    })
    window.__stop = () => {
      for (const f of window.__cleanups.splice(0).reverse()) if (typeof f === 'function') f()
    }
  })

  await page.addScriptTag({ content: src })

  const report = await page.evaluate(async () => {
    window.__start()
    await document.fonts.ready
    await window.__frames(10)

    // 1. Wide -> Narrow -> Extra-Narrow -> Wide round-trip + model always rightmost
    const snapDock = () => ({
      dockCompact: dock.hasAttribute('data-is-dock-compact'),
      modelCompact: row.hasAttribute('data-is-model-compact'),
      dockLeftOfModel: dock.getBoundingClientRect().right <= model.getBoundingClientRect().left + 2,
      speed: actPill.getAttribute('data-is-stat-text'),
    })
    const wide = snapDock()
    c.style.width = '420px'; await window.__frames(8)
    const narrow = snapDock()
    c.style.width = '300px'; await window.__frames(8)
    const extraNarrow = snapDock()
    c.style.width = '760px'; await window.__frames(8)
    const backWide = snapDock()

    // The app can offer Stop alongside a disabled progress control.
    const trailing = row.querySelector('.s_trailing')
    const voice = trailing.querySelector('[data-slot="conversation.input.activity"]')
    const controls = trailing.querySelector('.s_standardControls')
    const tools = row.querySelector('.s_tools')
    const stop = document.createElement('button')
    const progress = document.createElement('button')
    stop.className = progress.className = 's_primary'
    progress.disabled = true
    progress.setAttribute('data-sending', '')
    progress.innerHTML = '<svg></svg>'
    let stops = 0
    stop.onclick = () => { stops++ }
    function checkStop() {
      const rect = stop.getBoundingClientRect()
      const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      target?.closest('button')?.click()
      return target?.closest('button') === stop && progress.getBoundingClientRect().width > 0
    }
    trailing.append(stop, progress)
    await window.__frames(4)
    const stopHit = checkStop()
    stop.remove(); progress.remove()
    const triggerHost = voice.firstElementChild
    const mic = triggerHost.querySelector('button')
    const actions = []
    mic.onclick = () => actions.push('start')
    card.querySelector('.is-mic').click()
    mic.disabled = true
    await window.__frames(3)
    const disabledMic = card.querySelector('.is-mic')
    const idleOps = []
    const idleWatcher = new MutationObserver((entries) => idleOps.push(...entries.map(e => e.attributeName)))
    idleWatcher.observe(disabledMic, {attributes:true})
    await window.__frames(60)
    idleWatcher.disconnect()
    const disabled = disabledMic.disabled
    const voiceStates = {}
    trailing.classList.add('s_trailingActive')
    controls.hidden = tools.hidden = true
    for (const state of ['requesting','recording','transcribing','feedback']) {
      voice.innerHTML = '<div data-voice-activity="' + state + '"><button>cancel</button>' +
        (state === 'recording' ? '<button>stop</button>' : '') + '</div>'
      voice.querySelector('div').lastElementChild.onclick = (e) => actions.push(e.target.textContent)
      await window.__frames(4)
      const proxy = card.querySelector('.is-mic')
      voiceStates[state] = !!proxy
      proxy?.click()
    }
    mic.disabled = false
    voice.replaceChildren(triggerHost)
    trailing.classList.remove('s_trailingActive')
    controls.hidden = tools.hidden = false
    await window.__frames(5)

    c.style.width = '260px'
    await window.__frames(8)
    const toolsRect = tools.getBoundingClientRect()
    const dockRect = dock.getBoundingClientRect()
    const stacked = {
      separate: dockRect.top >= toolsRect.bottom && dockRect.width > 0,
      aligned: dockRect.right <= model.getBoundingClientRect().left + 1,
      inside: dockRect.left >= card.getBoundingClientRect().left,
    }
    const original = modelLabel.textContent
    const longName = 'Long-model-name-'.repeat(12)
    modelLabel.firstChild.data = longName
    await window.__frames(6)
    c.style.width = '760px'
    await window.__frames(10)
    const fromCompact = model.getBoundingClientRect().width
    modelLabel.textContent = original; await window.__frames(6)
    modelLabel.textContent = longName; await window.__frames(6)
    const direct = model.getBoundingClientRect().width
    modelLabel.textContent = original; await window.__frames(6)
    const stackCleared = !card.hasAttribute('data-is-controls-stacked')
    c.style.width = '420px'
    await window.__frames(8)
    const writes = []
    const watcher = new MutationObserver(records => writes.push(...records.map(r => r.attributeName)))
    watcher.observe(dock, {attributes:true,attributeFilter:['data-is-dock-compact']})
    for (let i = 0; i < 20; i++) {
      speed.firstChild.data = '4 轮 · ' + (30+i) + '.0 tok/s'
      msg.append('z')
      await window.__frames(1)
    }
    await window.__frames(3)
    watcher.disconnect()
    const finalSpeed = actPill.getAttribute('data-is-stat-text')
    c.style.width = '760px'
    await window.__frames(8)

    // 2. AppFrame rightbar & hidden retained session isolation
    const marginBefore = getComputedStyle(phase).marginRight
    const retained = document.createElement('div')
    retained.hidden = true
    retained.innerHTML = '<div data-sidebar-right-session="old" data-sidebar-right-panel="push" data-sidebar-right-open></div>'
    document.body.append(retained); await window.__frames(4)
    const marginRetained = getComputedStyle(phase).marginRight
    retained.remove()
    frame.removeAttribute('data-rightbar-collapsed'); await window.__frames(4)
    const marginRightOpen = getComputedStyle(phase).marginRight
    frame.setAttribute('data-rightbar-fullscreen', ''); await window.__frames(4)
    const marginRightFullscreen = getComputedStyle(phase).marginRight
    frame.removeAttribute('data-rightbar-fullscreen')
    frame.setAttribute('data-rightbar-collapsed', ''); await window.__frames(4)

    // 2b. No drag markers during normal transitions. Match the peer's
    // order: change visibility, read the center rect, write the height.
    const push = height => document.documentElement.style.setProperty('--dsh-sidebar-height', height + 'px')
    const sample = () => {
      const rect = bottomPanel.getBoundingClientRect()
      const edge = c.getBoundingClientRect().bottom
      const before = getComputedStyle(c, '::before')
      if (before.content === 'none') throw new Error('Missing glass underlay')
      const glass = edge - parseFloat(before.bottom)
      // Bot paints the ring on ::before itself. Only measure generated boxes.
      const after = getComputedStyle(c, '::after')
      const ring = after.content === 'none' ? glass : edge - parseFloat(after.bottom)
      return {
        gap: rect.top - phase.getBoundingClientRect().bottom,
        glass: rect.top - glass, ring: rect.top - ring,
        nativeGap: nativeBottom.getBoundingClientRect().top - rect.bottom,
        outer: innerHeight - rect.bottom,
        bottom: glass,
      }
    }
    const animations = {}
    const animate = async (name, change) => {
      change()
      const start = performance.now()
      const samples = []
      do {
        await window.__frames(1)
        samples.push(sample())
      } while (performance.now() - start < 340)
      animations[name] = {
        min: Math.min(...samples.map(s => Math.min(s.gap, s.glass, s.ring))),
        moved: samples.some(s => s.bottom > 577 && s.bottom < 811),
        end: samples.at(-1),
      }
    }
    const setOpen = (open) => {
      bottomPanel.classList.toggle('kSH7qW_bottomPanelHidden', !open)
      if (open) mainPanel.getBoundingClientRect()
      push(open ? 240 : 0)
    }
    const bottomClosedAttr = document.body.hasAttribute('data-is-bottom-open')
    const bottomClosedUnderlay = getComputedStyle(c, '::before').bottom
    await animate('open', () => setOpen(true))
    const bottomOpenAttr = document.body.hasAttribute('data-is-bottom-open')
    const bottomOpenUnderlay = getComputedStyle(c, '::before').bottom
    const bottomOpenRing = getComputedStyle(c, '::after').bottom
    const bottomOpenPhaseMargin = getComputedStyle(phase).marginBottom
    const bottomLaneGap240 = Math.round(sample().gap)
    const bottomOuterGap = Math.round(sample().outer)
    document.body.setAttribute('data-dsh-sidebar-dragging', '')
    bottomPanel.setAttribute('data-dragging', '')
    bottomPanel.style.height = '300px'; push(300)
    await window.__frames(2)
    const bottomDragUnderlay = getComputedStyle(c, '::before').bottom
    const bottomLaneGap300 = Math.round(sample().gap)
    bottomPanel.style.height = '240px'; push(240)
    await window.__frames(2)
    bottomPanel.removeAttribute('data-dragging')
    document.body.removeAttribute('data-dsh-sidebar-dragging')
    await window.__frames(2)
    inspector.hidden = false
    await window.__frames(5)
    const both = sample()
    inspector.style.height = '369px'
    await window.__frames(5)
    const resized = sample()
    inspector.hidden = true
    await window.__frames(5)
    const hidden = sample()
    await animate('keyboard', () => { bottomPanel.style.bottom = '180px'; push(420) })
    await animate('keyboardDismiss', () => { bottomPanel.style.bottom = ''; push(240) })
    await animate('fullscreen', () => document.body.setAttribute('data-dsh-sidebar-fullscreen',''))
    await animate('restore', () => document.body.removeAttribute('data-dsh-sidebar-fullscreen'))
    await animate('close', () => setOpen(false))
    const bottomResetAttr = document.body.hasAttribute('data-is-bottom-open')
    const bottomResetUnderlay = getComputedStyle(c, '::before').bottom

    // 3. DS-Bot leftcol 4-state & .bt-panel open/leaving/overlay
    const btHead = document.createElement('div'); btHead.className = 'bt-head'
    document.querySelector('.s_header').appendChild(btHead)
    const btLeft = document.createElement('div'); btLeft.className = 'bt-leftcol'; btLeft.setAttribute('data-left', 'open')
    document.body.appendChild(btLeft); await window.__frames(6)
    trailing.append(stop, progress)
    await window.__frames(4)
    const botStopHit = checkStop()
    stop.remove(); progress.remove()
    await animate('botOpen', () => setOpen(true))
    await animate('botClose', () => setOpen(false))
    const botOpenLeft = getComputedStyle(phase).marginLeft
    btLeft.setAttribute('data-left', 'rail'); await window.__frames(6)
    const botRailLeft = getComputedStyle(phase).marginLeft
    const btPanel = document.createElement('aside'); btPanel.className = 'bt-panel'
    document.body.appendChild(btPanel); await window.__frames(6)
    const botPanelOpenRight = getComputedStyle(phase).marginRight
    btPanel.setAttribute('data-leaving', ''); await window.__frames(6)
    const botPanelLeavingRight = getComputedStyle(phase).marginRight
    btPanel.remove(); btLeft.remove(); btHead.remove(); await window.__frames(6)

    // 4. Live i18n switch
    const trigger = document.querySelector('.is-glow__trigger')
    const zhLabel = trigger.getAttribute('aria-label')
    document.documentElement.lang = 'en-US'; await window.__frames(4)
    const enLabel = trigger.getAttribute('aria-label')
    document.documentElement.lang = 'zh-CN'; await window.__frames(4)

    // 5. Weight map in-place CSSOM update + <title> ignored
    const sty = document.createElement('style'); sty.textContent = '.wtest{font-weight:700}'
    document.head.appendChild(sty); await window.__frames(4)
    const wBefore = document.getElementById('dsh-illuminating-skin-weights').textContent
    sty.sheet.cssRules[0].style.fontWeight = '600'
    const trig = document.createElement('style'); trig.textContent = '.noop{color:red}'
    document.head.appendChild(trig); await window.__frames(4)
    const wAfter = document.getElementById('dsh-illuminating-skin-weights').textContent
    sty.remove(); trig.remove()

    // 6. Yield (claude-style & external data-dsh-skin) & recovery + title restoration + unmount
    trigger.click(); await window.__frames(2)
    const menuOpenBeforeYield = !document.querySelector('.is-glow__menu').hidden
    inspector.hidden = false
    bottomPanel.style.bottom = '65px'
    push(305)
    await window.__frames(4)
    const tracked = document.body.hasAttribute('data-is-native-bottom') && document.body.style.getPropertyValue('--is-keyboard-inset') === '65px'
    document.documentElement.setAttribute('data-dsh-skin', 'other'); await window.__frames(4)
    const menuClosedOnYield = document.querySelector('.is-glow__menu').hidden
    const titleRestoredOnYield = !actPill.hasAttribute('title')
    const released = !document.body.hasAttribute('data-is-native-bottom') &&
      !document.body.style.getPropertyValue('--is-native-space') &&
      !document.body.style.getPropertyValue('--is-keyboard-inset')
    bottomPanel.style.bottom = ''
    inspector.hidden = true
    push(0)
    const modeOnExternalSkin = document.body.getAttribute('data-is-mode')
    document.documentElement.removeAttribute('data-dsh-skin'); await window.__frames(6)
    const modeAfterRecovery = document.body.getAttribute('data-is-mode')

    // 7. Hot-reload (2nd mount/unmount cycle) + blur listener symmetry
    window.__stop()
    window.__start(); await window.__frames(6)
    window.__stop()

    return {
      stopHit, botStopHit, stops,
      voice: { actions, disabled, idleOps, voiceStates },
      dock: { wide, narrow, extraNarrow, backWide, stacked, stackCleared, fromCompact, direct, writes, finalSpeed },
      rightbar: { marginBefore, marginRetained, marginRightOpen, marginRightFullscreen },
      bottom: {
        animations, both, resized, hidden,
        bottomClosedAttr,
        bottomClosedUnderlay,
        bottomOpenAttr,
        bottomOpenUnderlay,
        bottomOpenRing,
        bottomOpenPhaseMargin,
        bottomLaneGap240,
        bottomOuterGap,
        bottomDragUnderlay,
        bottomLaneGap300,
        bottomResetAttr,
        bottomResetUnderlay,
      },
      bot: { botOpenLeft, botRailLeft, botPanelOpenRight, botPanelLeavingRight },
      i18n: { zhLabel, enLabel },
      weights: { has650Before: wBefore.includes(':is(.wtest){font-weight:650}'), has550After: wAfter.includes(':is(.wtest){font-weight:550}') },
      lifecycle: { tracked, released, menuOpenBeforeYield, menuClosedOnYield, titleRestoredOnYield, modeOnExternalSkin, modeAfterRecovery, blurOps: window.__blurOps },
      errs: window.__errs,
    }
  })

  await page.emulateMedia({ reducedMotion: 'reduce' })
  report.reduced = await page.evaluate(async () => {
    window.__start()
    await window.__frames(4)
    bottomPanel.classList.remove('kSH7qW_bottomPanelHidden')
    document.documentElement.style.setProperty('--dsh-sidebar-height', '240px')
    await window.__frames(2)
    const gap = bottomPanel.getBoundingClientRect().top - phase.getBoundingClientRect().bottom
    const moving = [mainPanel, c, bottomPanel].some(el => el.getAnimations().some(a => a instanceof CSSTransition))
    const bottom = getComputedStyle(c, '::before').bottom
    window.__stop()
    return {gap, moving, bottom}
  })
  assert.deepEqual(report.reduced, {gap:8, moving:false, bottom:'244px'})
  if (process.env.SKIN_TEST_REPORT) fs.writeFileSync(process.env.SKIN_TEST_REPORT, JSON.stringify(report,null,2))
  assert.deepEqual(pageErrors, [], 'no uncaught page errors')
  assert.deepEqual(report.errs, [], 'no effect mount errors')
  assert.equal(report.stopHit, true, 'standalone stop is clickable during send')
  assert.equal(report.botStopHit, true, 'bot stop is clickable during send')
  assert.equal(report.stops, 2)
  assert.deepEqual(report.voice, {
    actions: ['start','stop'], disabled: true, idleOps: [],
    voiceStates: {requesting:false, recording:true, transcribing:false, feedback:false},
  })
  assert.deepEqual(report.dock.stacked, {separate:true, aligned:true, inside:true})
  assert.equal(report.dock.stackCleared, true)
  assert.equal(report.dock.direct, 300, 'trigger reaches its host max-width')
  assert.equal(report.dock.fromCompact, report.dock.direct, 'same model after resize')
  assert.deepEqual(report.dock.writes, [], 'streaming and speed changes must not probe width by unfolding')
  assert.equal(report.dock.finalSpeed, '49.0 tok/s')
  const {animations, both, resized, hidden} = report.bottom
  const lane = (value, name) => assert.ok(Math.abs(value - 8) < 1, name + ' gap=' + value)
  for (const [name, run] of Object.entries(animations)) {
    assert.ok(run.min >= -0.5, name + ' overlap=' + run.min)
    if (!['close','botClose','fullscreen'].includes(name)) lane(run.end.glass, name)
  }
  assert.ok(animations.open.moved && animations.botOpen.moved, 'exercise actual opening animations')
  assert.equal(animations.fullscreen.end.bottom, 812)
  for (const snap of [both, resized]) {
    lane(snap.gap,'content')
    lane(snap.glass,'glass')
    lane(snap.nativeGap,'inspector')
  }
  lane(hidden.outer,'hidden inspector')
  lane(hidden.glass,'released inspector')
  assert.equal(report.dock.wide.dockCompact, false)
  assert.equal(report.dock.narrow.dockCompact, true)
  assert.equal(report.dock.narrow.modelCompact, false)
  assert.equal(report.dock.extraNarrow.modelCompact, true)
  assert.equal(report.dock.backWide.dockCompact, false)
  assert.equal(report.dock.narrow.dockLeftOfModel, true)
  assert.equal(report.rightbar.marginBefore, '8px')
  assert.equal(report.rightbar.marginRetained, '8px', 'hidden retained rightbar must not narrow active card')
  assert.equal(report.rightbar.marginRightOpen, '4px')
  assert.equal(report.rightbar.marginRightFullscreen, '8px')
  assert.equal(report.bottom.bottomClosedAttr, false)
  assert.equal(report.bottom.bottomClosedUnderlay, '8px')
  assert.equal(report.bottom.bottomOpenAttr, true)
  assert.equal(report.bottom.bottomOpenUnderlay, '244px', 'centerCol::before bottom must lift by H + 4px')
  assert.equal(report.bottom.bottomOpenRing, '244px', 'centerCol::after ring bottom must lift by H + 4px')
  assert.equal(report.bottom.bottomOpenPhaseMargin, '4px')
  assert.equal(report.bottom.bottomLaneGap240, 8, 'gap between main card and bottom panel must be 8px (4px + 4px)')
  assert.equal(report.bottom.bottomOuterGap, 8, 'bottom panel outer margin must be 8px')
  assert.equal(report.bottom.bottomDragUnderlay, '304px', 'drag must track 1:1 with transition:none')
  assert.equal(report.bottom.bottomLaneGap300, 8, 'gap must remain 8px during drag')
  assert.equal(report.bottom.bottomResetAttr, false)
  assert.equal(report.bottom.bottomResetUnderlay, '8px')
  assert.equal(report.bot.botOpenLeft, '4px')
  assert.equal(report.bot.botRailLeft, '8px')
  assert.equal(report.bot.botPanelOpenRight, '4px')
  assert.equal(report.bot.botPanelLeavingRight, '8px')
  assert.equal(report.i18n.zhLabel, '外观')
  assert.equal(report.i18n.enLabel, 'Appearance')
  assert.equal(report.weights.has650Before, true)
  assert.equal(report.weights.has550After, true)
  assert.equal(report.lifecycle.tracked, true)
  assert.equal(report.lifecycle.released, true)
  assert.equal(report.lifecycle.menuOpenBeforeYield, true)
  assert.equal(report.lifecycle.menuClosedOnYield, true)
  assert.equal(report.lifecycle.titleRestoredOnYield, true)
  assert.equal(report.lifecycle.modeOnExternalSkin, 'yielded')
  assert.equal(report.lifecycle.modeAfterRecovery, 'standalone')
  assert.deepEqual(report.lifecycle.blurOps, ['addEventListener', 'removeEventListener', 'addEventListener', 'removeEventListener'])

  console.log('[browser-regression] ALL CHECKS PASSED')
} finally {
  await browser.close()
}
