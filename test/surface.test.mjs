import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { SURFACE_ATTR } from '../src/runtime/constants.js'
import { detectSurface, isBrowserSurface, mountSurface } from '../src/runtime/surface.js'

function mockWindow({ protocol = 'https:', bridge = undefined, rootAttrs = {} } = {}) {
  const attrs = new Map(Object.entries(rootAttrs))
  const root = {
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k),
  }
  return {
    location: { protocol },
    dshDesktop: bridge,
    document: { documentElement: root },
    _attrs: attrs,
  }
}

describe('surface detection (desktop vs Web Profile)', () => {
  it('identifies browser surface strictly as http(s) without dshDesktop bridge', () => {
    assert.equal(isBrowserSurface({ protocol: 'https:', bridge: undefined }), true)
    assert.equal(isBrowserSurface({ protocol: 'http:', bridge: null }), true)
    assert.equal(isBrowserSurface({ protocol: 'https:', bridge: {} }), false)
    assert.equal(isBrowserSurface({ protocol: 'file:', bridge: undefined }), false)
    assert.equal(isBrowserSurface({ protocol: 'app:', bridge: undefined }), false)
  })

  it('classifies Windows desktop, macOS desktop, and Web Profile cleanly', () => {
    const winDesktop = mockWindow({
      protocol: 'file:',
      bridge: {},
      rootAttrs: { 'data-windows-titlebar': '', 'data-platform': 'win32' },
    })
    assert.deepEqual(detectSurface(winDesktop), {
      isWeb: false,
      surface: 'desktop',
      platform: 'win32',
      hasWindowsTitlebar: true,
    })

    const macDesktop = mockWindow({
      protocol: 'file:',
      bridge: {},
      rootAttrs: { 'data-platform': 'darwin' },
    })
    assert.deepEqual(detectSurface(macDesktop), {
      isWeb: false,
      surface: 'desktop',
      platform: 'darwin',
      hasWindowsTitlebar: false,
    })

    const web = mockWindow({
      protocol: 'https:',
      bridge: undefined,
      rootAttrs: { 'data-windows-titlebar': '' },
    })
    assert.deepEqual(detectSurface(web), {
      isWeb: true,
      surface: 'web',
      platform: 'web',
      hasWindowsTitlebar: false,
    })
  })

  it('writes and cleans up html[data-is-surface] on mount/unmount', () => {
    const webWin = mockWindow({ protocol: 'http:', bridge: undefined })
    const unmount = mountSurface(webWin)
    assert.equal(webWin._attrs.get(SURFACE_ATTR), 'web')
    unmount()
    assert.equal(webWin._attrs.has(SURFACE_ATTR), false)
  })
})
