// Shared CSS selector macros and palette tokens expanded at build time by scripts/build.mjs.
import { FONT_GSFLEX, FONT_GSCODE, FONT_GSCODE_ITALIC } from '../fonts/embedded-fonts.mjs'

export const FONT_SANS = '"Google Sans Flex","Google Sans","Noto Sans SC",system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif'
export const FONT_MONO = '"Google Sans Code","Noto Sans SC",ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,"Liberation Mono","Courier New",monospace'
export const SYSTEM_SANS = '-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Helvetica Neue",Helvetica,Arial,sans-serif'
export const SYSTEM_MONO = '"SF Mono","Cascadia Code",Consolas,"Liberation Mono",Menlo,ui-monospace,monospace,"PingFang SC","Microsoft YaHei"'
export const FONT_LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
export const CODE_SEL = ':is(code,pre,kbd,samp,.font-mono,.code-block,.md-code-block,[class*="_codeBlock"],.monaco-editor,.cm-editor,.cm-scroller,.cm-content,.xterm,.katex):not(.font-sans)'
export const ICON_NOT = ':not(.codicon,.google-symbols,[class*="codicon"],[class*="anthropicons"],[class*="icon"],svg)'

export const G = 'html:not([data-dsh-skin]):not([data-is-yielded]):not([data-is-disabled])'
export const FONT_GS = G + ':not([data-is-font="host"]):not([data-is-font="system"]):not([data-is-font="custom"])'
export const MODE = (mode) => 'body[data-is-mode="' + mode + '"]'
export const LAYOUT_BODY = MODE('standalone')
export const BOT_MODE = MODE('bot')
export const LAYOUT = G + ' ' + LAYOUT_BODY
export const SA = LAYOUT
export const ACTIVE = G + ' body:is([data-is-mode="standalone"],[data-is-mode="bot"])'
export const CARD_GLASS = G + '[data-dsh-card-glass] '
export const CARD_VELLUM = G + '[data-dsh-card-glass="vellum"] '
export const CARD_MIST = G + '[data-dsh-card-glass="mist"] '
export const CARD_EDGE = G + '[data-dsh-card-glass="edge"] '

export const BOT = G + ' ' + BOT_MODE
export const BOTX = BOT + ':not(#is-bot)'
export const BOT_BODY = BOTX.slice(G.length + 1)

export const OVERLAY_DARK = 'rgba(28,31,38,.58)'
export const OVERLAY_HEADER_DARK = 'rgba(30,32,37,.98)'
export const OVERLAY_LIGHT = 'rgba(248,249,251,.66)'
export const OVERLAY_HEADER_LIGHT = 'rgba(242,243,246,.98)'
export const TOOLTIP_DARK = 'rgba(32,35,42,.82)'
export const TOOLTIP_LIGHT = 'rgba(250,251,253,.94)'
export const TOAST_DARK = 'rgba(30,33,40,.86)'
export const TOAST_LIGHT = 'rgba(248,249,251,.92)'

export const CSS_TOKENS = {
  FONT_GSFLEX,
  FONT_GSCODE,
  FONT_GSCODE_ITALIC,
  FONT_SANS,
  FONT_MONO,
  SYSTEM_SANS,
  SYSTEM_MONO,
  FONT_LATIN,
  CODE_SEL,
  ICON_NOT,
  G,
  FONT_GS,
  LAYOUT_BODY,
  BOT_MODE,
  LAYOUT,
  SA,
  ACTIVE,
  CARD_GLASS,
  CARD_VELLUM,
  CARD_MIST,
  CARD_EDGE,
  BOT,
  BOTX,
  BOT_BODY,
  OVERLAY_DARK,
  OVERLAY_HEADER_DARK,
  OVERLAY_LIGHT,
  OVERLAY_HEADER_LIGHT,
  TOOLTIP_DARK,
  TOOLTIP_LIGHT,
  TOAST_DARK,
  TOAST_LIGHT,
}

// Explicit cascade order preserved from baseline v0.5.9 + stage 1
export const CSS_FILES = [
  '00-tokens.css',
  '10-canvas-overlays.css',
  '20-cards-layout.css',
  '30-standalone.css',
  '40-composer.css',
  '42-smooth-caret.css',
  '45-model-slider.css',
  '46-context-pulse.css',
  '48-home-guide.css',
  '50-controls.css',
  '52-settings-page.css',
  '60-peers.css',
  '55-ds-bot.css',
]
