// 后台任务中心 · 调度层（阶段二 B-2）。
//
// 核心：跨引擎可并行、同引擎串行。
//   1) 全局并发上限 CONCURRENCY（按 CPU 核数折算但封顶 3，wasm 内核吃内存，宁少勿 OOM）；
//   2) 同 engine 互斥——现有 ffmpeg/Tesseract/PDF 都是引擎层单例 worker，
//      并发调用会互相覆盖/排队，因此同一 engine 同时只跑一个，其余 queued。
//
// 调度器通过订阅 store 的变化驱动（enqueue / 任务结束都会触发 pump）。
// runner 可注入（setRunner），便于单测用假任务验证并发行为而不触碰真实引擎。
import { watch } from 'vue'
import { allTasks, pendingTasks, setStatus, isCancelRequested } from './task-store.js'

// 全局并发上限：hardwareConcurrency 在 node 测试下可能缺失，回退 4。
export function computeConcurrency(hc) {
  const n = Number(hc) || 4
  return Math.max(1, Math.min(3, n - 1))
}
let CONCURRENCY = computeConcurrency(typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4)

let runner = null
let watcherInstalled = false
const runningIds = new Set()

// 注入执行函数：(task, hooks) => Promise<{ result, results }>
// hooks: { onProgress(ratio), shouldCancel() }
export function setRunner(fn) { runner = fn }

// 注入并发上限（仅测试用；生产用 navigator 折算值）。
export function setConcurrency(n) { CONCURRENCY = Math.max(1, Number(n) || 1) }

async function execute(task) {
  runningIds.add(task.id)
  setStatus(task.id, 'running')
  try {
    const out = await runner(task, {
      onProgress: (r) => setStatus(task.id, 'running', { progress: r }),
      shouldCancel: () => isCancelRequested(task.id),
    })
    if (isCancelRequested(task.id)) {
      setStatus(task.id, 'cancelled')
    } else {
      setStatus(task.id, 'done', { progress: 1, ...out })
    }
  } catch (e) {
    setStatus(task.id, 'error', { error: (e && e.message) || String(e) })
  } finally {
    runningIds.delete(task.id)
    pump() // 一个任务结束（任何结局）都尝试推进队列
  }
}

// 扫描队列，挑出「可运行」任务：
//   - 未超过全局并发上限
//   - 其 engine 当前没有 running 任务（同引擎互斥）
export function pump() {
  if (!runner) return
  let slots = CONCURRENCY - runningIds.size
  if (slots <= 0) return

  const runningEngines = new Set()
  for (const id of runningIds) {
    const t = allTasks.value.find((x) => x.id === id)
    if (t) runningEngines.add(t.engine)
  }

  for (const task of pendingTasks.value) {
    if (slots <= 0) break
    if (runningEngines.has(task.engine)) continue
    runningEngines.add(task.engine) // 占住引擎名额，保证同批不重复选中
    slots--
    execute(task) // 不 await：并行启动
  }
}

// 安装监听：订阅 store 的 tasks 变化。用 Vue watch 而非回调，避免 store 反向依赖 dispatcher。
export function installDispatcher() {
  if (watcherInstalled) return
  watcherInstalled = true
  watch(allTasks, () => pump(), { deep: true })
  pump()
}

// 测试辅助：重置内部状态（不触碰 store）。
export function _resetForTest() {
  runningIds.clear()
  runner = null
}
