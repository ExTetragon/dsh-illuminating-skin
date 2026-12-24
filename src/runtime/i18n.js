// Bilingual (zh / en) UI copy following DSH host's <html lang> attribute.

export const MESSAGES = {
  zh: {
    appearance: '外观',
    topGlow: '顶部发光',
    'preset.indigo': '黛蓝',
    'preset.azure': '天青',
    'preset.bamboo': '竹青',
    'preset.plum': '紫檀',
    'preset.ochre': '赭石',
    'preset.crimson': '胭脂',
    custom: '自定义',
    customAria: '自定义发光颜色',
    cardGlass: '彩色卡片',
    cardGlassAria: '主栏与右栏使用彩色卡片',
    headerBand: '标题进入顶栏',
    headerBandAria: '把会话标题、视图标签与工具按钮放进窗口标题栏',
    theme: '主题',
    themeAria: '切换外观主题（浅色 / 深色 / 跟随系统）',
    'theme.light': '浅色',
    'theme.dark': '深色',
    'theme.system': '跟随系统',
    stopRecording: '停止录音',
    voiceInput: '语音输入',
    appMenu: '应用菜单',
    botMenu: 'DS Bot 菜单',
    botSearch: '搜索',
    botInbox: '收件箱',
    botNew: '新建',
    toAgentSurface: '经典Agents模式',
    toBotSurface: 'DS-Bot模式',
    newSession: '新建会话',
    fallbackApp: '应用',
    fallbackEdit: '编辑',
  },
  en: {
    appearance: 'Appearance',
    topGlow: 'Top glow',
    'preset.indigo': 'Indigo',
    'preset.azure': 'Azure',
    'preset.bamboo': 'Bamboo',
    'preset.plum': 'Plum',
    'preset.ochre': 'Ochre',
    'preset.crimson': 'Crimson',
    custom: 'Custom',
    customAria: 'Custom glow colour',
    cardGlass: 'Tinted cards',
    cardGlassAria: 'Tint main and side cards with glow colour',
    headerBand: 'Title in title bar',
    headerBandAria: 'Move session title, view tabs, and controls into the window title bar',
    theme: 'Theme',
    themeAria: 'Switch theme (Light / Dark / System)',
    'theme.light': 'Light',
    'theme.dark': 'Dark',
    'theme.system': 'System',
    stopRecording: 'Stop recording',
    voiceInput: 'Voice input',
    appMenu: 'Application menu',
    botMenu: 'DS Bot menu',
    botSearch: 'Search',
    botInbox: 'Inbox',
    botNew: 'New',
    toAgentSurface: 'Classic Agents mode',
    toBotSurface: 'DS-Bot mode',
    newSession: 'New session',
    fallbackApp: 'App',
    fallbackEdit: 'Edit',
  },
}

export function resolveLocale(langInput) {
  let lang = langInput
  if (lang === undefined && typeof document !== 'undefined') {
    lang = document.documentElement ? document.documentElement.lang : ''
  }
  if (typeof lang === 'string' && /^en(?:\b|-|_)/i.test(lang.trim())) return 'en'
  return 'zh'
}

export function t(key, langInput) {
  const locale = resolveLocale(langInput)
  const table = MESSAGES[locale] || MESSAGES.zh
  if (Object.prototype.hasOwnProperty.call(table, key)) return table[key]
  if (Object.prototype.hasOwnProperty.call(MESSAGES.zh, key)) return MESSAGES.zh[key]
  return key
}
