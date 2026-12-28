// 阅读进度与续读记忆（localStorage，纯本地，异常静默降级）。
export const MEMORY_KEY = 'lf-reader-memory-v1'
export const MAX_ENTRIES = 30

export function computeScrollRatio(scrollY, docHeight, viewHeight) {
  const max = Math.max(0, docHeight - viewHeight)
  if (!(max > 0)) return 0
  const r = scrollY / max
  if (!Number.isFinite(r)) return 0
  return Math.min(1, Math.max(0, r))
}

export function restoreTarget(ratio, docHeight, viewHeight) {
  const r = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0
  return Math.round(r * Math.max(0, docHeight - viewHeight))
}

export function memKey(routeKey, bookKey) {
  return `${routeKey}::${bookKey || 'default'}`
}

function emptyStore() { return { version: 1, entries: {} } }

export function loadMemory(storage) {
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null)
    if (!store) return emptyStore()
    const raw = JSON.parse(store.getItem(MEMORY_KEY) || 'null')
    if (!raw || typeof raw !== 'object' || !raw.entries || typeof raw.entries !== 'object') return emptyStore()
    const entries = {}
    for (const [k, v] of Object.entries(raw.entries)) {
      if (!v || typeof v !== 'object') continue
      if (typeof v.itemId !== 'string' && typeof v.itemId !== 'number') continue
      entries[k] = {
        itemId: v.itemId,
        scrollRatio: Number.isFinite(Number(v.scrollRatio)) ? Math.min(1, Math.max(0, Number(v.scrollRatio))) : 0,
        updatedAt: Number(v.updatedAt) || 0,
      }
    }
    return { version: 1, entries }
  } catch {
    return emptyStore()
  }
}

function persist(store, storage) {
  try {
    const st = storage || (typeof localStorage !== 'undefined' ? localStorage : null)
    if (st) st.setItem(MEMORY_KEY, JSON.stringify(store))
  } catch { /* 配额 / 隐私模式忽略 */ }
}

export function getReading(routeKey, bookKey, storage) {
  const store = loadMemory(storage)
  return store.entries[memKey(routeKey, bookKey)] || null
}

export function saveReading(routeKey, bookKey, data, storage) {
  if (!data || data.itemId == null) return
  const store = loadMemory(storage)
  const k = memKey(routeKey, bookKey)
  store.entries[k] = {
    itemId: data.itemId,
    scrollRatio: Number.isFinite(Number(data.scrollRatio)) ? Math.min(1, Math.max(0, Number(data.scrollRatio))) : 0,
    updatedAt: Date.now(),
  }
  const keys = Object.keys(store.entries)
  if (keys.length > MAX_ENTRIES) {
    keys.sort((a, b) => (store.entries[a].updatedAt || 0) - (store.entries[b].updatedAt || 0))
    for (const old of keys.slice(0, keys.length - MAX_ENTRIES)) delete store.entries[old]
  }
  persist(store, storage)
}

export function clearReading(routeKey, bookKey, storage) {
  const store = loadMemory(storage)
  delete store.entries[memKey(routeKey, bookKey)]
  persist(store, storage)
}

export function getLastReading(routeKey, storage) {
  const store = loadMemory(storage)
  let best = null
  for (const [k, v] of Object.entries(store.entries)) {
    if (!k.startsWith(`${routeKey}::`)) continue
    if (!best || (v.updatedAt || 0) > (best.updatedAt || 0)) best = { ...v, bookKey: k.slice(routeKey.length + 2) }
  }
  return best
}
