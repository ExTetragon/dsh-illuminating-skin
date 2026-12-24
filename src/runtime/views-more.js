// Header "more views" toggle visibility: hides "..." when every view fits on the strip.
import { DISABLED_ATTR, VIEWS_MORE_EMPTY_ATTR } from './constants.js'

export function mountViewsMore(ctx, bus) {
  let slots = null
  let devStore = null
  let disposeSlots = null
  let disposeDev = null
  let disposed = false
  const tagged = new Set()

  function schedule() {
    if (!disposed) bus.schedule(['header'])
  }

  function ensureServices() {
    const nextSlots = (typeof ctx?.get === 'function' ? ctx.get('slots') : ctx?.slots) || null
    if (nextSlots !== null) {
      slots = nextSlots
      if (disposeSlots === null && typeof slots.subscribe === 'function') {
        disposeSlots = slots.subscribe('conversation.view', schedule)
      }
    }
    const nextDev = (typeof ctx?.get === 'function' ? ctx.get('configForms') : ctx?.configForms)?.developerTools?.enabled || null
    if (nextDev !== null) {
      devStore = nextDev
      if (disposeDev === null && typeof devStore.subscribe === 'function') {
        disposeDev = devStore.subscribe(schedule)
      }
    }
  }

  function totalViews() {
    ensureServices()
    if (slots === null || typeof slots.entries !== 'function') return null
    const devOn = devStore !== null && typeof devStore.getSnapshot === 'function'
      ? Boolean(devStore.getSnapshot())
      : true
    let count = 0
    for (const entry of slots.entries('conversation.view')) {
      const id = entry?.options?.id
      if (id === undefined) continue
      if (id === 'trajectory' && !devOn) continue
      count++
    }
    return count
  }

  function sync() {
    if (disposed) return
    const yielded =
      document.body.getAttribute('data-is-mode') === 'yielded' ||
      document.body.getAttribute('data-is-mode') === 'disabled' ||
      document.documentElement.hasAttribute('data-is-yielded') ||
      document.documentElement.hasAttribute(DISABLED_ATTR) ||
      document.documentElement.hasAttribute('data-dsh-skin')
    if (yielded) {
      for (const el of tagged) el.removeAttribute(VIEWS_MORE_EMPTY_ATTR)
      tagged.clear()
      return
    }
    const total = totalViews()
    const next = new Set()
    for (const tabList of document.querySelectorAll('[data-conversation-tabs]')) {
      const tabsEl = tabList.closest('[class*="_tabs"]')
      if (tabsEl === null) continue
      const moreAnchor = tabsEl.querySelector('[class*="_viewsMoreAnchor"]') || tabsEl.querySelector('[class*="_viewsMore"]')
      if (moreAnchor === null) continue
      const visibleCount = tabList.querySelectorAll(':scope > [role="tab"]').length
      if (total !== null && visibleCount >= total) {
        next.add(moreAnchor)
        if (!moreAnchor.hasAttribute(VIEWS_MORE_EMPTY_ATTR)) moreAnchor.setAttribute(VIEWS_MORE_EMPTY_ATTR, '')
        tagged.add(moreAnchor)
      }
    }
    for (const el of tagged) {
      if (next.has(el)) continue
      el.removeAttribute(VIEWS_MORE_EMPTY_ATTR)
      tagged.delete(el)
    }
  }

  const unsub = bus.subscribe(['mode', 'yield', 'header'], sync, 25)
  sync()

  return () => {
    disposed = true
    unsub()
    if (disposeSlots !== null) { disposeSlots(); disposeSlots = null }
    if (disposeDev !== null) { disposeDev(); disposeDev = null }
    for (const el of tagged) el.removeAttribute(VIEWS_MORE_EMPTY_ATTR)
    tagged.clear()
  }
}
