// Native DSH icon sprite helpers (@deepseek-ai/dsh-client-ui-primitives).
// Symbol IDs are injected into <body> by ui-theme and automatically follow
// theme icon packs and currentColor. Bespoke artwork (whale brand mark,
// DS-Bot inbox tray fallback, recording waveform) remains explicitly documented.

export const DSW_ICONS = Object.freeze({
  chevronDown: 'dsw-icon-chevron-down-outline-regular',
  chevronLeft: 'dsw-icon-chevron-left-outline-regular',
  chevronRight: 'dsw-icon-chevron-right-outline-regular',
  check: 'dsw-icon-check-outline-regular',
  info: 'dsw-icon-info-outline-regular',
  mic: 'dsw-icon-microphone-outline-regular',
  search: 'dsw-icon-search-outline-regular',
  plus: 'dsw-icon-plus-outline-regular',
  sliders: 'dsw-icon-sliders-two-outline-regular',
  sparkle: 'dsw-icon-sparkle-regular',
  data: 'dsw-icon-data-outline-regular',
  close: 'dsw-icon-close-fill-regular',
})

export function spriteIconHtml(key, options = {}) {
  const symbolId = Object.prototype.hasOwnProperty.call(DSW_ICONS, key) ? DSW_ICONS[key] : null
  if (symbolId === null) throw new Error('Unknown DSW icon key: ' + key)
  const size = options.size || 16
  const cls = options.className ? ' class="' + options.className + '"' : ''
  return (
    '<svg' + cls + ' width="' + size + '" height="' + size + '" viewBox="0 0 16 16" aria-hidden="true">' +
    '<use href="#' + symbolId + '"></use></svg>'
  )
}
