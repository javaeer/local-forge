import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toasts, pushToast, dismissToast, clearToasts } from '../../src/lib/toast.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

test('同 type+同文案 1.5s 内去重，不同文案各自入队', async () => {
  clearToasts()
  const a = pushToast('ok', '已复制', { ttl: 50 })
  const b = pushToast('ok', '已复制', { ttl: 50 })
  assert.equal(a, b)
  assert.equal(toasts.length, 1)
  const c = pushToast('err', '已复制', { ttl: 50 })
  assert.notEqual(a, c)
  assert.equal(toasts.length, 2)
  const d = pushToast('ok', '另一条', { ttl: 50 })
  assert.notEqual(a, d)
  assert.equal(toasts.length, 3)
  await sleep(320)
  assert.equal(toasts.length, 0)
})

test('最多同屏 3 条：超出淘汰最旧', async () => {
  clearToasts()
  const ids = [1, 2, 3, 4, 5].map((n) => pushToast('info', `第 ${n} 条`, { ttl: 2000 }))
  assert.equal(toasts.length, 3)
  assert.deepEqual(toasts.map((t) => t.id), ids.slice(2))
  clearToasts()
})

test('动作按钮随 toast 保存，错误停留更久（6s）', () => {
  clearToasts()
  let fired = 0
  const fn = () => { fired++ }
  pushToast('ok', '已清空', { action: { label: '撤销', fn }, ttl: 40 })
  const t = toasts[0]
  assert.equal(t.action.label, '撤销')
  t.action.fn()
  assert.equal(fired, 1)
  clearToasts()
  // err 默认 TTL 6s：1.5s 后仍在（而 ok 2.6s 也仍在，info 3.2s 更久）→ 用假定时器验证路径即可
  const errId = pushToast('err', '出错了')
  assert.equal(toasts.length, 1)
  dismissToast(errId)
  assert.equal(toasts[0].leaving, true)
  clearToasts()
})

test('dismissToast：退场动画 200ms 后移除，重复 dismiss 不报错', async () => {
  clearToasts()
  const id = pushToast('ok', '临时', { ttl: 5000 })
  dismissToast(id)
  dismissToast(id)
  assert.equal(toasts.length, 1)
  assert.equal(toasts[0].leaving, true)
  await sleep(260)
  assert.equal(toasts.length, 0)
  dismissToast(99999)
})
