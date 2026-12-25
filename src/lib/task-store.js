// 后台任务中心 · 数据层（阶段二 B-1）。
//
// 目标：把「视图 = 任务 = 一个进程」解耦成「视图（可卸载）→ 任务（跟随 SPA）」。
// 关键约束（产品红线）：任务对象里的 files 是 File/Blob 的内存引用，绝不序列化、
// 绝不写 localStorage/resume.js。刷新页面任务即清空——与 workflow.js 的内存叙事一致。
//
// 任务对象结构：
//   { id, tool, engine, files, params, status, progress, result:{name,blob}|null,
//     results:[{name,blob}]|null, error, label, ts, createdAt }
// status: queued | running | done | error | cancelled
import { ref, computed } from 'vue'

const tasks = ref([])
let seq = 0

// 定点通知：只在入队 / 状态迁移时通知调度器，进度更新不触发全量扫描
// （旧实现用 watch(allTasks, ..., { deep: true })，每次进度写入都会重扫整个队列）。
const listeners = new Set()
function emit() {
  for (const fn of listeners) {
    try { fn() } catch { /* 订阅方异常不影响状态机 */ }
  }
}
export function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function nextId() { return 'task-' + (++seq) + '-' + Date.now().toString(36) }

// 投递任务：只保留内存引用，不碰任何持久化。
export function enqueue({ tool, engine, files, params = {}, label = '', single = true }) {
  const task = {
    id: nextId(),
    tool,
    engine,
    files: Array.from(files),
    params: { ...params },
    status: 'queued',
    progress: 0,
    result: null,
    results: null,
    error: '',
    label,
    single,
    ts: Date.now(),
  }
  tasks.value.push(task)
  emit()
  return task
}

export function getTask(id) { return tasks.value.find((t) => t.id === id) || null }

export function setStatus(id, status, patch = {}) {
  const t = getTask(id)
  if (!t) return
  const prev = t.status
  t.status = status
  if ('progress' in patch) t.progress = patch.progress
  if ('result' in patch) t.result = patch.result
  if ('results' in patch) t.results = patch.results
  if ('error' in patch) t.error = patch.error
  if (status !== prev) emit()
}

export function setProgress(id, ratio) {
  const t = getTask(id)
  if (t) t.progress = Math.max(0, Math.min(1, Number(ratio) || 0))
}

// 取消：仅排队任务可立即取消；运行中任务标记 cancelRequested，由 runner 协作停止。
export function requestCancel(id) {
  const t = getTask(id)
  if (!t) return false
  if (t.status === 'queued') {
    t.status = 'cancelled'
    return true
  }
  if (t.status === 'running') {
    t.cancelRequested = true
    return true
  }
  return false
}

export function isCancelRequested(id) {
  const t = getTask(id)
  return !!(t && t.cancelRequested)
}

// 重试：把 error/cancelled 任务重置为 queued，并清空旧结果与取消标记。
export function retry(id) {
  const t = getTask(id)
  if (!t || (t.status !== 'error' && t.status !== 'cancelled')) return false
  t.status = 'queued'
  t.progress = 0
  t.result = null
  t.results = null
  t.error = ''
  t.cancelRequested = false
  emit()
  return true
}

export function clearDone() {
  tasks.value = tasks.value.filter((t) => t.status === 'queued' || t.status === 'running')
}

export function removeTask(id) {
  const t = getTask(id)
  if (!t || t.status === 'queued' || t.status === 'running') return false
  tasks.value = tasks.value.filter((x) => x.id !== id)
  return true
}

export function clearAll() {
  // 运行中的任务不强制清除（避免悬空回调）；排队任务直接丢弃。
  tasks.value = tasks.value.filter((t) => t.status === 'running')
}

export const allTasks = computed(() => tasks.value)
export const activeCount = computed(() => tasks.value.filter((t) => t.status === 'queued' || t.status === 'running').length)
export const doneCount = computed(() => tasks.value.filter((t) => t.status === 'done').length)
export const pendingTasks = computed(() => tasks.value.filter((t) => t.status === 'queued'))

// 会话结束/刷新：内存态自然释放，这里仅提供显式清空入口（供测试断言）。
export function _resetForTest() { tasks.value = []; seq = 0 }
