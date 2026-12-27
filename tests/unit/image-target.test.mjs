// C1：图片目标 KB 压缩（纯函数二分/阶梯搜索）—— Node 单测，用 fake encoder 验证数学性质。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { searchEncodeSize } from '../../src/lib/image.js'

// size(q) = base * q^2（q 越小体积越小，单调）
const fakeEncode = (base) => async (q) => ({ size: Math.round(base * q * q) })

test('searchEncodeSize：目标可达时取满足条件的最大候选（画质优先），且 size ≤ target', async () => {
  const base = 1_000_000
  const targetBytes = 300_000 // q ≈ 0.5477
  const r = await searchEncodeSize(fakeEncode(base), { targetBytes, lo: 0.3, hi: 0.96 })
  assert.equal(r.met, true)
  assert.ok(r.size <= targetBytes, `size ${r.size} > target ${targetBytes}`)
  assert.ok(r.value > 0.3 && r.value <= 0.96)
  assert.ok(r.rounds <= 9, `轮次 ${r.rounds} 超过 9`)
  // 再高一点的候选应当破目标（近似取整后的上下界检查）
  const nextSize = Math.round(base * Math.pow(r.value + 0.05, 2))
  assert.ok(nextSize > targetBytes || r.value >= 0.96 - 0.004, '返回的候选并非满足条件的最高值')
})

test('searchEncodeSize：最高 quality 也达标时直接返回 hi', async () => {
  const r = await searchEncodeSize(fakeEncode(100_000), { targetBytes: 500_000, lo: 0.3, hi: 0.96 })
  assert.equal(r.met, true)
  assert.equal(r.value, 0.96)
  assert.ok(r.rounds <= 2)
})

test('searchEncodeSize：目标不可达时返回最小可达且 met=false，不抛错', async () => {
  const base = 1_000_000
  const targetBytes = 10_000 // 即使 q=0.3 也有 90000
  const r = await searchEncodeSize(fakeEncode(base), { targetBytes, lo: 0.3, hi: 0.96 })
  assert.equal(r.met, false)
  assert.equal(r.value, 0.3)
  assert.equal(r.size, Math.round(base * 0.09))
  assert.ok(r.rounds <= 9)
})

test('searchEncodeSize：PNG 色数阶梯（grid）取满足条件的最高色数，否则给最小色数', async () => {
  // 色数 → 体积近似单调：size = colors * 1000
  const enc = async (c) => ({ size: c * 1000 })
  const ok = await searchEncodeSize(enc, { targetBytes: 70_000, grid: [256, 128, 64, 32, 16, 8] })
  assert.equal(ok.met, true)
  assert.equal(ok.value, 64)
  const miss = await searchEncodeSize(enc, { targetBytes: 5_000, grid: [256, 128, 64, 32, 16, 8] })
  assert.equal(miss.met, false)
  assert.equal(miss.value, 8)
  assert.equal(miss.size, 8000)
})

test('searchEncodeSize：拒绝非法目标与非法区间', async () => {
  const enc = fakeEncode(1000)
  await assert.rejects(() => searchEncodeSize(enc, { targetBytes: 0 }), /目标大小无效/)
  await assert.rejects(() => searchEncodeSize(enc, { targetBytes: -10 }), /目标大小无效/)
  await assert.rejects(() => searchEncodeSize(enc, { targetBytes: NaN }), /目标大小无效/)
  await assert.rejects(() => searchEncodeSize(enc, { targetBytes: 1000, lo: 0.8, hi: 0.4 }), /搜索区间无效/)
  await assert.rejects(() => searchEncodeSize(enc, { targetBytes: 1000, lo: -0.1, hi: 0.5 }), /搜索区间无效/)
  await assert.rejects(() => searchEncodeSize(async () => ({ size: NaN }), { targetBytes: 1000 }), /无效大小/)
})
