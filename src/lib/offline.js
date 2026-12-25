// 离线内核管理（A-3）。与 public/sw.js 通过 postMessage 通信：
//  - precacheCores(groups) → 让 SW 把指定内核组拉进 CORE_CACHE
//  - coreStatus()          → 查询各内核组已缓存情况
//  - clearCores()          → 清空内核缓存
// 页面无需自己 fetch 大文件，进度由 SW 的 PRECACHE_PROGRESS 回传。

import { TOOLS_REGISTRY } from './tool-registry.js'

// 与 public/sw.js 的 CORE_GROUPS 一一对应：前半是 WASM/词库内核，
// 后半是原本散落在各页面按需加载的数据快照（诗文 / 中医经典），统一在首页预缓存。
// 展示文案走 i18n（offline.cores.*，五语齐全），体积按 mb 由 offline.sizeAbout 模板渲染，
// 避免面板里再出现写死的中文。
export const CORE_GROUPS_META = [
  { id: 'archive', labelKey: 'offline.cores.archive', mb: 1 },
  { id: 'dict', labelKey: 'offline.cores.dict', mb: 5.5 },
  { id: 'dict-en', labelKey: 'offline.cores.dictEn', mb: 21.7 },
  { id: 'pdf', labelKey: 'offline.cores.pdf', mb: 1.3 },
  { id: 'ocr', labelKey: 'offline.cores.ocr', mb: 13 },
  { id: 'ocr-lang', labelKey: 'offline.cores.ocrLang', mb: 16 },
  { id: 'media', labelKey: 'offline.cores.media', mb: 31 },
  { id: 'media-st', labelKey: 'offline.cores.mediaSt', mb: 31 },
  { id: 'mediapipe', labelKey: 'offline.cores.mediapipe', mb: 19, proOnly: true },
  { id: 'classics', labelKey: 'offline.cores.classics', mb: 0.6 },
  { id: 'classics-full', labelKey: 'offline.cores.classicsFull', mb: 12 },
  { id: 'tcm', labelKey: 'offline.cores.tcm', mb: 4.8 },
]

export const CORE_GROUP_IDS = CORE_GROUPS_META.map((g) => g.id)

// R3/R5：离线资源与工具的关联改为反查 Tool Registry。
// 不再在离线面板里手写"哪些工具用这个内核"，避免与工具目录漂移。

// 某内核组被哪些工具依赖（用于面板提示"预缓存后可离线使用 N 个工具"）。
export function toolsForResource(groupId) {
  return TOOLS_REGISTRY.filter((t) => (t.resourceIds || []).includes(groupId))
}

// 某工具的离线级别与所需资源（工具视图可据此提示"需下载 XX 内核"）。
export function offlineInfoForTool(route) {
  const t = TOOLS_REGISTRY.find((x) => x.route === route)
  return t ? { offlineLevel: t.offlineLevel, resourceIds: t.resourceIds } : null
}

export function swSupported() {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator
}

async function getReg() {
  if (!swSupported()) return null
  try { return await navigator.serviceWorker.ready } catch { return null }
}

// 统一的"发消息并等回包"辅助：按 type 过滤，超时兜底。
function requestOnce(reg, message, waitType, timeoutMs = 120000) {
  return new Promise((resolve) => {
    const sw = reg.active || navigator.serviceWorker.controller
    if (!sw) { resolve(null); return }
    let done = false
    const onMsg = (e) => {
      if (e.data && e.data.type === waitType) {
        done = true
        navigator.serviceWorker.removeEventListener('message', onMsg)
        resolve(e.data)
      }
    }
    navigator.serviceWorker.addEventListener('message', onMsg)
    sw.postMessage(message)
    setTimeout(() => {
      if (!done) { navigator.serviceWorker.removeEventListener('message', onMsg); resolve(null) }
    }, timeoutMs)
  })
}

// 主动预缓存：onProgress(payload) 收到 { done, total, bytes }。返回最终统计。
export async function precacheCores(groups, onProgress) {
  const reg = await getReg()
  if (!reg) return null
  const progressHandler = (e) => {
    if (e.data && e.data.type === 'PRECACHE_PROGRESS' && onProgress) onProgress(e.data)
  }
  navigator.serviceWorker.addEventListener('message', progressHandler)
  try {
    return await requestOnce(reg, { type: 'PRECACHE_CORES', groups }, 'PRECACHE_DONE')
  } finally {
    navigator.serviceWorker.removeEventListener('message', progressHandler)
  }
}

export async function coreStatus() {
  const reg = await getReg()
  if (!reg) return null
  const res = await requestOnce(reg, { type: 'CORE_STATUS' }, 'CORE_STATUS', 10000)
  return res ? res.groups : null
}

export async function clearCores() {
  const reg = await getReg()
  if (!reg) return null
  return requestOnce(reg, { type: 'CLEAR_CORES' }, 'CORES_CLEARED', 10000)
}

// 汇总：是否已有任何内核被缓存（用于首页"离线就绪"徽标）
export async function offlineReady() {
  const groups = await coreStatus()
  if (!groups) return false
  return Object.values(groups).some((g) => g.ready)
}
