// Composer voice proxy (C7): forwards clicks to host voice-input slot.
// Subscribes to dom-bus for card lifecycle + keeps a local observer solely on
// host [data-slot="conversation.input.activity"] nodes (zero body subtree observer,
// zero disabled self-trigger loop, zero :has() keystroke hot-path).
import { PLUGIN_ATTR, PLUGIN_ID } from './constants.js'
import { t } from './i18n.js'

const MIC_SVG =
  '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">' +
  '<rect x="7" y="2.5" width="6" height="10" rx="3" fill="currentColor" stroke="none"/><path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5"/></svg>'
const VOICE_SLOT = '[data-slot="conversation.input.activity"]'
const READY_ATTR = 'data-is-voice-ready'

export function mountComposerMic(bus) {
  let disposed = false
  const buttons = new Set()
  const watchedSlots = new Set()

  function forward(button) {
    if (disposed) return
    const card = button.closest('[data-composer-card]')
    if (card === null) return
    const activity = card.querySelector(VOICE_SLOT + ' [data-voice-activity]')
    if (activity !== null) {
      if (activity.getAttribute('data-voice-activity') === 'recording') {
        const all = activity.querySelectorAll('button')
        if (all.length > 0) all[all.length - 1].click()
      }
      return
    }
    const trigger = card.querySelector(VOICE_SLOT + ' [class*="_triggerAnchor"] button')
    if (trigger !== null && !trigger.disabled) trigger.click()
  }

  function make() {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'is-mic'
    b.setAttribute(PLUGIN_ATTR, PLUGIN_ID)
    b.innerHTML = MIC_SVG
    b.addEventListener('mousedown', (event) => event.preventDefault())
    b.addEventListener('click', () => forward(b))
    buttons.add(b)
    return b
  }

  const slotObserver = new MutationObserver(() => {
    if (!disposed) bus.schedule(['composer-mic'])
  })

  function syncSlots(nextSlots) {
    let changed = nextSlots.size !== watchedSlots.size
    if (!changed) {
      for (const s of nextSlots) { if (!watchedSlots.has(s)) { changed = true; break } }
    }
    if (!changed) return
    slotObserver.disconnect()
    watchedSlots.clear()
    for (const s of nextSlots) {
      slotObserver.observe(s, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-voice-activity', 'disabled', 'aria-label'],
      })
      watchedSlots.add(s)
    }
  }

  function clearButtons() {
    for (const b of buttons) b.remove()
    buttons.clear()
  }

  function sync() {
    if (disposed) return
    const mode = document.body.getAttribute('data-is-mode')
    const on = (mode === 'standalone' || mode === 'bot') && !document.documentElement.hasAttribute('data-is-yielded') && !document.documentElement.hasAttribute('data-dsh-skin')
    if (!on) {
      syncSlots(new Set())
      clearButtons()
      return
    }
    const activeButtons = new Set()
    const nextSlots = new Set()
    for (const card of document.querySelectorAll('[data-composer-seat] [data-composer-card]')) {
      const slot = card.querySelector(VOICE_SLOT)
      if (slot !== null) nextSlots.add(slot)
      const activity = card.querySelector(VOICE_SLOT + ' [data-voice-activity]')
      const trigger = card.querySelector(VOICE_SLOT + ' [class*="_triggerAnchor"] button')
      const recording = activity?.getAttribute('data-voice-activity') === 'recording'
      // While the host is requesting, transcribing or showing feedback, its
      // own controls are the only actionable ones. Never offer a dead proxy.
      const ready = activity === null ? trigger !== null : recording
      let b = card.querySelector(':scope > .is-mic')
      if (!ready) {
        if (b !== null) { b.remove(); buttons.delete(b) }
        continue
      }
      if (b === null) { b = make(); card.appendChild(b) }
      activeButtons.add(b)
      if (!b.hasAttribute(READY_ATTR)) b.setAttribute(READY_ATTR, '')
      const label = recording ? t('stopRecording') : trigger !== null ? (trigger.getAttribute('aria-label') || t('voiceInput')) : t('voiceInput')
      const pressed = String(recording)
      if (b.getAttribute('aria-pressed') !== pressed) b.setAttribute('aria-pressed', pressed)
      if (b.title !== label) b.title = label
      if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label)
      const nextDisabled = !recording && trigger !== null && Boolean(trigger.disabled)
      if (b.disabled !== nextDisabled) b.disabled = nextDisabled
    }
    for (const b of [...buttons]) {
      if (!activeButtons.has(b) || !b.isConnected) { b.remove(); buttons.delete(b) }
    }
    syncSlots(nextSlots)
  }

  sync()
  const unsub = bus.subscribe(['mode', 'yield', 'composer', 'composer-mic', 'lang'], sync, 70)

  return () => {
    disposed = true
    unsub()
    slotObserver.disconnect()
    watchedSlots.clear()
    clearButtons()
  }
}
