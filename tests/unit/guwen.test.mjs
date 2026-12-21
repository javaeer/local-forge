import test from 'node:test'
import assert from 'node:assert/strict'
import { FUNCTION_WORDS, CONTENT_WORDS, LOANS, ANCIENT_MODERN } from '../../src/lib/guwen-words.js'
import { HUOYONG, PATTERNS, FIXED_PATTERNS, TRANS_RULES, TRANS_EXAMPLES } from '../../src/lib/guwen-syntax.js'
import { SEG_RULES, SEG_QUESTIONS, QUOTES, CULTURE, GENRES, GUWEN_EXAM } from '../../src/lib/guwen-culture.js'
import { lookup, findQuotes, selfTest } from '../../src/lib/guwen.js'
import { GUWEN_MESSAGES } from '../../src/lib/i18n.guwen.js'

test('虚词 18 个：字段完整、例句含该字、义项 ≥3', () => {
  assert.equal(FUNCTION_WORDS.length, 18)
  assert.equal(new Set(FUNCTION_WORDS.map((x) => x.ch)).size, 18)
  for (const f of FUNCTION_WORDS) {
    assert.ok(f.cls && f.tip, `${f.ch} 缺词性/提示`)
    assert.ok(f.uses.length >= 3, `${f.ch} 义项不足`)
    for (const u of f.uses) {
      assert.ok(u.def && u.ex && u.src, `${f.ch} 义项字段不全`)
      assert.ok(u.ex.includes(f.ch), `${f.ch} 例句不含该字：${u.ex}`)
    }
  }
})

test('多义实词 20 字：每字 ≥3 义项且例句含该字', () => {
  assert.equal(CONTENT_WORDS.length, 20)
  assert.equal(new Set(CONTENT_WORDS.map((x) => x.ch)).size, 20)
  for (const c of CONTENT_WORDS) {
    assert.ok(c.senses.length >= 3, `${c.ch} 义项不足`)
    for (const s of c.senses) {
      assert.ok(s.def && s.ex && s.src, `${c.ch} 字段不全`)
      assert.ok(s.ex.includes(c.ch), `${c.ch} 例句不含该字：${s.ex}`)
    }
  }
})

test('通假 18 组 / 古今异义 15 组：唯一且互不矛盾', () => {
  assert.equal(LOANS.length, 18)
  assert.equal(new Set(LOANS.map((x) => x.loan + '|' + x.orig)).size, 18)
  for (const l of LOANS) {
    assert.ok(l.ex.includes(l.loan), `${l.loan}—${l.orig} 例句缺借字`)
    assert.ok(l.note.length >= 4, `${l.loan} 说明过短`)
  }
  assert.equal(ANCIENT_MODERN.length, 15)
  assert.equal(new Set(ANCIENT_MODERN.map((x) => x.word)).size, 15)
  for (const a of ANCIENT_MODERN) {
    assert.ok(a.ancient && a.modern && a.ex && a.src, `${a.word} 字段不全`)
    assert.notEqual(a.ancient, a.modern, `${a.word} 古今义相同`)
  }
})

test('词类活用 7 类 / 特殊句式 7 类 / 固定结构 16 组', () => {
  assert.equal(HUOYONG.length, 7)
  for (const h of HUOYONG) {
    assert.ok(h.name && h.sign && h.examples.length >= 2, h.id)
    for (const e of h.examples) assert.ok(e.s && e.src && e.trans, h.id)
  }
  assert.equal(PATTERNS.length, 7)
  for (const p of PATTERNS) {
    assert.ok(p.name && p.formula && p.tip && p.markers.length >= 3, p.id)
    assert.ok(p.examples.length >= 2, p.id)
  }
  assert.equal(FIXED_PATTERNS.length, 16)
  assert.equal(new Set(FIXED_PATTERNS.map((x) => x.pattern)).size, 16)
})

test('翻译六字诀 6 条 / 对照 12 例', () => {
  assert.equal(TRANS_RULES.length, 6)
  assert.equal(new Set(TRANS_RULES.map((r) => r.key)).size, 6)
  assert.equal(TRANS_EXAMPLES.length, 12)
  assert.equal(new Set(TRANS_EXAMPLES.map((e) => e.id)).size, 12)
  for (const e of TRANS_EXAMPLES) {
    assert.ok(e.s && e.src && e.trans && e.points.length >= 2, e.id)
  }
})

test('断句 12 题：4 选项、删去斜线等于原句、答案解析完整', () => {
  assert.equal(SEG_RULES.length, 8)
  assert.equal(SEG_QUESTIONS.length, 12)
  assert.equal(new Set(SEG_QUESTIONS.map((q) => q.s)).size, 12)
  for (const q of SEG_QUESTIONS) {
    assert.equal(q.opts.length, 4, q.id)
    assert.equal(new Set(q.opts).size, 4, q.id + ' 选项重复')
    assert.ok(q.ans >= 0 && q.ans < 4, q.id + ' 答案越界')
    for (const o of q.opts) assert.equal(o.replace(/／/g, ''), q.s, q.id + ' 选项删去斜线应与题干一致')
    assert.ok(q.opts[q.ans].includes('／'), q.id + ' 正确答案应含断句斜线')
    assert.ok(q.exp.length >= 8, q.id + ' 解析过短')
  }
})

test('名句 30 条：6 主题各 5 条、唯一、检索正确', () => {
  assert.equal(QUOTES.length, 30)
  assert.equal(new Set(QUOTES.map((q) => q.text)).size, 30)
  for (const th of ['修身', '治学', '家国', '山水', '情志', '哲思']) {
    assert.equal(QUOTES.filter((q) => q.theme === th).length, 5, th)
  }
  for (const q of QUOTES) assert.ok(q.src && q.note.length >= 6, q.text)
  assert.equal(findQuotes('', '__all__').length, 30)
  assert.equal(findQuotes('', '山水').length, 5)
  const hit = findQuotes('先天下之忧而忧')
  assert.equal(hit.length, 1)
  assert.ok(hit[0].src.includes('岳阳楼记'))
})

test('文化常识 30 条 / 8 类 / 文体 8 种', () => {
  assert.equal(CULTURE.length, 30)
  assert.equal(new Set(CULTURE.map((c) => c.term)).size, 30)
  const cats = [...new Set(CULTURE.map((c) => c.cat))]
  assert.equal(cats.length, 8)
  for (const c of CULTURE) assert.ok(c.note.length >= 6, c.term)
  assert.equal(GENRES.length, 8)
  assert.equal(new Set(GENRES.map((g) => g.name)).size, 8)
  for (const g of GENRES) assert.ok(g.feature && g.example, g.name)
})

test('闯关测验 32 题：四关各 8 题、选项与解析完整', () => {
  const levels = Object.keys(GUWEN_EXAM)
  assert.deepEqual(levels.sort(), ['1', '2', '3', '4'])
  const ids = new Set()
  let total = 0
  for (const lv of levels) {
    assert.equal(GUWEN_EXAM[lv].length, 8, lv)
    for (const q of GUWEN_EXAM[lv]) {
      assert.ok(!ids.has(q.id), 'id 重复 ' + q.id)
      ids.add(q.id)
      assert.ok(q.opts.length >= 3 && new Set(q.opts).size === q.opts.length, q.id)
      assert.ok(q.ans >= 0 && q.ans < q.opts.length, q.id)
      assert.ok(q.exp.length >= 6, q.id)
      total++
    }
  }
  assert.equal(total, 32)
})

test('lookup：命中虚词/实词/通假/古今异义，未收录返回 null', () => {
  const zhi = lookup('之')
  assert.ok(zhi && zhi.hits.some((h) => h.kind === 'function'))
  assert.equal(zhi.hits.find((h) => h.kind === 'function').data.ch, '之')
  assert.equal(lookup('之').hits.filter((h) => h.kind === 'function').length, 1, '命中不应重复')
  const shuo = lookup('说')
  assert.ok(shuo && shuo.hits.some((h) => h.kind === 'content') && shuo.hits.some((h) => h.kind === 'loan'))
  const loanByOrig = lookup('悦')
  assert.ok(loanByOrig && loanByOrig.hits.some((h) => h.kind === 'loan' && h.data.orig === '悦'))
  const wife = lookup('妻子')
  assert.ok(wife && wife.hits.some((h) => h.kind === 'modern'))
  assert.equal(lookup('龘'), null)
  assert.equal(lookup(''), null)
  assert.equal(lookup(null), null)
})

test('内核自检全绿', () => {
  const r = selfTest()
  assert.equal(r.ok, true, JSON.stringify(r.items.filter((i) => !i.ok)))
  assert.equal(r.passed, r.total)
  assert.ok(r.total >= 15)
})

test('五语文案键集一致，无空值', () => {
  const locales = Object.keys(GUWEN_MESSAGES)
  assert.deepEqual(locales, ['zh-CN', 'en', 'ja-JP', 'ko-KR', 'es-ES'])
  const base = Object.keys(GUWEN_MESSAGES['zh-CN'].gg).sort()
  for (const loc of locales) {
    const keys = Object.keys(GUWEN_MESSAGES[loc].gg).sort()
    assert.deepEqual(keys, base, loc + ' 键集不一致')
    for (const k of keys) {
      assert.ok(String(GUWEN_MESSAGES[loc].gg[k]).trim().length > 0, `${loc}.${k} 为空`)
    }
  }
})
