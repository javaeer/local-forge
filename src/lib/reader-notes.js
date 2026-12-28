// 本地阅读沉淀：书签 / 划线 / 想法（localStorage），以及带用户内容的段落安全渲染。
import { reactive } from 'vue'

export const NOTES_KEY = 'lf-reader-notes-v1'
export const notesTick = reactive({ n: 0 })

export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function noteKey(routeKey, itemId) {
  return `${routeKey}:${itemId}`
}

function emptyStore() { return { version: 1, items: {} } }

export function loadNotes(storage) {
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null)
    if (!store) return emptyStore()
    const raw = JSON.parse(store.getItem(NOTES_KEY) || 'null')
    if (!raw || typeof raw !== 'object' || !raw.items || typeof raw.items !== 'object') return emptyStore()
    const items = {}
    for (const [k, v] of Object.entries(raw.items)) {
      if (!v || typeof v !== 'object') continue
      const bookmarks = Array.isArray(v.bookmarks) ? v.bookmarks.filter((b) => b && Number.isInteger(b.para)) : []
      const highlights = Array.isArray(v.highlights) ? v.highlights.filter((h) =>
        h && Number.isInteger(h.para) && Number.isInteger(h.start) && Number.isInteger(h.end) && h.end > h.start) : []
      if (bookmarks.length || highlights.length) items[k] = { bookmarks, highlights }
    }
    return { version: 1, items }
  } catch {
    return emptyStore()
  }
}

function persist(store, storage) {
  try {
    const st = storage || (typeof localStorage !== 'undefined' ? localStorage : null)
    if (!st) return true
    st.setItem(NOTES_KEY, JSON.stringify(store))
    return true
  } catch {
    return false
  }
}

function entry(store, key, create = false) {
  if (!store.items[key] && create) store.items[key] = { bookmarks: [], highlights: [] }
  return store.items[key] || null
}

export function getItemNotes(routeKey, itemId, storage) {
  const store = loadNotes(storage)
  const e = entry(store, noteKey(routeKey, itemId))
  return e ? { bookmarks: [...e.bookmarks], highlights: [...e.highlights] } : { bookmarks: [], highlights: [] }
}

export function hasBookmark(routeKey, itemId, storage) {
  return getItemNotes(routeKey, itemId, storage).bookmarks.length > 0
}

export function toggleBookmark(routeKey, itemId, para = 0, storage) {
  const store = loadNotes(storage)
  const key = noteKey(routeKey, itemId)
  const e = entry(store, key, true)
  const i = e.bookmarks.findIndex((b) => b.para === para)
  let added
  if (i >= 0) { e.bookmarks.splice(i, 1); added = false } else {
    e.bookmarks.push({ id: `b${Date.now().toString(36)}${Math.floor(Math.random() * 999)}`, para, createdAt: Date.now() })
    added = true
  }
  if (!e.bookmarks.length && !e.highlights.length) delete store.items[key]
  persist(store, storage)
  notesTick.n++
  return added
}

export function removeBookmark(routeKey, itemId, bookmarkId, storage) {
  const store = loadNotes(storage)
  const key = noteKey(routeKey, itemId)
  const e = entry(store, key)
  if (!e) return false
  e.bookmarks = e.bookmarks.filter((b) => b.id !== bookmarkId)
  if (!e.bookmarks.length && !e.highlights.length) delete store.items[key]
  persist(store, storage)
  notesTick.n++
  return true
}

export function addHighlight(routeKey, itemId, { para, start, end, text, note = '' }, storage) {
  const p = Number(para), s = Math.max(0, Math.round(Number(start) || 0)), e = Math.max(0, Math.round(Number(end) || 0))
  if (!Number.isInteger(p) || p < 0 || e <= s) return null
  const store = loadNotes(storage)
  const key = noteKey(routeKey, itemId)
  const item = entry(store, key, true)
  const rec = {
    id: `h${Date.now().toString(36)}${Math.floor(Math.random() * 9999)}`,
    para: p, start: s, end: e, text: String(text ?? ''), note: String(note ?? '').slice(0, 500),
    createdAt: Date.now(),
  }
  // 合并同一段内完全重叠的旧划线
  item.highlights = item.highlights.filter((h) => !(h.para === p && h.start === s && h.end === e))
  item.highlights.push(rec)
  persist(store, storage)
  notesTick.n++
  return rec
}

export function updateHighlightNote(routeKey, itemId, id, note, storage) {
  const store = loadNotes(storage)
  const e = entry(store, noteKey(routeKey, itemId))
  if (!e) return false
  const h = e.highlights.find((x) => x.id === id)
  if (!h) return false
  h.note = String(note ?? '').slice(0, 500)
  persist(store, storage)
  notesTick.n++
  return true
}

export function removeHighlight(routeKey, itemId, id, storage) {
  const store = loadNotes(storage)
  const key = noteKey(routeKey, itemId)
  const e = entry(store, key)
  if (!e) return false
  e.highlights = e.highlights.filter((h) => h.id !== id)
  if (!e.bookmarks.length && !e.highlights.length) delete store.items[key]
  persist(store, storage)
  notesTick.n++
  return true
}

// 本路由下全部书签/划线，按篇归组（最近更新在前）
export function listRouteNotes(routeKey, titleOf, storage) {
  const store = loadNotes(storage)
  const out = []
  const prefix = `${routeKey}:`
  for (const [k, v] of Object.entries(store.items)) {
    if (!k.startsWith(prefix)) continue
    const itemId = k.slice(prefix.length)
    const title = typeof titleOf === 'function' ? titleOf(itemId) : itemId
    out.push({ itemId, title: title || itemId, bookmarks: [...v.bookmarks], highlights: [...v.highlights] })
  }
  return out
}

export function countRouteNotes(routeKey, storage) {
  const store = loadNotes(storage)
  let n = 0
  const prefix = `${routeKey}:`
  for (const [k, v] of Object.entries(store.items)) {
    if (!k.startsWith(prefix)) continue
    n += v.bookmarks.length + v.highlights.length
  }
  return n
}

export function exportNotesMarkdown(routeKey, titleOf, storage) {
  const groups = listRouteNotes(routeKey, titleOf, storage)
  const lines = []
  for (const g of groups) {
    lines.push(`## ${g.title}`)
    for (const b of g.bookmarks) lines.push(`- 🔖 书签（第 ${b.para + 1} 段）`)
    for (const h of g.highlights) {
      lines.push(`- > ${h.text}`)
      if (h.note) lines.push(`  - 想法：${h.note}`)
    }
    lines.push('')
  }
  return lines.join('\n').trim()
}

// 把一段纯文本按用户划线与搜索词渲染为安全 HTML（先转义，后包 <mark>）。
export function renderParagraphHtml(text, { highlights = [], query = '' } = {}) {
  const src = String(text ?? '')
  const len = src.length
  if (!len) return ''
  const hls = highlights
    .map((h) => ({ id: String(h.id || ''), start: Math.max(0, Math.min(len, Number(h.start) || 0)), end: Math.max(0, Math.min(len, Number(h.end) || 0)) }))
    .filter((h) => h.end > h.start)
    .sort((a, b) => a.start - b.start)
  const finds = []
  const q = String(query || '').trim().toLowerCase()
  if (q) {
    const low = src.toLowerCase()
    let i = 0
    while (i <= low.length - q.length) {
      const at = low.indexOf(q, i)
      if (at < 0) break
      finds.push({ start: at, end: at + q.length })
      i = at + q.length
    }
  }
  const bounds = new Set([0, len])
  for (const h of hls) { bounds.add(h.start); bounds.add(h.end) }
  for (const f of finds) { bounds.add(f.start); bounds.add(f.end) }
  const pts = [...bounds].sort((a, b) => a - b)
  let out = ''
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1]
    if (b <= a) continue
    const mid = (a + b) / 2
    const hl = hls.find((h) => h.start <= mid && h.end >= mid)
    const find = finds.find((f) => f.start <= mid && f.end >= mid)
    let seg = escapeHtml(src.slice(a, b))
    if (find) seg = `<mark class="r-find">${seg}</mark>`
    if (hl) seg = `<mark class="r-hl${hl.id ? '' : ''}"${hl.id ? ` data-hl="${escapeHtml(hl.id)}"` : ''}>${seg}</mark>`
    out += seg
  }
  return out
}
