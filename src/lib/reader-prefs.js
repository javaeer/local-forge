// 阅读偏好：字号 / 行高 / 行宽 / 字体 / 主题 / 对齐 / 缩进，跨页面与刷新持久化。
import { reactive } from 'vue'

export const PREFS_KEY = 'lf-reader-prefs-v1'
export const FONT_SIZES = [14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]
export const LEADINGS = { compact: 1.65, standard: 1.85, loose: 2.05 }
export const MEASURES = { compact: 30, standard: 36, wide: 42 }
export const FONTS = ['system', 'serif', 'kai']
export const THEMES = ['auto', 'paper', 'sepia', 'green', 'night']
export const ALIGNS = ['justify', 'start']

export const DEFAULT_PREFS = Object.freeze({
  size: 17, leading: 1.85, measure: 36, font: 'system', theme: 'auto', align: 'justify', indent: true,
})

function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, Number(n))) }

export function sanitizePrefs(raw) {
  const out = { ...DEFAULT_PREFS }
  if (!raw || typeof raw !== 'object') return out
  const size = Number(raw.size)
  if (Number.isFinite(size)) out.size = clamp(Math.round(size), 14, 24)
  const leading = Number(raw.leading)
  if (Number.isFinite(leading)) out.leading = clamp(leading, 1.45, 2.3)
  const measure = Number(raw.measure)
  if (Number.isFinite(measure)) out.measure = clamp(Math.round(measure), 24, 52)
  if (typeof raw.font === 'string' && FONTS.includes(raw.font)) out.font = raw.font
  if (typeof raw.theme === 'string' && THEMES.includes(raw.theme)) out.theme = raw.theme
  if (typeof raw.align === 'string' && ALIGNS.includes(raw.align)) out.align = raw.align
  if (typeof raw.indent === 'boolean') out.indent = raw.indent
  return out
}

export function loadPrefs(storage) {
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null)
    if (!store) return { ...DEFAULT_PREFS }
    const raw = store.getItem(PREFS_KEY)
    if (!raw) return { ...DEFAULT_PREFS }
    return sanitizePrefs(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

export function applyPrefs(p, root) {
  const el = root || (typeof document !== 'undefined' ? document.documentElement : null)
  if (!el) return
  el.style.setProperty('--reader-size', `${p.size}px`)
  el.style.setProperty('--reader-leading', String(p.leading))
  el.style.setProperty('--reader-measure', `${p.measure}em`)
  el.style.setProperty('--reader-indent', p.indent ? '2em' : '0')
  el.setAttribute('data-reader-theme', p.theme === 'auto' ? '' : p.theme)
  if (p.theme === 'auto') el.removeAttribute('data-reader-theme')
  el.setAttribute('data-reader-font', p.font)
  el.setAttribute('data-reader-align', p.align)
}

export const prefs = reactive(loadPrefs())
let storageOverride = null

export function setPrefsStorage(s) { storageOverride = s }

export function updatePrefs(patch, storage) {
  const next = sanitizePrefs({ ...prefs, ...patch })
  Object.assign(prefs, next)
  try {
    const store = storage || storageOverride || (typeof localStorage !== 'undefined' ? localStorage : null)
    if (store) store.setItem(PREFS_KEY, JSON.stringify({ ...next }))
  } catch { /* 隐私模式等写入失败静默降级 */ }
  applyPrefs(prefs)
  return next
}

export function resetPrefs(storage) {
  return updatePrefs({ ...DEFAULT_PREFS }, storage)
}

export function initPrefs() {
  const p = loadPrefs()
  Object.assign(prefs, p)
  applyPrefs(prefs)
}
