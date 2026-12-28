import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  NOTES_KEY, getItemNotes, hasBookmark, toggleBookmark, removeBookmark,
  addHighlight, updateHighlightNote, removeHighlight, listRouteNotes, countRouteNotes,
  exportNotesMarkdown, renderParagraphHtml, escapeHtml,
} from '../../src/lib/reader-notes.js'

function mockStorage(init = {}) {
  const map = new Map(Object.entries(init))
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)) },
    _map: map,
  }
}

test('书签：切换增删、按路由/篇隔离、清空后不留空条目', () => {
  const st = mockStorage()
  assert.equal(hasBookmark('/classics', 'p1', st), false)
  assert.equal(toggleBookmark('/classics', 'p1', 0, st), true)
  assert.equal(hasBookmark('/classics', 'p1', st), true)
  assert.equal(toggleBookmark('/classics', 'p1', 0, st), false)
  assert.equal(hasBookmark('/classics', 'p1', st), false)
  assert.equal(countRouteNotes('/classics', st), 0)
  // 同篇不同段可并存
  toggleBookmark('/classics', 'p1', 1, st)
  toggleBookmark('/classics', 'p1', 2, st)
  assert.equal(getItemNotes('/classics', 'p1', st).bookmarks.length, 2)
  const first = getItemNotes('/classics', 'p1', st).bookmarks[0]
  assert.equal(removeBookmark('/classics', 'p1', first.id, st), true)
  assert.equal(getItemNotes('/classics', 'p1', st).bookmarks.length, 1)
  assert.equal(getItemNotes('/chants', 'p1', st).bookmarks.length, 0)
})

test('划线：偏移校验（空/反向/负数段号拒绝），可写想法、可删除', () => {
  const st = mockStorage()
  assert.equal(addHighlight('/classics', 'p1', { para: 0, start: 5, end: 5, text: 'x' }, st), null)
  assert.equal(addHighlight('/classics', 'p1', { para: 0, start: 9, end: 3, text: 'x' }, st), null)
  assert.equal(addHighlight('/classics', 'p1', { para: -1, start: 0, end: 2, text: 'x' }, st), null)
  const rec = addHighlight('/classics', 'p1', { para: 1, start: 2, end: 6, text: '明月' }, st)
  assert.ok(rec && rec.id)
  assert.equal(getItemNotes('/classics', 'p1', st).highlights.length, 1)
  // 同段完全重叠的旧划线被合并（去重）
  const dup = addHighlight('/classics', 'p1', { para: 1, start: 2, end: 6, text: '明月' }, st)
  assert.equal(getItemNotes('/classics', 'p1', st).highlights.length, 1)
  assert.equal(getItemNotes('/classics', 'p1', st).highlights[0].id, dup.id)
  // 写想法
  assert.equal(updateHighlightNote('/classics', 'p1', dup.id, '思乡', st), true)
  assert.equal(getItemNotes('/classics', 'p1', st).highlights[0].note, '思乡')
  // 删除
  assert.equal(removeHighlight('/classics', 'p1', dup.id, st), true)
  assert.equal(getItemNotes('/classics', 'p1', st).highlights.length, 0)
  assert.equal(countRouteNotes('/classics', st), 0)
})

test('坏数据容错：损坏 JSON / 非法条目被丢弃', () => {
  assert.deepEqual(getItemNotes('/classics', 'p1', mockStorage({ [NOTES_KEY]: 'not json' })), { bookmarks: [], highlights: [] })
  const st = mockStorage({
    [NOTES_KEY]: JSON.stringify({
      version: 1,
      items: {
        '/classics:p1': {
          bookmarks: [{ para: 0, id: 'b1' }, { para: 'x' }],
          highlights: [{ para: 0, start: 0, end: 2, text: 'ok' }, { para: 0, start: 3, end: 1 }, null],
        },
        '/classics:empty': { bookmarks: [], highlights: [] },
      },
    }),
  })
  const got = getItemNotes('/classics', 'p1', st)
  assert.equal(got.bookmarks.length, 1)
  assert.equal(got.highlights.length, 1)
  assert.equal(countRouteNotes('/classics', st), 2)
})

test('导出 Markdown：含篇名、划线原文与想法', () => {
  const st = mockStorage()
  toggleBookmark('/classics', 'p1', 0, st)
  addHighlight('/classics', 'p1', { para: 1, start: 0, end: 4, text: '床前明月光', note: '起句' }, st)
  const md = exportNotesMarkdown('/classics', (id) => `篇目-${id}`, st)
  assert.match(md, /## 篇目-p1/)
  assert.match(md, /床前明月光/)
  assert.match(md, /想法：起句/)
  assert.match(md, /书签/)
  const list = listRouteNotes('/classics', (id) => `篇目-${id}`, st)
  assert.equal(list.length, 1)
  assert.equal(list[0].title, '篇目-p1')
})

test('renderParagraphHtml：先转义后包 mark，用户内容不可注入', () => {
  const evil = '<img src=x onerror=alert(1)> <script>alert(2)</script>'
  const html = renderParagraphHtml(evil, {})
  assert.ok(!/<img|<script/i.test(html), '用户文本必须被转义')
  assert.ok(html.includes('&lt;script&gt;'))
  // 划线只影响包裹，不改变文本内容
  const hl = renderParagraphHtml('床前明月光，疑是地上霜。', { highlights: [{ id: 'h1', start: 0, end: 5 }] })
  assert.ok(hl.includes('<mark class="r-hl" data-hl="h1">床前明月光</mark>'))
  assert.ok(hl.includes('，疑是地上霜。'))
  // 与搜索命中重叠：两层 mark，且剩余文本仍在
  const both = renderParagraphHtml('床前明月光', { highlights: [{ id: 'h1', start: 0, end: 5 }], query: '明月' })
  assert.match(both, /r-hl/)
  assert.match(both, /r-find/)
  assert.equal(both.replace(/<[^>]+>/g, ''), '床前明月光')
  // 越界划线被夹取，不会把整段包乱
  const clamped = renderParagraphHtml('abc', { highlights: [{ id: 'h', start: -5, end: 99 }] })
  assert.equal(clamped.replace(/<[^>]+>/g, ''), 'abc')
  assert.equal(renderParagraphHtml('', {}), '')
  assert.equal(escapeHtml(`<&>"'`), '&lt;&amp;&gt;&quot;&#39;')
})
