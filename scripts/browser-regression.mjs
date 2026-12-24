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
  assert.deepEqual(report.lifecycle.blurOps, [
    'addEventListener', 'addEventListener', 'removeEventListener', 'removeEventListener',
    'addEventListener', 'addEventListener', 'removeEventListener', 'removeEventListener',
  ])

  // Stage 3 dedicated browser regressions (smooth caret, uiSession projection +
  // sidechat isolation + 3 statsModes, Settings registration & disabled isolation,
  // Web/macOS surface geometry, and reduced-motion native caret fallback).
  const page3 = await browser.newPage({ viewport: { width: 1200, height: 820 }, offline: true })
  const stage3Errors = []
  page3.on('pageerror', (err) => stage3Errors.push(err.message))
  await page3.setContent(`<style>
    html,body{margin:0;height:100%}
    #c3{width:760px}
    .s_row,.s_trailing,.s_tools,.s_standardControls,[data-composer-dock]{display:flex;align-items:center}
    .s_row{justify-content:space-between;container-type:inline-size}
    .s_tools{width:140px} .s_label{white-space:nowrap}
    .s_editorWrap{position:relative}
    [data-composer-input]{font-size:14px;line-height:22px;padding:4px}
    [data-sidebar-right-panel="fullscreen"]{position:fixed}
  </style>
  <main data-slot="root"><div class="s_frame" data-rightbar-collapsed>
    <div id="c3" class="s_centerCol"><section data-phase="active">
      <div data-slot="conversation.header"><header class="s_header"></header></div>
      <div id="owner3" data-conversation-content data-conversation-variant="main" data-conversation-session="A"><div data-conversation-scroll id="chatScroll3">
        <div data-composer-seat><div class="s_composer" style="position:relative">
          <div id="card3" data-composer-card>
            <div data-input-scroll id="inputScroll3"><div class="s_editorWrap"><div id="editor3" data-composer-input contenteditable="true">hello world</div></div></div>
            <div id="row3" class="s_row"><div class="s_tools">Tools</div>
              <div class="s_trailing"><div class="s_standardControls">
                <div data-slot="conversation.input.model"><button id="model3">M<span> DeepSeek V4</span></button></div>
              </div></div>
            </div>
          </div>
          <div data-composer-dock id="dock3"><span data-slot="conversation.composer.dock">
            <span data-composer-stat="activity"><button id="actPill3" class="s_pill"><svg width="12" height="12"></svg><span class="s_label">1 轮 · 10.0 tok/s</span></button></span>
            <span data-composer-stat="usage"><button id="usePill3" class="s_pill"><svg width="12" height="12"></svg><span class="s_label">1.0M tok · 缓存命中 50%</span></button></span></span>
            <button><svg width="12" height="12"><circle class="s_fill"></circle></svg><span>20%</span></button>
          </div>
        </div></div>
      </div></div>
    </section></div>
    <div id="fsRight3" data-sidebar-right-panel="fullscreen" data-sidebar-right-open></div>
  </div></main>
  <aside data-sidechat><div data-conversation-content data-conversation-variant="main" data-conversation-session="A">
    <div data-composer-seat><div class="s_composer" style="position:relative">
      <div data-composer-card><div data-input-scroll></div>
        <div class="s_row"><div class="s_tools">T</div><div class="s_trailing"><div class="s_standardControls"><div data-slot="conversation.input.model"><button>M</button></div></div></div></div>
      </div>
      <div data-composer-dock id="sideDock3"><span data-slot="conversation.composer.dock">
        <span data-composer-stat="activity"><button id="sideAct3" class="s_pill"><svg width="12" height="12"></svg><span class="s_label">1 轮 · 15.0 tok/s</span></button></span>
      </span></div>
    </div></div>
  </div></aside>
  <div id="settingsPreview3" class="is-settings">Settings</div>`)

  await page3.evaluate(() => {
    window.__cleanups3 = []
    window.__slotsRegistered3 = []
    window.__frames3 = async (n = 6) => {
      for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r))
    }
    const mockReact = {
      createElement: (t, p, ...c) => ({ t, p: p || {}, c: c.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false) }),
      useSyncExternalStore: (_, g) => g(),
      useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
      useEffect: () => {},
    }
    const makeFace = (initial) => {
      let val = initial
      const subs = new Set()
      return {
        getSnapshot: () => val,
        subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn) },
        emit: (next) => { val = next; for (const fn of subs) fn() },
      }
    }
    window.__statsFace3 = makeFace({ decodeTokens: 554, decodeMs: 2000 })
    window.__usageFace3 = makeFace({ uncachedInputTokens: 2000000, cacheReadTokens: 78000000, cacheWriteTokens: 400000, outputTokens: 1900000 })
    const listeners = new Set()
    const current = {
      value: { key: 'A', keyedHooks: { projection: (k) => (k === 'sessionStats' ? window.__statsFace3 : k === 'tokenUsage' ? window.__usageFace3 : null) } },
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    }
    window.__bind3 = key => {
      current.value = { ...current.value, key }
      for (const fn of listeners) fn()
    }
    window.__ModuleLoader__ = {
      load(m) {
        window.__plugin3 = m.factory((id) => (id === 'react' ? mockReact : null))
      },
    }
    window.__start3 = () => window.__plugin3.apply({
      theme: { getTheme: () => ({ preference: 'dark' }), setTheme: () => {} },
      effect(fn) { window.__cleanups3.push(fn()) },
      inject(deps, fn) {
        const scope = {}
        if (deps.includes('uiSession')) scope.uiSession = { adapter: { current } }
        if (deps.includes('slots')) {
          scope.slots = {
            inject: (_name, cb) => cb(),
            register: (opts, comp) => {
              window.__slotsRegistered3.push(opts.name + ':' + opts.id)
              if (opts.name === 'settings.section') window.__settingsComp3 = comp
              return () => {}
            },
          }
        }
        const off = fn(scope)
        if (typeof off === 'function') window.__cleanups3.push(off)
      },
    })
    window.__stop3 = () => {
      for (const f of window.__cleanups3.splice(0).reverse()) if (typeof f === 'function') f()
    }
  })

  await page3.addScriptTag({ content: src })

  const stage3 = await page3.evaluate(async () => {
    window.__start3()
    await document.fonts.ready
    await window.__frames3(8)

    const collect = (node, pred, out = []) => {
      if (!node || typeof node !== 'object') return out
      if (pred(node)) out.push(node)
      if (Array.isArray(node.c)) for (const ch of node.c) collect(ch, pred, out)
      return out
    }
    const textOf = (node) => (typeof node === 'string' || typeof node === 'number')
      ? String(node)
      : (node && Array.isArray(node.c) ? node.c.map(textOf).join('') : '')
    const clickSettingsSeg = (label) => {
      const tree = window.__settingsComp3()
      const btn = collect(tree, (n) => n.p.className === 'is-settings__segBtn' && textOf(n).trim() === label)[0]
      btn.p.onClick()
    }
    const clickSettingsSwitch = (index) => {
      const tree = window.__settingsComp3()
      const sw = collect(tree, (n) => n.p.role === 'switch')[index]
      sw.p.onClick()
    }
    const clickSettingsSwatch = (index) => {
      const tree = window.__settingsComp3()
      const sw = collect(tree, (n) => n.p.className === 'is-settings__swatch')[index]
      sw.p.onClick()
    }

    // A. uiSession live projection on main dock + sidechat isolation
    const mainSpeedProj = actPill3.getAttribute('data-is-stat-text')
    const mainUsageProj = usePill3.getAttribute('data-is-stat-text')
    const sideSpeedDom = sideAct3.getAttribute('data-is-stat-text')
    const speed = () => actPill3.getAttribute('data-is-stat-text')
    const source = () => textOf(collect(window.__settingsComp3(), n => n.p.className === 'is-settings__metaVal').at(-1))
    // Rebinding with identical data, then reusing the same DOM node for another session.
    window.__bind3('B')
    const staleView = speed()
    owner3.dataset.conversationSession = 'B'
    await window.__frames3(3)
    const reusedView = speed()
    delete owner3.dataset.conversationSession
    await window.__frames3(3)
    const anonymousView = speed()
    owner3.dataset.conversationSession = 'A'
    window.__bind3('A')
    await window.__frames3(3)
    const stats = __statsFace3.getSnapshot()
    const usage = __usageFace3.getSnapshot()
    __usageFace3.emit({ cacheReadTokens: 999, uncachedInputTokens: 1 })
    const partialHit = usePill3.getAttribute('data-is-stat-text')
    __statsFace3.emit(undefined)
    const mixedSource = source()
    __usageFace3.emit(undefined)
    const emptySource = source()
    __statsFace3.emit(stats)
    __usageFace3.emit(usage)
    const liveSource = source()

    // Stream 20 projection updates in narrow compact state -> 0 compact attribute writes
    c3.style.width = '420px'
    await window.__frames3(6)
    const projCompactWrites = []
    const projObs = new MutationObserver((rs) => {
      for (const r of rs) if (r.attributeName === 'data-is-dock-compact') projCompactWrites.push(dock3.hasAttribute('data-is-dock-compact'))
    })
    projObs.observe(dock3, { attributes: true })
    for (let i = 0; i < 20; i++) {
      window.__statsFace3.emit({ decodeTokens: (200 + i) * 2, decodeMs: 2000 })
      await window.__frames3(1)
    }
    projObs.disconnect()
    const mainSpeedStreamed = actPill3.getAttribute('data-is-stat-text')

    // Switch statsMode via real Settings page buttons on wide row
    c3.style.width = '760px'
    await window.__frames3(6)
    clickSettingsSeg('仅图标')
    await window.__frames3(6)
    const iconsModeCompact = dock3.hasAttribute('data-is-dock-compact')
    const iconsModeModelCompact = row3.hasAttribute('data-is-model-compact')

    clickSettingsSeg('完整')
    await window.__frames3(6)
    const fullModeStrippedTextAttr = !actPill3.hasAttribute('data-is-stat-text')
    const fullSource = source()

    clickSettingsSeg('精简')
    await window.__frames3(6)
    const conciseRestored = actPill3.getAttribute('data-is-stat-text')

    // Verify bidirectional Settings -> .is-glow sync on glow preset click
    clickSettingsSwatch(2) // bamboo: 62, 158, 120
    await window.__frames3(3)
    const glowSyncedToQuickMenu = document.documentElement.style.getPropertyValue('--is-glow-rgb').trim() === '62, 158, 120' &&
      document.querySelector('.is-glow__opt[data-rgb="62, 158, 120"]')?.getAttribute('data-active') === 'true'

    // B. Smooth caret: focus -> horizontal glide -> IME fallback -> foreign caret yield -> recovery
    editor3.focus()
    const setPos = (offset) => {
      const r = document.createRange()
      r.setStart(editor3.firstChild, offset)
      r.collapse(true)
      const s = window.getSelection()
      s.removeAllRanges()
      s.addRange(r)
      document.dispatchEvent(new Event('selectionchange'))
    }
    setPos(2)
    await window.__frames3(4)
    const caretEl = document.querySelector('.is-caret')
    const caretOnInitial = Boolean(caretEl && caretEl.classList.contains('is-on') && editor3.hasAttribute('data-is-caret-active'))
    const x1 = caretEl ? new DOMMatrix(getComputedStyle(caretEl).transform).m41 : -1
    setPos(8)
    await window.__frames3(4)
    const x2 = caretEl ? new DOMMatrix(getComputedStyle(caretEl).transform).m41 : -1
    const caretGlided = x2 > x1 + 5 && !caretEl.classList.contains('is-jump')

    // IME composition restores native caret immediately
    editor3.setAttribute('data-composer-composing', '')
    editor3.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    await window.__frames3(3)
    const caretHiddenOnIme = !editor3.hasAttribute('data-is-caret-active')
    editor3.removeAttribute('data-composer-composing')
    editor3.dispatchEvent(new Event('compositionend', { bubbles: true }))
    await window.__frames3(3)

    // Foreign caret attribute yields ONLY smooth caret (skin stays standalone)
    card3.setAttribute('data-foreign-caret', '1')
    await window.__frames3(4)
    const caretYieldedOnForeign = !document.body.hasAttribute('data-is-smooth-caret') && document.body.getAttribute('data-is-mode') === 'standalone'
    card3.removeAttribute('data-foreign-caret')
    await window.__frames3(4)
    const caretRecovered = document.body.hasAttribute('data-is-smooth-caret')

    editor3.innerHTML = '<p><span contenteditable="false" data-composer-command="test">/test</span><span data-lexical-text> hello</span></p>'
    const paragraph = editor3.firstChild
    window.getSelection().collapse(paragraph, 2)
    await window.__frames3(4)
    const edge = document.createRange()
    const tail = paragraph.lastChild.firstChild
    edge.setStart(tail, tail.length)
    edge.collapse(true)
    const marker = document.querySelector('.is-caret')
    await Promise.all(marker.getAnimations().filter(a => a.transitionProperty === 'transform').map(a => a.finished))
    const delta = Math.abs(marker.getBoundingClientRect().left - edge.getBoundingClientRect().left)
    const restored = []
    for (const attr of ['data-composer-chip-selected', 'aria-disabled', 'data-composer-composing']) {
      editor3.setAttribute(attr, 'true')
      await Promise.resolve() // no keyup or selectionchange
      const hidden = !editor3.hasAttribute('data-is-caret-active') && !marker.classList.contains('is-on')
      editor3.removeAttribute(attr)
      await window.__frames3(3)
      restored.push(hidden && editor3.hasAttribute('data-is-caret-active'))
    }

    // C. Settings registration + More Settings link (DS-Bot shortcut menu) +
    // no band toggle in quick menu + portaled menu z-index above settings modal + Master disabled isolation
    const glowMenuEl = document.querySelector('.is-glow__menu')
    const noBandInQuickMenu = glowMenuEl.querySelector('.is-glow__band') === null
    const glowMenuPortaled = glowMenuEl.parentElement === document.body &&
      getComputedStyle(glowMenuEl).position === 'fixed' &&
      Number(getComputedStyle(glowMenuEl).zIndex) >= 1100

    // Simulate DS-Bot AccountLauncher + bt-account-menu ("设置 Ctrl + ,") -> bt-settings modal
    let settingsSectionClicked = false
    const launcherSlot = document.createElement('div')
    launcherSlot.setAttribute('data-slot', 'settings.launcher')
    const accBtn = document.createElement('button')
    accBtn.type = 'button'
    accBtn.setAttribute('aria-haspopup', 'menu')
    accBtn.setAttribute('aria-expanded', 'false')
    accBtn.addEventListener('click', () => {
      accBtn.setAttribute('aria-expanded', 'true')
      const accMenu = document.createElement('div')
      accMenu.className = 'bt-account-menu'
      accMenu.setAttribute('role', 'menu')
      const setItem = document.createElement('button')
      setItem.type = 'button'
      setItem.setAttribute('role', 'menuitem')
      setItem.innerHTML = '<span class="bt-menu-label">设置</span><span class="bt-menu-hint">Ctrl + ,</span>'
      setItem.addEventListener('click', () => {
        accMenu.remove()
        const modal = document.createElement('div')
        modal.setAttribute('data-shortcut-modal', 'settings')
        const navBtn = document.createElement('button')
        navBtn.type = 'button'
        navBtn.className = 'bt-settings-item'
        navBtn.innerHTML = '<span class="bt-settings-label">Illuminating Skin</span>'
        navBtn.addEventListener('click', () => { settingsSectionClicked = true })
        modal.appendChild(navBtn)
        document.body.appendChild(modal)
      })
      accMenu.appendChild(setItem)
      document.body.appendChild(accMenu)
    })
    launcherSlot.appendChild(accBtn)
    document.body.appendChild(launcherSlot)

    const moreBtn = document.querySelector('.is-glow__more')
    const moreBtnVisible = Boolean(moreBtn && !moreBtn.hidden)
    moreBtn.click()
    await window.__frames3(6)
    document.querySelector('[data-shortcut-modal="settings"]')?.remove()
    launcherSlot.remove()

    clickSettingsSwitch(0) // master enable OFF
    await window.__frames3(4)
    const disabledMode = document.body.getAttribute('data-is-mode')
    const disabledSource = source()
    const disabledCaret = collect(window.__settingsComp3(), n => n.p.className === 'is-settings__chip')[0].p['data-state']
    const disabledAttr = document.documentElement.hasAttribute('data-is-disabled')
    const glowHiddenWhenDisabled = getComputedStyle(document.querySelector('.is-glow')).display === 'none'
    const settingsStillStyledWhenDisabled = getComputedStyle(settingsPreview3).display === 'flex'
    clickSettingsSwitch(0) // master enable ON
    await window.__frames3(4)
    const reEnabledMode = document.body.getAttribute('data-is-mode')

    // D. Web / non-Windows surface geometry (no 40px fullscreen top strip, no 138px glow offset)
    document.documentElement.setAttribute('data-is-surface', 'web')
    await window.__frames3(2)
    const webFsTop = getComputedStyle(fsRight3).top
    const webGlowRight = getComputedStyle(document.querySelector('.is-glow')).right

    window.__stop3()
    return {
      slotsRegistered: window.__slotsRegistered3,
      staleView, reusedView, anonymousView, partialHit,
      mixedSource, emptySource, liveSource, fullSource, disabledSource, disabledCaret,
      delta, restored,
      mainSpeedProj,
      mainUsageProj,
      sideSpeedDom,
      projCompactWrites,
      mainSpeedStreamed,
      iconsModeCompact,
      iconsModeModelCompact,
      fullModeStrippedTextAttr,
      conciseRestored,
      glowSyncedToQuickMenu,
      caretOnInitial,
      caretGlided,
      caretHiddenOnIme,
      caretYieldedOnForeign,
      caretRecovered,
      noBandInQuickMenu,
      glowMenuPortaled,
      settingsSectionClicked,
      moreBtnVisible,
      disabledMode,
      disabledAttr,
      glowHiddenWhenDisabled,
      settingsStillStyledWhenDisabled,
      reEnabledMode,
      webFsTop,
      webGlowRight,
    }
  })

  // A DOM click bypasses hit testing. Drive the actual short-window menu,
  // including a delayed account portal alongside an unrelated settings row.
  await page3.setViewportSize({ width: 640, height: 320 })
  await page3.evaluate(async () => {
    document.documentElement.setAttribute('data-windows-titlebar', '')
    window.__savedBody = Array.from(document.body.childNodes)
    document.body.innerHTML = '<div class="bt-head"></div>' +
      '<div role="menu"><button id="wrong" role="menuitem">Settings</button></div>' +
      '<div data-slot="settings.launcher"><button class="bt-account" aria-haspopup="menu" aria-expanded="false">Account</button></div>'
    window.__hits = []
    document.getElementById('wrong').onclick = () => window.__hits.push('unrelated')
    const account = document.querySelector('.bt-account')
    account.onclick = () => {
      account.setAttribute('aria-expanded', 'true')
      setTimeout(() => {
        const menu = document.createElement('div')
        menu.className = 'bt-account-menu'
        menu.setAttribute('role', 'menu')
        menu.innerHTML = '<button role="menuitem"><span class="bt-menu-label">設定</span><kbd>Ctrl + ,</kbd></button>'
        menu.querySelector('button').onclick = () => {
          menu.remove()
          account.setAttribute('aria-expanded', 'false')
          const modal = document.createElement('div')
          modal.setAttribute('data-shortcut-modal', 'settings')
          modal.style.cssText = 'position:fixed;inset:40px 0 0;z-index:60'
          modal.innerHTML = '<nav><button>Illuminating Skin</button></nav>'
          modal.querySelector('button').onclick = () => window.__hits.push('skin')
          document.body.append(modal)
        }
        document.body.append(menu)
      }, 45)
    }
    window.__start3()
    await window.__frames3(4)
  })
  const trigger = page3.locator('.is-glow__trigger')
  const menu = page3.locator('.is-glow__menu')
  await trigger.click({ timeout: 3000 })
  await page3.waitForFunction(() => document.querySelector('.is-glow__menu').getAnimations().length === 0)
  const menuFits = await menu.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight &&
    el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === 'auto')
  assert.equal(menuFits, true, 'short-window menu must fit and allow scrolling')
  await page3.locator('.is-glow__more').click({ timeout: 3000 })
  await page3.waitForFunction(() => window.__hits.length > 0, null, { timeout: 3000 })
  const menuHits = await page3.evaluate(() => window.__hits)
  assert.deepEqual(menuHits, ['skin'], 'use only the newly opened account menu')
  await trigger.click({ timeout: 3000 })
  await page3.locator('.is-glow__opt').nth(1).click({ timeout: 3000 })
  const picked = await page3.evaluate(() => document.documentElement.style.getPropertyValue('--is-glow-rgb'))
  assert.equal(picked, '56, 148, 190', 'preset must be clickable above the DS-Bot mask')
  await page3.evaluate(() => {
    window.__stop3()
    document.body.replaceChildren(...window.__savedBody)
    document.documentElement.removeAttribute('data-windows-titlebar')
  })
  await page3.emulateMedia({ reducedMotion: 'reduce' })
  const stage3ReducedCaret = await page3.evaluate(async () => {
    window.__start3()
    await window.__frames3(4)
    const smoothAttr = document.body.hasAttribute('data-is-smooth-caret')
    window.__stop3()
    return smoothAttr
  })
  await page3.close()

  assert.deepEqual(stage3Errors, [], 'no uncaught Stage 3 page errors')
  assert.deepEqual(stage3.slotsRegistered, ['settings.section:illuminating-skin', 'settings.section.icon:illuminating-skin'])
  assert.equal(stage3.mainSpeedProj, '277 tok/s')
  assert.equal(stage3.mainUsageProj, '82.3M tok / 97%')
  assert.equal(stage3.sideSpeedDom, '15.0 tok/s', 'sidechat dock must stay isolated from main uiSession')
  assert.equal(stage3.staleView, '10.0 tok/s')
  assert.equal(stage3.reusedView, '277 tok/s')
  assert.equal(stage3.anonymousView, '10.0 tok/s')
  assert.equal(stage3.partialHit, '1K tok / 99.9%')
  assert.equal(stage3.liveSource, 'uiSession 实时投影')
  assert.equal(stage3.mixedSource, 'uiSession + DOM 回退')
  assert.equal(stage3.emptySource, 'DOM 回退')
  assert.equal(stage3.fullSource, '宿主原生显示')
  assert.equal(stage3.disabledSource, '已暂停')
  assert.equal(stage3.disabledCaret, 'paused')
  assert.ok(stage3.delta < 1, 'caret must match the text endpoint for paragraph selections, delta = ' + stage3.delta)
  assert.deepEqual(stage3.restored, [true, true, true], 'attribute-only editor transitions must restore native caret then resume')
  assert.deepEqual(stage3.projCompactWrites, [], 'streaming uiSession ticks must not toggle compact attribute')
  assert.equal(stage3.mainSpeedStreamed, '219 tok/s')
  assert.equal(stage3.iconsModeCompact, true)
  assert.equal(stage3.iconsModeModelCompact, false)
  assert.equal(stage3.fullModeStrippedTextAttr, true)
  assert.equal(stage3.conciseRestored, '219 tok/s')
  assert.equal(stage3.glowSyncedToQuickMenu, true, 'Settings swatch must sync live to .is-glow quick menu')
  assert.equal(stage3.caretOnInitial, true)
  assert.equal(stage3.caretGlided, true)
  assert.equal(stage3.caretHiddenOnIme, true)
  assert.equal(stage3.caretYieldedOnForeign, true)
  assert.equal(stage3.caretRecovered, true)
  assert.equal(stage3.noBandInQuickMenu, true, 'headerBand toggle must be removed from top quick menu')
  assert.equal(stage3.glowMenuPortaled, true, '.is-glow__menu must portal to body with z-index >= 1100 above Settings')
  assert.equal(stage3.settingsSectionClicked, true, 'More Settings must traverse DS-Bot account menu with shortcut hint into Illuminating Skin section')
  assert.equal(stage3.moreBtnVisible, true)
  assert.equal(stage3.disabledMode, 'disabled')
  assert.equal(stage3.disabledAttr, true)
  assert.equal(stage3.glowHiddenWhenDisabled, true)
  assert.equal(stage3.settingsStillStyledWhenDisabled, true)
  assert.equal(stage3.reEnabledMode, 'standalone')
  assert.equal(stage3.webFsTop, '8px')
  assert.equal(stage3.webGlowRight, '14px')
  assert.equal(stage3ReducedCaret, false, 'smooth caret must fall back to native under prefers-reduced-motion')

  if (process.env.SKIN_TEST_REPORT) {
    fs.writeFileSync(process.env.SKIN_TEST_REPORT, JSON.stringify({
      ...report, stage3, stage3ReducedCaret, pointer: { menuFits, menuHits, picked },
    }, null, 2))
  }
  console.log('[browser-regression] ALL CHECKS PASSED')
} finally {
  await browser.close()
}
