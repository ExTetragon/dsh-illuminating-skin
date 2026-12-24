// Optional uiSession live projection bridge (sessionStats + tokenUsage).
// Reads the same ObservableSnapshots as DSH's native ActivityPill / UsagePill
// when available, and degrades cleanly to DOM regex parsing when absent or in
// non-main (sidechat / embedded) conversation docks.

export function formatTokensPerSecond(tps) {
  const clamped = Math.max(0, Number(tps) || 0)
  return clamped >= 10 ? String(Math.round(clamped)) : String(Math.round(clamped * 10) / 10)
}

export function formatCompactTokenCount(value) {
  const n = Math.max(0, Number(value) || 0)
  const scaled = (candidate) =>
    candidate >= 100 ? String(Math.round(candidate)) : String(Math.round(candidate * 10) / 10)
  if (n < 1e3) return String(Math.round(n))
  if (n < 1e6) return scaled(n / 1e3) + 'K'
  if (n < 1e9) return scaled(n / 1e6) + 'M'
  return scaled(n / 1e9) + 'B'
}

export function formatActivityFromProjection(stats) {
  if (!stats || typeof stats !== 'object') return ''
  const decodeMs = Number(stats.decodeMs)
  const decodeTokens = Number(stats.decodeTokens)
  if (!Number.isFinite(decodeMs) || decodeMs <= 0 || !Number.isFinite(decodeTokens) || decodeTokens <= 0) {
    return ''
  }
  return formatTokensPerSecond(decodeTokens / (decodeMs / 1000)) + ' tok/s'
}

// DSH rounds positive ties up. Keep adding digits only while rounding
// would turn a partial hit into a perfect one, even for very large counts.
export function formatCacheHitPercent(read, billed) {
  if (!Number.isSafeInteger(read) || !Number.isSafeInteger(billed) ||
      billed <= 0 || read < 0 || read > billed) return null
  if (read === billed) return '100'
  const total = BigInt(billed)
  const hits = BigInt(read)
  let scale = 100n
  for (;;) {
    const rounded = (hits * scale + total / 2n) / total
    if (rounded < scale) {
      const digits = String(rounded)
      return scale === 100n ? digits : digits.slice(0, 2) + '.' + digits.slice(2)
    }
    scale *= 10n
  }
}

export function formatUsageFromProjection(usage) {
  if (!usage || typeof usage !== 'object') return ''
  const uncached = Math.max(0, Number(usage.uncachedInputTokens) || 0)
  const cacheRead = Math.max(0, Number(usage.cacheReadTokens) || 0)
  const cacheWrite = Math.max(0, Number(usage.cacheWriteTokens) || 0)
  const output = Math.max(0, Number(usage.outputTokens) || 0)
  const billed = uncached + cacheRead + cacheWrite
  const total = billed + output
  if (!Number.isSafeInteger(total) || total <= 0) return ''
  const tokText = formatCompactTokenCount(total) + ' tok'
  const cacheHit = formatCacheHitPercent(cacheRead, billed)
  return cacheHit !== null ? tokText + ' / ' + cacheHit + '%' : tokText
}

export function createSessionStatsBridge() {
  const listeners = new Set()
  // Only the dock knows which projected values it actually rendered.
  // Settings subscribe to that decision, independently of token ticks.
  const sourceListeners = new Set()
  let source = 'waiting'
  let detachCurrent = null
  const empty = Object.freeze({
    connected: false,
    sessionId: null,
    live: false,
    activityText: '',
    usageText: '',
  })
  let state = empty

  function setState(next) {
    if (
      state.connected === next.connected &&
      state.sessionId === next.sessionId &&
      state.live === next.live &&
      state.activityText === next.activityText &&
      state.usageText === next.usageText
    ) {
      return
    }
    state = Object.freeze(next)
    for (const fn of [...listeners]) {
      try { fn(state) } catch (error) { /* isolate subscriber errors */ }
    }
  }

  function attach(uiSession) {
    if (detachCurrent !== null) {
      detachCurrent()
      detachCurrent = null
    }
    const current = uiSession && (uiSession.adapter ? uiSession.adapter.current : uiSession.current)
    if (!current || typeof current.subscribe !== 'function') return () => {}

    let faceOffs = []
    let activityText = ''
    let usageText = ''
    let sessionId = null
    let disposed = false

    const publish = () => {
      if (disposed) return
      setState({
        connected: true,
        sessionId,
        live: sessionId !== null && Boolean(activityText || usageText),
        activityText,
        usageText,
      })
    }

    const clearFaces = () => {
      for (const off of faceOffs) {
        try { off() } catch (error) { /* ignore */ }
      }
      faceOffs = []
    }

    const bind = () => {
      if (disposed) return
      clearFaces()
      activityText = ''
      usageText = ''
      const binding = current.value
      const id = binding?.props?.sessionId ?? binding?.key
      sessionId = id == null || id === '' ? null : String(id)
      const projection = binding && binding.keyedHooks && binding.keyedHooks.projection
      if (sessionId === null || typeof projection !== 'function') {
        publish()
        return
      }
      for (const key of ['sessionStats', 'tokenUsage']) {
        let face = null
        try { face = projection(key) } catch (error) { face = null }
        if (!face || typeof face.subscribe !== 'function') continue
        const readFace = () => {
          let val = null
          try { val = typeof face.getSnapshot === 'function' ? face.getSnapshot() : null } catch (error) { val = null }
          // Speed updates need not reformat an unchanged usage projection.
          if (key === 'sessionStats') activityText = formatActivityFromProjection(val)
          else usageText = formatUsageFromProjection(val)
        }
        readFace()
        try {
          const off = face.subscribe(() => {
            if (disposed || current.value !== binding) return
            readFace()
            publish()
          })
          if (typeof off === 'function') faceOffs.push(off)
        } catch (error) { /* ignore */ }
      }
      publish()
    }

    let currentOff = null
    try { currentOff = current.subscribe(bind) } catch (error) { currentOff = null }
    bind()

    const detach = () => {
      if (disposed) return
      disposed = true
      if (typeof currentOff === 'function') {
        try { currentOff() } catch (error) { /* ignore */ }
      }
      clearFaces()
      if (detachCurrent === detach) detachCurrent = null
      setState(empty)
    }
    detachCurrent = detach
    return detach
  }

  return {
    attach,
    getSnapshot() { return state },
    getSource() { return source },
    subscribeSource(fn) {
      sourceListeners.add(fn)
      return () => { sourceListeners.delete(fn) }
    },
    setSource(next) {
      if (next === source) return
      source = next
      for (const fn of [...sourceListeners]) {
        try { fn() } catch (error) { /* isolate subscribers */ }
      }
    },
    isLive() { return state.live },
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {}
      listeners.add(fn)
      return () => { listeners.delete(fn) }
    },
  }
}
