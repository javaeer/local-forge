import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MEMORY_KEY, MAX_ENTRIES,
  computeScrollRatio, restoreTarget, memKey, loadMemory, getReading, saveReading, clearReading, getLastReading,
} from '../../src/lib/reader-memory.js'

function mockStorage(init = {}) {
  const map = new Map(Object.entries(init))
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)) },
    _map: map,
  }
}

test('computeScrollRatio：短文/无滚动为 0，滚动比例被夹到 [0,1]', () => {
  assert.equal(computeScrollRatio(0, 500, 900), 0)
  assert.equal(computeScrollRatio(100, 800, 800), 0)
  assert.equal(computeScrollRatio(0, 1800, 900), 0)
  assert.equal(computeScrollRatio(450, 1800, 900), 0.5)
  assert.equal(computeScrollRatio(900, 1800, 900), 1)
  assert.equal(computeScrollRatio(5000, 1800, 900), 1)
  assert.equal(computeScrollRatio(-50, 1800, 900), 0)
  assert.equal(computeScrollRatio(NaN, 1800, 900), 0)
})

test('restoreTarget：按比例还原到文档滚动区间，非法值回落 0', () => {
  assert.equal(restoreTarget(0.5, 1800, 900), 450)
  assert.equal(restoreTarget(0, 1800, 900), 0)
  assert.equal(restoreTarget(1, 1800, 900), 900)
  assert.equal(restoreTarget(2, 1800, 900), 900)
  assert.equal(restoreTarget(-1, 1800, 900), 0)
  assert.equal(restoreTarget(NaN, 1800, 900), 0)
  assert.equal(restoreTarget(0.5, 800, 900), 0)
  // 还原后 scrollY 之比 ≈ 原比例
  const y = restoreTarget(0.42, 4000, 900)
  assert.ok(Math.abs(computeScrollRatio(y, 4000, 900) - 0.42) < 1e-6)
})

test('读写往返：按 路由::书 分桶，滚动比例夹取', () => {
  const st = mockStorage()
  saveReading('/classics', 'tang', { itemId: 'p-1', scrollRatio: 0.42 }, st)
  const got = getReading('/classics', 'tang', st)
  assert.equal(got.itemId, 'p-1')
  assert.equal(got.scrollRatio, 0.42)
  assert.ok(got.updatedAt > 0)
  // 不同书互不干扰
  assert.equal(getReading('/classics', 'song', st), null)
  saveReading('/classics', 'song', { itemId: 'p-9', scrollRatio: 9 }, st)
  assert.equal(getReading('/classics', 'song', st).scrollRatio, 1)
  // 清空
  clearReading('/classics', 'tang', st)
  assert.equal(getReading('/classics', 'tang', st), null)
  assert.equal(memKey('/classics', 'song'), '/classics::song')
})

test('坏数据容错：JSON 损坏 / 结构不对都当作空记忆', () => {
  assert.deepEqual(loadMemory(mockStorage({ [MEMORY_KEY]: '{' })), { version: 1, entries: {} })
  assert.deepEqual(loadMemory(mockStorage({ [MEMORY_KEY]: JSON.stringify({ entries: [] }) })), { version: 1, entries: {} })
  const mixed = loadMemory(mockStorage({
    [MEMORY_KEY]: JSON.stringify({
      version: 1,
      entries: {
        'a::b': { itemId: 'x', scrollRatio: 'bad', updatedAt: 3 },
        'bad': { foo: 1 },
      },
    }),
  }))
  assert.equal(mixed.entries['a::b'].itemId, 'x')
  assert.equal(mixed.entries['a::b'].scrollRatio, 0)
  assert.equal(mixed.entries.bad, undefined)
})

test('getLastReading：同一路由取最近更新的一条', () => {
  const st = mockStorage()
  saveReading('/classics', 'tang', { itemId: 'a', scrollRatio: 0.1 }, st)
  saveReading('/classics', 'song', { itemId: 'b', scrollRatio: 0.2 }, st)
  // 手动调时间，保证顺序确定
  const store = JSON.parse(st.getItem(MEMORY_KEY))
  store.entries['/classics::tang'].updatedAt = 100
  store.entries['/classics::song'].updatedAt = 200
  st.setItem(MEMORY_KEY, JSON.stringify(store))
  const last = getLastReading('/classics', st)
  assert.equal(last.bookKey, 'song')
  assert.equal(last.itemId, 'b')
  assert.equal(getLastReading('/chants', st), null)
})

test('LRU：最多保留 MAX_ENTRIES 条，超出的最旧条目被淘汰', () => {
  const st = mockStorage()
  for (let i = 0; i < MAX_ENTRIES + 5; i++) {
    saveReading('/classics', `b${i}`, { itemId: `i${i}`, scrollRatio: 0.5 }, st)
    const store = JSON.parse(st.getItem(MEMORY_KEY))
    store.entries[`/classics::b${i}`].updatedAt = 1000 + i
    st.setItem(MEMORY_KEY, JSON.stringify(store))
  }
  const mem = loadMemory(st)
  assert.equal(Object.keys(mem.entries).length, MAX_ENTRIES)
  assert.equal(mem.entries['/classics::b0'], undefined)
  assert.ok(mem.entries[`/classics::b${MAX_ENTRIES + 4}`])
})
