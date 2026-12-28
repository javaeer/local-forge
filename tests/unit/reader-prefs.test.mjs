import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_PREFS, PREFS_KEY, THEMES, FONTS,
  sanitizePrefs, loadPrefs, updatePrefs, resetPrefs, prefs,
} from '../../src/lib/reader-prefs.js'

function mockStorage(init = {}) {
  const map = new Map(Object.entries(init))
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)) },
    removeItem: (k) => { map.delete(k) },
    _map: map,
  }
}

test('默认偏好：17px / 1.85 行高 / 36em 行宽 / 系统字体 / 跟随主题 / 两端对齐 / 首行缩进', () => {
  assert.deepEqual({ ...DEFAULT_PREFS }, {
    size: 17, leading: 1.85, measure: 36, font: 'system', theme: 'auto', align: 'justify', indent: true,
  })
  assert.deepEqual(THEMES, ['auto', 'paper', 'sepia', 'green', 'night'])
  assert.deepEqual(FONTS, ['system', 'serif', 'kai'])
})

test('sanitizePrefs：非法字段回退默认，越界值被夹取', () => {
  assert.deepEqual(sanitizePrefs(null), { ...DEFAULT_PREFS })
  assert.deepEqual(sanitizePrefs('oops'), { ...DEFAULT_PREFS })
  assert.deepEqual(sanitizePrefs({}), { ...DEFAULT_PREFS })
  const low = sanitizePrefs({ size: 2, leading: 0.5, measure: 5, font: 'comic', theme: 'neon', align: 'center', indent: 'yes' })
  assert.equal(low.size, 14)
  assert.equal(low.leading, 1.45)
  assert.equal(low.measure, 24)
  assert.equal(low.font, 'system')
  assert.equal(low.theme, 'auto')
  assert.equal(low.align, 'justify')
  assert.equal(low.indent, true)
  const high = sanitizePrefs({ size: 99, leading: 9, measure: 999 })
  assert.equal(high.size, 24)
  assert.equal(high.leading, 2.3)
  assert.equal(high.measure, 52)
  assert.equal(sanitizePrefs({ size: 18.6 }).size, 19)
  assert.equal(sanitizePrefs({ size: 'NaN' }).size, 17)
})

test('loadPrefs：缺省 / 坏 JSON / 只存部分字段都能安全回落', () => {
  assert.deepEqual(loadPrefs(mockStorage()), { ...DEFAULT_PREFS })
  assert.deepEqual(loadPrefs(mockStorage({ [PREFS_KEY]: '{oops' })), { ...DEFAULT_PREFS })
  const partial = loadPrefs(mockStorage({ [PREFS_KEY]: JSON.stringify({ size: 20, theme: 'night' }) }))
  assert.equal(partial.size, 20)
  assert.equal(partial.theme, 'night')
  assert.equal(partial.leading, 1.85)
  assert.deepEqual(loadPrefs({ getItem() { throw new Error('blocked') }, setItem() {} }), { ...DEFAULT_PREFS })
})

test('updatePrefs：写入存储、越界夹取、resetPrefs 回到默认', () => {
  const st = mockStorage()
  const next = updatePrefs({ size: 19, leading: 2.05, theme: 'paper', font: 'serif' }, st)
  assert.equal(next.size, 19)
  assert.equal(prefs.size, 19)
  assert.equal(prefs.theme, 'paper')
  const saved = JSON.parse(st.getItem(PREFS_KEY))
  assert.equal(saved.size, 19)
  assert.equal(saved.leading, 2.05)
  assert.equal(saved.theme, 'paper')
  assert.equal(saved.font, 'serif')
  // 越界
  const clamped = updatePrefs({ size: 100 }, st)
  assert.equal(clamped.size, 24)
  // 恢复默认
  resetPrefs(st)
  assert.deepEqual({ ...prefs }, { ...DEFAULT_PREFS })
  assert.deepEqual(JSON.parse(st.getItem(PREFS_KEY)), { ...DEFAULT_PREFS })
  // 写入失败不得抛出
  updatePrefs({ size: 18 }, { getItem: () => null, setItem() { throw new Error('quota') } })
  assert.equal(prefs.size, 18)
  resetPrefs(st)
})
