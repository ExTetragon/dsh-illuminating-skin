// Composer dock stats + alignment (standalone, C1/C3b).
// Decouples stat text formatting from layout measurement:
// - Never toggles data-is-dock-compact off to probe width on a visible dock.
// - Preserves host ownership of data-model-compact; skin only writes its own
//   data-is-dock-compact / data-is-model-compact with hysteresis to avoid
//   threshold oscillation.
// - Strict READ -> COMPUTE -> DIFF-WRITE phases eliminate forced reflows.
// - Prefers live uiSession projections on the main conversation dock with
//   transparent DOM regex fallback and user-selectable statsMode (concise/icons/full).
import { DISABLED_ATTR } from './constants.js'
import { NATIVE_COMPOSER_KEY, STATS_MODE_KEY, prefs } from './prefs.js'

export const DOCK_HYSTERESIS_PX = 14

function mainConversationFor(dock) {
  if (!dock || typeof dock.closest !== 'function' || dock.closest('[data-sidechat]')) return null
  const owner = dock.closest('[data-conversation-content],[data-conversation-variant],[data-conversation-session]')
  return owner?.getAttribute('data-conversation-variant') === 'main' ? owner : null
}

export function isMainConversationDock(dock) {
  return mainConversationFor(dock) !== null
}

export function formatActivityStat(raw) {
  const text = (raw || '').replace(/\s+/g, ' ').trim()
  const speed = text.match(/\d[\d.,]*\s*tok\/s/i)
  return speed !== null ? speed[0].replace(/\s+/g, ' ') : ''
}

export function formatUsageStat(raw) {
  const text = (raw || '').replace(/\s+/g, ' ').trim()
  if (text === '') return ''
  let tok = ''
  const tokAfter = text.match(/\d[\d.,]*\s*[KMBT]?\s*tok\b/i)
  if (tokAfter !== null) {
    tok = tokAfter[0].replace(/\s*([KMBT])\s*tok$/i, '$1 tok').replace(/\s+/g, ' ')
  } else {
    const tokBefore = text.match(/\btok\s*(\d[\d.,]*\s*[KMBT]?)/i)
    if (tokBefore !== null) tok = tokBefore[1].replace(/\s+/g, '') + ' tok'
  }
  const pctMatch = text.match(/\d[\d.,]*%/)
  const pct = pctMatch !== null ? pctMatch[0] : ''
  if (tok !== '' && pct !== '') return tok + ' / ' + pct
  if (tok !== '') return tok
  if (pct !== '') return pct
  return text
}

// Pure layout decision shared by runtime & unit tests.
// Guarantees order: [speed] [usage] [context] [model], folding the 3 dock
// buttons to icons first and only folding the model button when even the
// compact dock + full model exceeds available width.
export function decideDockLayout({
  rowAvailable,
  toolsW,
  rightExtrasW,
  expandedDockW,
  compactDockW,
  modelBudgetW,
  hasModel,
  wasDockCompact,
  wasModelCompact,
  hostCompacted,
  forceCompact = false,
  hysteresis = DOCK_HYSTERESIS_PX,
}) {
  const extraGap = (rightExtrasW > 0 ? 12 : 0) + (modelBudgetW > 0 ? 10 : 0) + 16
  const expandedNeed = toolsW + rightExtrasW + expandedDockW + modelBudgetW + extraGap
  let shouldCompact = false
  if (expandedDockW > 0) {
    if (forceCompact || hostCompacted) {
      shouldCompact = true
    } else if (wasDockCompact) {
      shouldCompact = expandedNeed + hysteresis > rowAvailable
    } else {
      shouldCompact = expandedNeed > rowAvailable
    }
  }
  const dockW = shouldCompact ? compactDockW : expandedDockW
  let needModelCompact = false
  if (hasModel && shouldCompact) {
    const compactNeed = toolsW + rightExtrasW + dockW + modelBudgetW + extraGap
    needModelCompact = wasModelCompact
      ? compactNeed + hysteresis > rowAvailable
      : compactNeed > rowAvailable
  }
  return { shouldCompact, needModelCompact, dockW }
}

export function mountComposerDock(bus, sessionBridge) {
  const CARD_SEL = '[data-composer-seat] :not([class*="_hero"]) > [data-composer-card]'
  const COMPACT_ATTR = 'data-is-dock-compact'
  const STACK_ATTR = 'data-is-controls-stacked'
  const MODEL_COMPACT_ATTR = 'data-is-model-compact'
  const TEXT_ATTR = 'data-is-stat-text'

  const dockStates = new WeakMap()
  const cardStates = new WeakMap()
  const savedTitles = new WeakMap()
  const watchedResize = new Set()
  const watchedSources = new Set()
  const touchedCards = new Set()
  const touchedRows = new Set()
  const touchedDocks = new Set()

  let disposed = false
  let fontGen = 0
  let measureCtx = null

  function getMeasureCtx() {
    if (measureCtx !== null) return measureCtx
    try {
      const canvas = document.createElement('canvas')
      measureCtx = canvas.getContext('2d')
    } catch (error) {
      measureCtx = null
    }
    return measureCtx
  }

  function measureTextPx(text, font) {
    if (!text) return 0
    const ctx2d = getMeasureCtx()
    if (ctx2d !== null) {
      ctx2d.font = font
      return Math.ceil(ctx2d.measureText(text).width)
    }
    return Math.ceil(text.length * 7.2)
  }

  function readDockFont(dock, state) {
    const lang = document.documentElement ? document.documentElement.lang : ''
    const key = fontGen + '|' + lang
    if (state.fontKey === key && state.fontStr) return state.fontStr
    let font = '12px sans-serif'
    try {
      const cs = window.getComputedStyle(dock)
      const size = cs.fontSize || '12px'
      const weight = cs.fontWeight || '400'
      const family = cs.fontFamily || 'sans-serif'
      font = weight + ' ' + size + ' ' + family
    } catch (error) {
      /* fallback */
    }
    state.fontKey = key
    state.fontStr = font
    return font
  }

  function getDockState(dock) {
    let s = dockStates.get(dock)
    if (s === undefined) {
      s = {
        expandedW: 0,
        expandedMeasured: false,
        compactW: 0,
        shapeKey: '',
        fontKey: '',
        fontStr: '',
        items: [],
      }
      dockStates.set(dock, s)
    }
    return s
  }

  function getCardState(card) {
    let s = cardStates.get(card)
    if (s === undefined) {
      s = {
        fullModelW: 0,
        compactModelW: 0,
        modelNode: null,
        modelText: '',
        modelFontGen: -1,
      }
      cardStates.set(card, s)
    }
    return s
  }

  function setProp(el, name, val) {
    if (el.style.getPropertyValue(name) !== val) el.style.setProperty(name, val)
  }

  function measureBounds(el) {
    const r = el.getBoundingClientRect()
    if (r.width > 0) return r
    let minL = Infinity
    let maxR = -Infinity
    for (const c of el.children) {
      if (c.hasAttribute && c.hasAttribute('data-is-mp-native')) continue
      const cr = c.getBoundingClientRect()
      if (cr.width > 0) {
        if (cr.left < minL) minL = cr.left
        if (cr.right > maxR) maxR = cr.right
      }
    }
    return maxR > minL ? { left: minL, right: maxR, width: maxR - minL } : { left: 0, right: 0, width: 0 }
  }

  function clearCard(card) {
    if (card.hasAttribute(STACK_ATTR)) card.removeAttribute(STACK_ATTR)
    card.style.removeProperty('--is-comp-dock-reserve')
    card.style.removeProperty('--is-comp-row-pad-r')
  }

  function clearRow(row) {
    row.removeAttribute(MODEL_COMPACT_ATTR)
  }

  function restorePillTitle(pill) {
    const saved = savedTitles.get(pill)
    if (saved === undefined) return
    savedTitles.delete(pill)
    if (pill.title !== saved.written) return
    if (saved.hadAttr) pill.setAttribute('title', saved.value)
    else pill.removeAttribute('title')
  }

  function clearDock(dock) {
    dock.style.removeProperty('--is-comp-dock-right')
    dock.removeAttribute(COMPACT_ATTR)
    for (const pill of dock.querySelectorAll('[data-composer-stat] [class*="_pill"]')) {
      pill.removeAttribute(TEXT_ATTR)
      restorePillTitle(pill)
    }
    dockStates.delete(dock)
  }

  function clearAll() {
    for (const card of touchedCards) clearCard(card)
    for (const row of touchedRows) clearRow(row)
    for (const dock of touchedDocks) clearDock(dock)
    touchedCards.clear()
    touchedRows.clear()
    touchedDocks.clear()
    sessionBridge?.setSource('waiting')
  }

  // Prefer the current session when an outgoing main view is still mounted.
  function reportSource() {
    if (!sessionBridge) return
    const id = sessionBridge.getSnapshot().sessionId
    let source = 'waiting'
    for (const dock of touchedDocks) {
      const state = dockStates.get(dock)
      if (!dock.isConnected || !state?.source) continue
      source = state.source
      if (id && state.sessionId === id) break
    }
    sessionBridge.setSource(source)
  }

  // Duty A: Pure stat text formatting + lightweight shape signature.
  // Never calls getBoundingClientRect(). Returns true if structural shape
  // (button count, statsMode, or text length bucket) changed and layout should re-check.
  function syncStats(dock) {
    const state = getDockState(dock)
    const statsMode = prefs.readStatsMode()
    const owner = mainConversationFor(dock)
    state.sessionId = owner?.getAttribute('data-conversation-session') || null
    const proj = sessionBridge?.getSnapshot()
    const useProj = proj?.live && state.sessionId !== null && proj.sessionId === state.sessionId
    let usedProjection = false
    let usedDom = false
    const items = []
    for (const anchor of dock.querySelectorAll('[data-composer-stat]')) {
      const kind = anchor.getAttribute('data-composer-stat')
      if (kind !== 'activity' && kind !== 'usage') continue
      const pill = anchor.querySelector('[class*="_pill"]')
      if (pill === null) continue
      const label = pill.querySelector('[class*="_label"]')
      const raw = label !== null ? (label.textContent || '') : ''
      const cleanRaw = raw.replace(/\s+/g, ' ').trim()
      let displayText = ''
      if (statsMode === 'full') {
        if (pill.hasAttribute(TEXT_ATTR)) pill.removeAttribute(TEXT_ATTR)
        displayText = cleanRaw
      } else {
        let short = ''
        if (useProj) {
          short = kind === 'activity' ? proj.activityText : proj.usageText
        }
        if (short === '') {
          short = kind === 'activity' ? formatActivityStat(raw) : formatUsageStat(raw)
          if (short) usedDom = true
        } else {
          usedProjection = true
        }
        if (pill.getAttribute(TEXT_ATTR) !== short) pill.setAttribute(TEXT_ATTR, short)
        displayText = short
      }
      const tip = (pill.getAttribute('aria-label') || raw.replace(/\s*·\s*/g, ' · ').trim()).trim()
      if (tip !== '' && pill.title !== tip) {
        if (!savedTitles.has(pill)) {
          savedTitles.set(pill, { hadAttr: pill.hasAttribute('title'), value: pill.getAttribute('title') || '', written: tip })
        } else {
          savedTitles.get(pill).written = tip
        }
        pill.title = tip
      }
      items.push({ kind, text: displayText })
    }
    state.source = !owner || !items.length ? null
      : statsMode === 'full' ? 'host'
      : usedProjection ? (usedDom ? 'mixed' : 'live') : 'dom'
    // Include context meter button if present (prefer our custom trigger when enhanced)
    const contextEnhanced = dock.hasAttribute('data-is-context-enhanced')
    for (const btn of dock.querySelectorAll('button')) {
      if (btn.closest('[data-composer-stat]') !== null) continue
      const isPulseBtn = btn.getAttribute('data-is-context-trigger') === '1'
      if (contextEnhanced) {
        if (!isPulseBtn) continue
      } else {
        if (isPulseBtn || btn.querySelector('svg circle[class*="_fill"]') === null) continue
      }
      const span = btn.querySelector('span')
      const txt = span !== null ? (span.textContent || '').trim() : ''
      items.push({ kind: 'context', text: txt })
    }
    state.items = items
    // Shape key uses statsMode + item kinds + length buckets (e.g. "25.0 tok/s"
    // and "50.2 tok/s" share identical length 10, so digit ticks never invalidate width).
    const lang = document.documentElement ? document.documentElement.lang : ''
    const nextShape = statsMode + '|' + fontGen + '|' + lang + '|' + items.map((it) => it.kind + ':' + it.text.length).join(',')
    const changed = nextShape !== state.shapeKey
    if (changed) {
      state.shapeKey = nextShape
      state.expandedMeasured = false
    }
    return changed
  }

  function estimateCompactDockW(itemCount) {
    const count = Math.max(1, itemCount)
    return count * 26 + Math.max(0, count - 1) * 4
  }

  function estimateExpandedDockW(dock, state, compactW) {
    const font = readDockFont(dock, state)
    const baseCompact = compactW > 0 ? compactW : estimateCompactDockW(state.items.length)
    let extra = 0
    for (const item of state.items) {
      if (item.text) {
        // Extra horizontal budget over icon-only compact pill:
        // text width + 5px gap + 2px padding delta + 2px safety margin.
        extra += measureTextPx(item.text, font) + 9
      }
    }
    return Math.ceil(baseCompact + extra)
  }

  function estimateFullModelW(trigger, text, fallbackW) {
    if (!text || !trigger) return fallbackW
    const cs = getComputedStyle(trigger)
    const font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily
    const horizontal = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
      .reduce((sum, key) => sum + (parseFloat(cs[key]) || 0), 0)
    const max = cs.maxWidth.endsWith('px') ? parseFloat(cs.maxWidth) : Infinity
    const cap = max + (cs.boxSizing === 'border-box' ? 0 : horizontal)
    // A collapsed label is replaced by an icon. Bound the text estimate by
    // the host's actual ellipsis limit, including its content-box padding.
    const chrome = Math.max(horizontal + 20, fallbackW - 12)
    return Math.max(fallbackW, Math.min(cap, measureTextPx(text, font) + chrome))
  }

  const onDockResize = () => { if (!disposed) bus.schedule(['composer-dock']) }
  const dockObserver = new MutationObserver((records) => {
    if (disposed) return
    const mode = document.body.getAttribute('data-is-mode')
    if (mode !== 'standalone' || document.documentElement.hasAttribute('data-is-yielded')) return
    let needLayout = false
    const seen = new Set()
    for (const m of records) {
      let node = m.target
      if (node && node.nodeType === 3) node = node.parentElement
      const dock = node && typeof node.closest === 'function' ? node.closest('[data-composer-dock]') : null
      // A React text-node update in an already collapsed model label
      // changes no box size and will not fire ResizeObserver.
      if (dock === null) { needLayout = true; continue }
      if (seen.has(dock)) continue
      seen.add(dock)
      const shapeChanged = syncStats(dock)
      if (!dock.hasAttribute(COMPACT_ATTR) || shapeChanged) needLayout = true
    }
    reportSource()
    if (needLayout) bus.schedule(['composer-dock'])
  })

  function syncObserved(nextResize, nextSources) {
    for (const el of [...watchedResize]) {
      if (!nextResize.has(el)) { bus.unobserveResize(el, onDockResize); watchedResize.delete(el) }
    }
    for (const el of nextResize) {
      if (!watchedResize.has(el)) { bus.observeResize(el, onDockResize); watchedResize.add(el) }
    }
    let sourcesChanged = nextSources.size !== watchedSources.size
    if (!sourcesChanged) {
      for (const d of nextSources) { if (!watchedSources.has(d)) { sourcesChanged = true; break } }
    }
    if (sourcesChanged) {
      dockObserver.disconnect()
      watchedSources.clear()
      for (const d of nextSources) {
        dockObserver.observe(d, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['aria-label'] })
        watchedSources.add(d)
      }
    }
  }

  function sync(batch) {
    if (disposed) return
    if (batch && batch.has('lang')) fontGen++
    const on =
      document.body.getAttribute('data-is-mode') === 'standalone' &&
      !document.documentElement.hasAttribute('data-is-yielded') &&
      !document.documentElement.hasAttribute(DISABLED_ATTR) &&
      !document.documentElement.hasAttribute('data-dsh-skin')
    const nextResize = new Set()
    const nextSources = new Set()
    if (!on) {
      syncObserved(nextResize, nextSources)
      clearAll()
      return
    }

    const activeCards = new Set()
    const activeRows = new Set()
    const activeDocks = new Set()
    const snapshots = []

    // Phase 1: Discover active composer rows & update pure stat text (no layout reads).
    for (const card of document.querySelectorAll(CARD_SEL)) {
      const parent = card.parentElement
      if (parent === null) continue
      const dock = parent.querySelector(':scope > [data-composer-dock]')
      const row = card.querySelector(':scope > [class*="_row"]')
      if (dock === null || row === null) continue
      activeCards.add(card)
      activeRows.add(row)
      activeDocks.add(dock)
      touchedCards.add(card)
      touchedRows.add(row)
      touchedDocks.add(dock)
      nextResize.add(card)
      nextResize.add(row)
      nextResize.add(dock)
      nextSources.add(dock)

      const recording = row.querySelector(':scope > [class*="_trailingActive"]') !== null
      if (recording) {
        getDockState(dock).source = null
        snapshots.push({ card, row, dock, recording: true })
        continue
      }

      syncStats(dock)
      const tools = row.querySelector(':scope > [class*="_tools"]')
      const trailing = row.querySelector(':scope > [class*="_trailing"]')
      const std = trailing !== null ? trailing.querySelector(':scope > [class*="_standardControls"]') : null
      const model = std !== null ? std.querySelector('[data-slot="conversation.input.model"]') : null
      if (tools !== null) nextResize.add(tools)
      if (trailing !== null) nextResize.add(trailing)
      if (model !== null) {
        nextResize.add(model)
        nextSources.add(model)
        for (const c of model.children) nextResize.add(c)
      }
      snapshots.push({ card, row, dock, recording: false, tools, trailing, std, model })
    }

    // Phase 2: Pure READ phase (all getBoundingClientRect calls batched before any layout write).
    for (const snap of snapshots) {
      if (snap.recording) continue
      snap.rowRect = snap.row.getBoundingClientRect()
      snap.cardRect = snap.card.getBoundingClientRect()
      if (snap.rowRect.width <= 0 || snap.cardRect.width <= 0) {
        snap.skip = true
        continue
      }
      snap.toolsW = snap.tools ? Math.max(snap.tools.getBoundingClientRect().width, snap.tools.scrollWidth) : 0
      snap.dockWNow = snap.dock.getBoundingClientRect().width
      snap.modelRect = snap.model !== null ? measureBounds(snap.model) : null
      if (snap.modelRect?.width > 0) {
        const state = getCardState(snap.card)
        const trigger =
          snap.model.querySelector('button.is-mp-trigger') ||
          snap.model.querySelector('button[class*="_trigger"]') ||
          snap.model.querySelector('button')
        const text = ((trigger || snap.model).textContent || '').replace(/\s+/g, ' ').trim()
        const compact = snap.row.hasAttribute('data-model-compact') || snap.row.hasAttribute(MODEL_COMPACT_ATTR)
        if (state.modelText !== text || state.modelFontGen !== fontGen || state.modelNode !== trigger) {
          state.modelText = text
          state.modelFontGen = fontGen
          state.modelNode = trigger
          state.fullModelW = state.compactModelW = 0
        }
        if (!compact) state.fullModelW = snap.modelRect.width
        else {
          state.compactModelW = snap.modelRect.width
          if (!state.fullModelW) state.fullModelW = estimateFullModelW(trigger, text, snap.modelRect.width)
        }
      }
      let rightExtrasW = 0
      if (snap.std !== null) {
        for (const child of snap.std.children) {
          if (child !== snap.model) rightExtrasW += measureBounds(child).width
        }
      }
      let trailingInFlowW = 0
      if (snap.trailing !== null) {
        let trailingGap = 0
        try { trailingGap = parseFloat(getComputedStyle(snap.trailing).columnGap) || 0 } catch (e) { /* ignore */ }
        for (const child of snap.trailing.children) {
          if (child === snap.std) continue
          let pos = ''
          try { pos = getComputedStyle(child).position } catch (e) { /* ignore */ }
          if (pos === 'absolute' || pos === 'fixed') continue
          const w = measureBounds(child).width
          if (w > 0) trailingInFlowW += w + trailingGap
        }
      }
      snap.rightExtrasW = rightExtrasW + trailingInFlowW
      snap.trailingInFlowW = trailingInFlowW
    }

    // Phase 3: Pure COMPUTE + DIFF-WRITE phase (zero layout reads after any write!).
    const nativeComposer = prefs.readNativeComposer()
    const basePadR = nativeComposer ? '10px' : '4px'
    let needFollowUp = false
    for (const snap of snapshots) {
      if (snap.recording) {
        if (snap.card.hasAttribute(STACK_ATTR)) snap.card.removeAttribute(STACK_ATTR)
        setProp(snap.card, '--is-comp-dock-reserve', '0px')
        setProp(snap.card, '--is-comp-row-pad-r', basePadR)
        if (snap.row.hasAttribute(MODEL_COMPACT_ATTR)) snap.row.removeAttribute(MODEL_COMPACT_ATTR)
        if (snap.dock.hasAttribute(COMPACT_ATTR)) snap.dock.removeAttribute(COMPACT_ATTR)
        continue
      }
      if (snap.skip) continue

      const { card, row, dock, rowRect, cardRect, toolsW, rightExtrasW, dockWNow, modelRect } = snap
      const dockState = getDockState(dock)
      const cardState = getCardState(card)
      const wasDockCompact = dock.hasAttribute(COMPACT_ATTR)
      const wasModelCompact = row.hasAttribute(MODEL_COMPACT_ATTR)
      const hostModelCompact = row.hasAttribute('data-model-compact')

      if (wasDockCompact) {
        if (dockWNow > 0) dockState.compactW = dockWNow
      } else {
        if (dockWNow > 0) {
          dockState.expandedW = dockWNow
          dockState.expandedMeasured = true
        }
      }

      const compactDockW = dockState.compactW > 0
        ? dockState.compactW
        : estimateCompactDockW(dockState.items.length)
      let expandedDockW = dockState.expandedW
      if (!dockState.expandedMeasured || expandedDockW <= 0) {
        expandedDockW = estimateExpandedDockW(dock, dockState, compactDockW)
        dockState.expandedW = expandedDockW
      }

      const hasModel = modelRect !== null && modelRect.width > 0
      const modelBudgetW = hasModel ? Math.max(modelRect.width, cardState.fullModelW) : 0
      const rowAvailable = Math.max(0, rowRect.width - (nativeComposer ? 18 : 12))
      const hostCompacted = hasModel && hostModelCompact

      const { shouldCompact, needModelCompact, dockW } = decideDockLayout({
        rowAvailable,
        toolsW,
        rightExtrasW,
        expandedDockW,
        compactDockW,
        modelBudgetW,
        hasModel,
        wasDockCompact,
        wasModelCompact,
        hostCompacted,
        forceCompact: prefs.readStatsMode() === 'icons',
      })

      // Model and stats have reached their minimum widths. Use the real
      // leading demand (including overflowing children) and leave the host
      // enough room for its 12px group gap and the 8px dock reserve.
      const modelMin = hasModel ? (cardState.compactModelW || 42) : 0
      const stacked = shouldCompact && (!hasModel || needModelCompact || hostCompacted) &&
        toolsW + rightExtrasW + dockW + modelMin + 20 > rowAvailable
      if (card.hasAttribute(STACK_ATTR) !== stacked) card.toggleAttribute(STACK_ATTR, stacked)
      const dockFlipped = shouldCompact !== wasDockCompact
      if (shouldCompact) {
        if (!wasDockCompact) dock.setAttribute(COMPACT_ATTR, '')
      } else if (wasDockCompact) {
        dock.removeAttribute(COMPACT_ATTR)
      }

      if (hasModel) {
        const modelFlipped = needModelCompact !== wasModelCompact
        if (needModelCompact) {
          if (!wasModelCompact) row.setAttribute(MODEL_COMPACT_ATTR, '')
        } else if (wasModelCompact) {
          row.removeAttribute(MODEL_COMPACT_ATTR)
        }
        setProp(card, '--is-comp-row-pad-r', basePadR)
        setProp(card, '--is-comp-dock-reserve', dockW > 0 ? (Math.ceil(dockW) + 8) + 'px' : '0px')

        // Compute dockRight from already-read geometry (zero post-write reflow).
        // If model compactness just flipped, estimate on this frame and schedule
        // one next-frame read pass to settle to exact pixels.
        let modelRightOffset = Math.max(4, Math.round(cardRect.right - modelRect.left) + 4)
        if (modelFlipped) {
          const targetModelW = needModelCompact
            ? (cardState.compactModelW > 0 ? cardState.compactModelW : 32)
            : cardState.fullModelW
          const padR = Math.max(4, Math.round(cardRect.right - modelRect.right))
          modelRightOffset = Math.max(4, Math.round(padR + targetModelW) + 4)
          needFollowUp = true
        } else if (dockFlipped && dockState.compactW === 0) {
          needFollowUp = true
        }
        setProp(dock, '--is-comp-dock-right', modelRightOffset + 'px')
      } else {
        if (wasModelCompact) row.removeAttribute(MODEL_COMPACT_ATTR)
        setProp(card, '--is-comp-dock-reserve', '0px')
        if (nativeComposer) {
          setProp(card, '--is-comp-row-pad-r', basePadR)
          setProp(dock, '--is-comp-dock-right', Math.round(10 + snap.trailingInFlowW + 4) + 'px')
        } else {
          setProp(card, '--is-comp-row-pad-r', dockW > 0 ? (Math.ceil(dockW) + 12) + 'px' : '4px')
          setProp(dock, '--is-comp-dock-right', '4px')
        }
        if (dockFlipped && dockState.compactW === 0) needFollowUp = true
      }
    }

    for (const card of [...touchedCards]) {
      if (!activeCards.has(card)) { clearCard(card); touchedCards.delete(card) }
    }
    for (const row of [...touchedRows]) {
      if (!activeRows.has(row)) { clearRow(row); touchedRows.delete(row) }
    }
    for (const dock of [...touchedDocks]) {
      if (!activeDocks.has(dock)) { clearDock(dock); touchedDocks.delete(dock) }
    }
    syncObserved(nextResize, nextSources)
    reportSource()
    if (needFollowUp) bus.schedule(['composer-dock'])
  }

  const onFontChange = () => {
    if (disposed) return
    fontGen++
    bus.schedule(['composer-dock'])
  }

  sync()
  const unsub = bus.subscribe(['mode', 'yield', 'composer', 'composer-dock', 'lang'], sync, 80)
  const unsubSession = sessionBridge
    ? sessionBridge.subscribe(() => {
        if (disposed) return
        const mode = document.body.getAttribute('data-is-mode')
        if (
          mode !== 'standalone' ||
          document.documentElement.hasAttribute('data-is-yielded') ||
          document.documentElement.hasAttribute(DISABLED_ATTR) ||
          document.documentElement.hasAttribute('data-dsh-skin')
        ) {
          return
        }
        let needLayout = false
        for (const dock of touchedDocks) {
          if (!dock.isConnected || !isMainConversationDock(dock)) continue
          const shapeChanged = syncStats(dock)
          if (!dock.hasAttribute(COMPACT_ATTR) || shapeChanged) needLayout = true
        }
        reportSource()
        if (needLayout) bus.schedule(['composer-dock'])
      })
    : () => {}
  const unsubPrefs = prefs.subscribe((_, key) => {
    if (disposed) return
    if (
      key === 'statsMode' ||
      key === 'nativeComposer' ||
      key === 'reset' ||
      key === 'storage' ||
      key === STATS_MODE_KEY ||
      key === NATIVE_COMPOSER_KEY
    ) {
      for (const dock of touchedDocks) {
        const st = dockStates.get(dock)
        if (st !== undefined) st.expandedMeasured = false
      }
      bus.schedule(['composer-dock'])
    }
  })
  if (document.fonts && typeof document.fonts.addEventListener === 'function') {
    document.fonts.addEventListener('loadingdone', onFontChange)
  }
  if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
    document.fonts.ready.then(onFontChange)
  }

  return () => {
    disposed = true
    unsub()
    unsubSession()
    unsubPrefs()
    dockObserver.disconnect()
    for (const el of watchedResize) bus.unobserveResize(el, onDockResize)
    if (document.fonts && typeof document.fonts.removeEventListener === 'function') {
      document.fonts.removeEventListener('loadingdone', onFontChange)
    }
    watchedResize.clear()
    watchedSources.clear()
    clearAll()
  }
}
