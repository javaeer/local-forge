import { reactive } from 'vue'

// 全局轻提示队列：同文案 1.5s 去重、最多同屏 3 条、错误停留 6s、可带一个动作按钮。
export const toasts = reactive([])
let seq = 0
const DEDUPE_MS = 1500
const MAX_VISIBLE = 3

function ttlOf(type) {
  return type === 'err' ? 6000 : type === 'info' ? 3200 : 2600
}

export function pushToast(type, text, opts = {}) {
  const now = Date.now()
  const dup = toasts.find((t) => !t.leaving && t.type === type && t.text === text && now - t.at < DEDUPE_MS)
  if (dup) return dup.id
  while (toasts.length >= MAX_VISIBLE) {
    const oldest = toasts.find((t) => !t.leaving) || toasts[0]
    if (!oldest) break
    toasts.splice(toasts.indexOf(oldest), 1)
  }
  const id = ++seq
  const t = { id, type, text, leaving: false, at: now, action: opts.action || null }
  toasts.push(t)
  const ttl = opts.ttl || ttlOf(type)
  setTimeout(() => dismissToast(id), ttl)
  return id
}

export function dismissToast(id) {
  const i = toasts.findIndex((t) => t.id === id)
  if (i === -1) return
  if (toasts[i].leaving) return
  toasts[i].leaving = true
  setTimeout(() => {
    const j = toasts.findIndex((t) => t.id === id)
    if (j !== -1) toasts.splice(j, 1)
  }, 200)
}

export function clearToasts() {
  toasts.splice(0, toasts.length)
}
