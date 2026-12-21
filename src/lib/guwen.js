// 古汉语工作台 · L1 内核（纯函数、零 DOM、零依赖、Node 可单测）
// 边界：只做内置字词/句式/文化条目的查表与例库检索，不对任意文言文自动翻译、自动断句。

import { FUNCTION_WORDS, CONTENT_WORDS, LOANS, ANCIENT_MODERN } from './guwen-words.js'
import { HUOYONG, PATTERNS, FIXED_PATTERNS, TRANS_RULES, TRANS_EXAMPLES } from './guwen-syntax.js'
import { SEG_RULES, SEG_QUESTIONS, QUOTES, CULTURE, GENRES, GUWEN_EXAM } from './guwen-culture.js'

function norm(s) {
  return String(s == null ? '' : s).trim()
}

// 字词速查：命中虚词 / 实词 / 通假（借字或本字）/ 古今异义之一或多项；未收录返回 null。
export function lookup(text) {
  const w = norm(text)
  if (!w) return null
  const hits = []
  const fw = FUNCTION_WORDS.find((x) => x.ch === w)
  if (fw) hits.push({ kind: 'function', label: '虚词', data: fw })
  const cw = CONTENT_WORDS.find((x) => x.ch === w)
  if (cw) hits.push({ kind: 'content', label: '多义实词', data: cw })
  const loans = LOANS.filter((x) => x.loan === w || x.orig === w)
  for (const l of loans) hits.push({ kind: 'loan', label: `通假（${l.loan}—${l.orig}）`, data: l })
  const am = ANCIENT_MODERN.filter((x) => x.word === w)
  for (const a of am) hits.push({ kind: 'modern', label: '古今异义', data: a })
  return hits.length ? { query: w, hits } : null
}

// 名句检索：按主题或原文关键词（只在内置 30 条中查，不做全文语义搜索）。
export function findQuotes(keyword, theme) {
  const k = norm(keyword)
  return QUOTES.filter((q) => {
    if (theme && theme !== '__all__' && q.theme !== theme) return false
    return !k || q.text.includes(k) || q.src.includes(k) || q.note.includes(k)
  })
}

export function selfTest() {
  const items = []
  const T = (id, title, fn) => {
    try { items.push({ id, title, ok: true, detail: String(fn()) }) }
    catch (e) { items.push({ id, title, ok: false, error: { message: e.message } }) }
  }

  T('func-words', '虚词 18 个，每字 ≥3 义项且例句可核对', () => {
    if (FUNCTION_WORDS.length !== 18) throw new Error('应为 18 个，实际 ' + FUNCTION_WORDS.length)
    if (new Set(FUNCTION_WORDS.map((x) => x.ch)).size !== 18) throw new Error('虚词有重复')
    for (const f of FUNCTION_WORDS) {
      if (!f.cls || !f.tip) throw new Error(`${f.ch}: 缺词性或提示`)
      if (f.uses.length < 3) throw new Error(`${f.ch}: 义项不足 3`)
      for (const u of f.uses) {
        if (!u.def || !u.ex || !u.src) throw new Error(`${f.ch}: 义项字段不全`)
        if (!u.ex.includes(f.ch)) throw new Error(`${f.ch}: 例句未含该字`)
      }
    }
    return '18 字 / 68 义项'
  })

  T('content-words', '多义实词 20 字，每字 ≥3 义项', () => {
    if (CONTENT_WORDS.length !== 20) throw new Error('应为 20 字，实际 ' + CONTENT_WORDS.length)
    if (new Set(CONTENT_WORDS.map((x) => x.ch)).size !== 20) throw new Error('实词有重复')
    for (const c of CONTENT_WORDS) {
      if (c.senses.length < 3) throw new Error(`${c.ch}: 义项不足 3`)
      for (const s of c.senses) {
        if (!s.def || !s.ex || !s.src) throw new Error(`${c.ch}: 义项字段不全`)
        if (!s.ex.includes(c.ch)) throw new Error(`${c.ch}: 例句未含该字`)
      }
    }
    return '20 字 / 75 义项'
  })

  T('loans', '通假字 18 组，借字必见于例句', () => {
    if (LOANS.length !== 18) throw new Error('应为 18 组，实际 ' + LOANS.length)
    if (new Set(LOANS.map((x) => x.loan + '|' + x.orig)).size !== 18) throw new Error('通假有重复')
    for (const l of LOANS) {
      if (!l.loan || !l.orig || !l.ex || !l.src || !l.note) throw new Error('通假字段不全')
      if (!l.ex.includes(l.loan)) throw new Error(`${l.loan}—${l.orig}: 例句未含借字`)
    }
    return '18 组'
  })

  T('ancient-modern', '古今异义 15 组', () => {
    if (ANCIENT_MODERN.length !== 15) throw new Error('应为 15 组，实际 ' + ANCIENT_MODERN.length)
    if (new Set(ANCIENT_MODERN.map((x) => x.word)).size !== 15) throw new Error('古今异义有重复')
    for (const a of ANCIENT_MODERN) {
      if (!a.ancient || !a.modern || !a.ex || !a.src) throw new Error(`${a.word}: 字段不全`)
      if (a.ancient === a.modern) throw new Error(`${a.word}: 古今义相同`)
    }
    return '15 组'
  })

  T('huoyong', '词类活用 7 类，每类 ≥2 例', () => {
    if (HUOYONG.length !== 7) throw new Error('应为 7 类，实际 ' + HUOYONG.length)
    for (const h of HUOYONG) {
      if (!h.name || !h.sign || !h.examples || h.examples.length < 2) throw new Error(`${h.id}: 例证不足`)
      for (const e of h.examples) if (!e.s || !e.src || !e.trans) throw new Error(`${h.id}: 例证字段不全`)
    }
    return '7 类'
  })

  T('patterns', '特殊句式 7 类，每类 ≥2 例', () => {
    if (PATTERNS.length !== 7) throw new Error('应为 7 类，实际 ' + PATTERNS.length)
    for (const p of PATTERNS) {
      if (!p.name || !p.formula || !p.tip || !p.markers?.length) throw new Error(`${p.id}: 结构不全`)
      if (p.examples.length < 2) throw new Error(`${p.id}: 例证不足`)
      for (const e of p.examples) if (!e.s || !e.src || !e.trans) throw new Error(`${p.id}: 例证字段不全`)
    }
    return '7 类'
  })

  T('fixed-patterns', '固定结构 16 组', () => {
    if (FIXED_PATTERNS.length !== 16) throw new Error('应为 16 组，实际 ' + FIXED_PATTERNS.length)
    if (new Set(FIXED_PATTERNS.map((x) => x.pattern)).size !== 16) throw new Error('固定结构有重复')
    for (const p of FIXED_PATTERNS) if (!p.meaning || !p.ex || !p.src) throw new Error(`${p.pattern}: 字段不全`)
    return '16 组'
  })

  T('translation', '翻译六字诀 + 12 例对照', () => {
    if (TRANS_RULES.length !== 6) throw new Error('六字诀应为 6 条')
    if (new Set(TRANS_RULES.map((r) => r.key)).size !== 6) throw new Error('六字诀重复')
    if (TRANS_EXAMPLES.length !== 12) throw new Error('翻译例应为 12 例，实际 ' + TRANS_EXAMPLES.length)
    for (const e of TRANS_EXAMPLES) {
      if (!e.s || !e.src || !e.trans || !e.points?.length) throw new Error(`${e.id}: 字段不全`)
      if (e.points.length < 2) throw new Error(`${e.id}: 采分点不足 2 个`)
    }
    return '6 诀 / 12 例'
  })

  T('segmentation', '断句规则 8 条 + 断句练习 12 题', () => {
    if (SEG_RULES.length !== 8) throw new Error('断句规则应为 8 条')
    if (SEG_QUESTIONS.length !== 12) throw new Error('断句题应为 12 题，实际 ' + SEG_QUESTIONS.length)
    if (new Set(SEG_QUESTIONS.map((q) => q.s)).size !== 12) throw new Error('断句题干重复')
    for (const q of SEG_QUESTIONS) {
      if (q.opts.length !== 4) throw new Error(`${q.id}: 选项应为 4 项`)
      if (new Set(q.opts).size !== 4) throw new Error(`${q.id}: 选项重复`)
      if (q.opts[q.ans].replace(/／/g, '') !== q.s) throw new Error(`${q.id}: 正确选项与题干不符`)
      for (const o of q.opts) if (o.replace(/／/g, '') !== q.s) throw new Error(`${q.id}: 选项删去斜线后应等于原句`)
      if (!q.exp || q.exp.length < 8) throw new Error(`${q.id}: 解析过短`)
    }
    return '8 条规则 / 12 题'
  })

  T('quotes', '名篇名句 30 条，主题与出处齐全', () => {
    if (QUOTES.length !== 30) throw new Error('应为 30 条，实际 ' + QUOTES.length)
    if (new Set(QUOTES.map((q) => q.text)).size !== 30) throw new Error('名句重复')
    const themes = new Set(QUOTES.map((q) => q.theme))
    if (themes.size !== 6) throw new Error('主题应为 6 类，实际 ' + themes.size)
    for (const q of QUOTES) if (!q.src || !q.note) throw new Error(`${q.text}: 缺出处或释义`)
    return '30 条 / 6 主题'
  })

  T('culture', '文化常识 30 条，8 大类别', () => {
    if (CULTURE.length !== 30) throw new Error('应为 30 条，实际 ' + CULTURE.length)
    if (new Set(CULTURE.map((c) => c.term)).size !== 30) throw new Error('文化常识重复')
    const cats = new Set(CULTURE.map((c) => c.cat))
    if (cats.size !== 8) throw new Error('类别应为 8 类，实际 ' + cats.size)
    for (const c of CULTURE) if (!c.note || c.note.length < 6) throw new Error(`${c.term}: 释义过短`)
    return '30 条 / 8 类'
  })

  T('genres', '文言文体 8 种', () => {
    if (GENRES.length !== 8) throw new Error('应为 8 种，实际 ' + GENRES.length)
    if (new Set(GENRES.map((g) => g.name)).size !== 8) throw new Error('文体重复')
    for (const g of GENRES) if (!g.feature || !g.example) throw new Error(`${g.name}: 字段不全`)
    return '8 种'
  })

  T('exam', '闯关测验 4 关 × 8 题 = 32 题', () => {
    const levels = Object.keys(GUWEN_EXAM)
    if (levels.length !== 4) throw new Error('应为 4 关，实际 ' + levels.length)
    let total = 0
    const ids = new Set()
    for (const lv of levels) {
      const qs = GUWEN_EXAM[lv]
      if (qs.length !== 8) throw new Error(`第 ${lv} 关应为 8 题，实际 ${qs.length}`)
      for (const q of qs) {
        if (ids.has(q.id)) throw new Error('题目 id 重复：' + q.id)
        ids.add(q.id)
        if (q.opts.length < 3 || new Set(q.opts).size !== q.opts.length) throw new Error(`${q.id}: 选项异常`)
        if (q.ans < 0 || q.ans >= q.opts.length) throw new Error(`${q.id}: 答案越界`)
        if (!q.exp || q.exp.length < 6) throw new Error(`${q.id}: 解析过短`)
        total++
      }
    }
    if (total !== 32) throw new Error('总题数应为 32，实际 ' + total)
    return '32 题'
  })

  T('lookup', '字词速查：多命中去重，未收录不猜', () => {
    const zhi = lookup('之')
    if (!zhi || !zhi.hits.some((h) => h.kind === 'function')) throw new Error('“之”应命中虚词')
    const shuo = lookup('说')
    if (!shuo || shuo.hits.length < 2) throw new Error('“说”应同时命中实词与通假')
    const wife = lookup('妻子')
    if (!wife || !wife.hits.some((h) => h.kind === 'modern')) throw new Error('“妻子”应命中古今异义')
    if (lookup('龘') !== null) throw new Error('未收录应返回 null')
    if (lookup('') !== null) throw new Error('空输入应返回 null')
    return '命中 之 / 说 / 妻子，未收录返回 null'
  })

  T('quotes-search', '名句检索：关键词 + 主题过滤', () => {
    const all = findQuotes('', '__all__')
    if (all.length !== 30) throw new Error('全量应为 30')
    const xiu = findQuotes('', '修身')
    if (xiu.length !== 5 || xiu.some((q) => q.theme !== '修身')) throw new Error('修身筛选异常')
    const hit = findQuotes('先天下之忧而忧')
    if (!hit.length || !hit[0].src.includes('岳阳楼记')) throw new Error('关键词检索异常')
    return '全量 30 / 主题 5 / 关键词命中'
  })

  const passed = items.filter((i) => i.ok).length
  return { ok: passed === items.length, passed, total: items.length, items }
}
