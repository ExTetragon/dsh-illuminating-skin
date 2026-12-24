// Mode detector: writes body[data-is-mode] = bot | standalone | yielded and
// mirrors html[data-is-yielded] when another full skin or external Skin Center
// stylesheet is active.

export function detectMode(doc) {
  const d = doc || document
  if (
    d.body.hasAttribute('data-dsh-claude-style') ||
    d.body.hasAttribute('data-islands-ui') ||
    (d.documentElement !== null && d.documentElement !== undefined && d.documentElement.hasAttribute('data-dsh-skin'))
  ) {
    return 'yielded'
  }
  if (d.querySelector('.bt-leftcol, .bt-head') !== null) return 'bot'
  return 'standalone'
}

export function mountModeDetector(bus) {
  const ATTR = 'data-is-mode'
  const YIELD_ATTR = 'data-is-yielded'
  let disposed = false

  function write() {
    if (disposed) return
    const mode = detectMode(document)
    if (document.body.getAttribute(ATTR) !== mode) document.body.setAttribute(ATTR, mode)
    const yielded = mode === 'yielded'
    if (yielded) {
      if (!document.documentElement.hasAttribute(YIELD_ATTR)) document.documentElement.setAttribute(YIELD_ATTR, '')
    } else if (document.documentElement.hasAttribute(YIELD_ATTR)) {
      document.documentElement.removeAttribute(YIELD_ATTR)
    }
  }

  write()
  const unsub = bus.subscribe(['mode', 'yield'], write, 10)

  return () => {
    disposed = true
    unsub()
    document.body.removeAttribute(ATTR)
    document.documentElement.removeAttribute(YIELD_ATTR)
  }
}
