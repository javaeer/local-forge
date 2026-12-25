// 后台任务中心单测（阶段二 B-1/B-2）：数据层状态机 + 调度器并发/互斥。
// 调度器用注入的假 runner 测试，不触碰真实引擎；pump 手动驱动，避免依赖 Vue watch 的异步时序。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  enqueue, getTask, requestCancel, isCancelRequested, retry,
  clearDone, removeTask, allTasks, activeCount, _resetForTest as resetStore,
} from '../../src/lib/task-store.js'
import {
  pump, setRunner, setConcurrency, computeConcurrency, _resetForTest as resetDispatcher,
} from '../../src/lib/task-dispatcher.js'

const tick = () => new Promise((r) => setImmediate(r))

function setup(concurrency) {
  resetStore()
  resetDispatcher()
  setConcurrency(concurrency)
  const started = []
  const controls = []
  setRunner((task, hooks) => {
    started.push({ id: task.id, engine: task.engine, hooks })
    return new Promise((resolve, reject) => {
      controls.push({
        id: task.id,
        resolve: (v) => resolve(v || { result: null }),
        reject: (e) => reject(e),
      })
    })
  })
  return { started, controls }
}

test('computeConcurrency：按核数折算且封顶 [1,3]', () => {
  assert.equal(computeConcurrency(1), 1)
  assert.equal(computeConcurrency(2), 1)
  assert.equal(computeConcurrency(4), 3)
  assert.equal(computeConcurrency(16), 3)
  assert.equal(computeConcurrency(undefined), 3)
})

test('enqueue：任务入队为 queued，持有文件内存引用', () => {
  const { started, controls } = setup(3)
  const files = [{ name: 'a.png' }, { name: 'b.png' }]
  const t = enqueue({ tool: 'image-compress', engine: 'image', files, params: { quality: 0.8 }, label: '图' })
  assert.equal(t.status, 'queued')
  assert.equal(t.files.length, 2)
  assert.equal(t.files[0].name, 'a.png') // 内容保留，未序列化成字符串
  assert.equal(t.params.quality, 0.8)
  assert.equal(started.length, 0) // 未 pump 不启动
  assert.equal(activeCount.value, 1)
  assert.equal(getTask(t.id).id, t.id)
})

test('全局并发上限：3 个不同引擎任务同时 running，第 4 个排队', async () => {
  const { started, controls } = setup(3)
  enqueue({ tool: 'zip-pack', engine: 'zip', files: [{}] })
  enqueue({ tool: 'image-compress', engine: 'image', files: [{}] })
  enqueue({ tool: 'pdf-compress', engine: 'pdf', files: [{}] })
  enqueue({ tool: 'zip-pack', engine: 'zip', files: [{}] }) // 受同引擎限制，也不启动

  pump()
  assert.equal(started.length, 3, '最多启动 3 个')
  const runIds = allTasks.value.filter((t) => t.status === 'running').map((t) => t.id)
  assert.equal(runIds.length, 3)

  // 完成第一个 zip → 第 4 个 zip 因同引擎空闲而启动（runner 的 finally 里会自动 pump）
  controls[0].resolve()
  await new Promise((r) => setImmediate(r))
  assert.equal(started.length, 4)
})

test('同引擎互斥：两个同 engine 任务串行，前一个完成后后一个才启动', async () => {
  const { started, controls } = setup(3)
  enqueue({ tool: 'image-compress', engine: 'image', files: [{}], label: 'A' })
  enqueue({ tool: 'image-convert', engine: 'image', files: [{}], label: 'B' })

  pump()
  assert.equal(started.length, 1, '同引擎同时只跑一个')
  assert.equal(getTask(allTasks.value[0].id).status, 'running')
  assert.equal(getTask(allTasks.value[1].id).status, 'queued')

  controls[0].resolve()
  await new Promise((r) => setImmediate(r))
  assert.equal(started.length, 2, '前一个完成后后一个启动')
  assert.equal(getTask(allTasks.value[1].id).status, 'running')
})

test('任务完成后状态为 done 且写入 result', async () => {
  const { controls } = setup(2)
  const t = enqueue({ tool: 'zip-pack', engine: 'zip', files: [{}] })
  pump()
  const blob = { size: 123 }
  controls[0].resolve({ result: { name: 'out.zip', blob } })
  await tick()
  assert.equal(getTask(t.id).status, 'done')
  assert.equal(getTask(t.id).result.name, 'out.zip')
  assert.equal(getTask(t.id).progress, 1)
})

test('排队任务取消：状态 cancelled，不触发引擎调用', () => {
  const { started } = setup(1)
  // 先占满并发槽
  enqueue({ tool: 'zip-pack', engine: 'zip', files: [{}] })
  pump()
  const q = enqueue({ tool: 'image-compress', engine: 'image', files: [{}] })
  assert.equal(requestCancel(q.id), true)
  pump()
  assert.equal(getTask(q.id).status, 'cancelled')
  assert.equal(started.length, 1, '取消的任务没有被 runner 执行')
})

test('运行中取消：shouldCancel 置位，runner 结束后状态为 cancelled', async () => {
  const { started, controls } = setup(1)
  const t = enqueue({ tool: 'zip-pack', engine: 'zip', files: [{}] })
  pump()
  assert.equal(started[0].hooks.shouldCancel(), false)
  assert.equal(requestCancel(t.id), true)
  assert.equal(started[0].hooks.shouldCancel(), true)
  controls[0].resolve({ result: { name: 'x', blob: {} } })
  await tick()
  assert.equal(getTask(t.id).status, 'cancelled')
})

test('重试：error 任务可重置为 queued 并清空旧状态', async () => {
  const { controls } = setup(1)
  const t = enqueue({ tool: 'zip-pack', engine: 'zip', files: [{}] })
  pump()
  controls[0].reject(new Error('boom'))
  await tick()
  assert.equal(getTask(t.id).status, 'error')
  assert.match(getTask(t.id).error, /boom/)

  assert.equal(retry(t.id), true)
  assert.equal(getTask(t.id).status, 'queued')
  assert.equal(getTask(t.id).error, '')
  assert.equal(getTask(t.id).result, null)
  assert.equal(retry(t.id), false, '运行中/排队任务不可重试')
})

test('clearDone / removeTask 只清理已结束任务', async () => {
  const { controls } = setup(2)
  const running = enqueue({ tool: 'zip-pack', engine: 'zip', files: [{}] })
  const queued = enqueue({ tool: 'image-compress', engine: 'image', files: [{}] })
  pump()
  controls[0].resolve({ result: { name: 'a', blob: {} } })
  await tick()
  assert.equal(getTask(running.id).status, 'done')
  assert.equal(removeTask(running.id), true)
  assert.equal(removeTask(queued.id), false, '运行中任务不可移除')
  clearDone()
  assert.equal(allTasks.value.length, 1) // 仅剩仍在 running 的第二个任务
})

// —— 复核扩展：定点订阅通知 + task-runner 与 OPS 单一来源 ——
import { subscribe } from '../../src/lib/task-store.js'
import { installDispatcher } from '../../src/lib/task-dispatcher.js'
import { run as runTask, ENGINE_OF, runnerTools, engineOf } from '../../src/lib/task-runner.js'
import { OPS } from '../../src/lib/batch.js'

const PNG_1X1 = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
))

test('store 订阅：仅在入队与状态迁移时通知，进度写入不触发全量重扫', async () => {
  setup(1)
  let calls = 0
  const off = subscribe(() => { calls++ })
  try {
    const t = enqueue({ tool: 'zip-pack', engine: 'zip', files: [{}] })
    assert.equal(calls, 1, '入队通知一次')
    pump()
    const afterStart = calls
    // setStatus 仅更新 progress（状态不变）不应通知
    const { setStatus } = await import('../../src/lib/task-store.js')
    setStatus(t.id, 'running', { progress: 0.5 })
    assert.equal(calls, afterStart, '同状态进度更新不通知')
    // 状态迁移才通知
    setStatus(t.id, 'done', { progress: 1 })
    assert.equal(calls, afterStart + 1, '状态迁移通知一次')
  } finally {
    off()
  }
})

test('task-runner：工具表覆盖 batch.js 全部 OPS，引擎映射完整', () => {
  for (const id of Object.keys(OPS)) {
    assert.ok(runnerTools().includes(id), `task-runner 缺少 OPS：${id}`)
    assert.ok(ENGINE_OF[id], `缺少引擎映射：${id}`)
    assert.equal(engineOf(id), ENGINE_OF[id])
  }
  assert.equal(engineOf('unknown'), 'misc')
})

test('task-runner：复用 OPS 执行单文件与多文件，取消可中止，未知类型报错', async () => {
  const f1 = new File([PNG_1X1], 'a.png', { type: 'image/png' })
  const f2 = new File([PNG_1X1], 'b.png', { type: 'image/png' })
  const one = await runTask({ tool: 'exif-clean', files: [f1], params: {} })
  assert.ok(one.result && one.result.blob && /clean/.test(one.result.name), JSON.stringify(one.result && one.result.name))
  const many = await runTask({ tool: 'exif-clean', files: [f1, f2], params: {} })
  assert.equal(many.results.length, 2)
  assert.equal(many.results[0].src, 'a.png')

  let calls = 0
  const cancelled = await runTask({ tool: 'exif-clean', files: [f1, f2], params: {} }, {
    shouldCancel: () => { calls++; return calls > 1 },
  })
  assert.ok(cancelled.results.length < 2, '取消后不应跑完全部文件')

  await assert.rejects(() => runTask({ tool: 'nope', files: [f1] }), /未知任务类型/)
})

test('dispatcher 通过订阅自动启动入队任务（无需手动 pump）', async () => {
  resetStore()
  resetDispatcher()
  setConcurrency(3)
  const started = []
  setRunner(async (task) => { started.push(task.id); return { result: null } })
  installDispatcher()
  const t = enqueue({ tool: 'zip-pack', engine: 'zip', files: [{}] })
  await tick()
  assert.ok(started.includes(t.id), '订阅通知应自动触发 pump')
})
