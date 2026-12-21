// 汉语语法工作台 · L1 内核（纯函数、零 DOM、零依赖、Node 可单测）
// 边界：只做「有限数据表查表」与「明示规则的模式匹配」，不做句法解析、不做概率推断。

import { WORD_CLASSES, PHRASES, WORD_DICT, MEASURES, MW_CONFUSE } from './zh-grammar-words.js'
import { ELEMENTS, INDEP, PATTERNS, ANNOTATED, CORES } from './zh-grammar-syntax.js'
import { COMPLEX, CONJ, CONJ_TRAPS, CONJ_FILL, BOJU, BOJU_TYPES, FLAGS, PUNCT, PUNCT_TRAPS, PUNCT_FIX, NUM_RULES } from './zh-grammar-sentences.js'

const ROLE_SET = new Set(['主语', '谓语', '宾语', '定语', '状语', '补语', '中心语', '独立语', '助词'])

function norm(s) {
  return String(s == null ? '' : s).trim().replace(/[，。？！、；：""''（）()\s]/g, '')
}

export function classify(word) {
  const w = norm(word)
  if (!w) return null
  const entries = WORD_DICT[w]
  if (!entries || !entries.length) return null
  return { word: w, classes: entries.map((e) => ({ ...e })), mixed: entries.length > 1 }
}

export function measureFor(noun) {
  const w = norm(noun)
  if (!w) return null
  const list = MEASURES.get(w)
  return list && list.length ? list.map((m) => ({ ...m })) : null
}

const POS_TIP_KINDS = new Set(['转折', '因果', '假设', '条件', '让步'])

// 同义变体：同一逻辑关系下的常见同义关联词，避免把「倘若……那么」判成未收录
const CONJ_ALIAS = {
  假设: { pre: ['如果', '要是', '假如', '倘若', '若'], post: ['就', '那么', '便'] },
  转折: { pre: ['虽然', '尽管'], post: ['但是', '可是', '却', '不过', '还是'] },
}

function findConj(a, b) {
  const exact = CONJ.find((c) => c.pre === a && c.post === b)
  if (exact) return exact
  for (const c of CONJ) {
    const g = CONJ_ALIAS[c.kind]
    if (!g) continue
    const preOk = g.pre.includes(a) && g.pre.includes(c.pre)
    const postOk = g.post.includes(b) && g.post.includes(c.post)
    if (preOk && postOk) return c
  }
  return null
}

export function checkConj(pre, post) {
  const a = norm(pre)
  const b = norm(post)
  if (!a || !b) return { unknown: true, pre: a, post: b }
  const hit = findConj(a, b)
  if (hit) {
    const pairs = [...new Set(CONJ.filter((c) => c.kind === hit.kind).map((c) => `${c.pre}……${c.post}……`))]
    return {
      ok: true,
      kind: hit.kind,
      pairs,
      ex: hit.ex,
      positionTip: POS_TIP_KINDS.has(hit.kind) ? '两个分句主语相同时，后关联词放主语后；主语不同时放主语前。' : '',
    }
  }
  const trap = CONJ_TRAPS.find((t) => t.pre === a && t.post === b)
  if (trap) {
    return { ok: false, kind: '错配', reason: trap.why, fixes: [...trap.fixes] }
  }
  return { unknown: true, pre: a, post: b }
}

export function scanFlags(text) {
  const src = String(text || '')
  if (!src.trim()) return []
  const hits = []
  for (const r of FLAGS) {
    const m = r.re.exec(src)
    if (m) hits.push({ id: r.id, start: m.index, snippet: m[0], label: r.label, cause: r.cause, advice: r.advice })
  }
  return hits.sort((x, y) => x.start - y.start)
}

const PUNCT_RULES = [
  { id: 'pt1', re: /\.\.\./, label: '中文省略号写法', advice: '中文省略号用六点“……”（占两个字位置），不使用三个英文点。' },
  { id: 'pt2', re: /--/, label: '破折号写法', advice: '破折号用“——”（两个字位置），不用两个连字符。' },
  { id: 'pt3', re: /……\s*(等|等等)/, label: '省略号与“等”重复', advice: '省略号后不再加“等/等等”，保留其一。' },
  { id: 'pt4', re: /[？！]{4,}/, label: '问号/叹号叠用过多', advice: '问号、叹号叠用不宜超过三个，表达强烈语气也应节制。' },
]

export function scanPunct(text) {
  const src = String(text || '')
  if (!src.trim()) return []
  const hits = []
  for (const r of PUNCT_RULES) {
    const m = r.re.exec(src)
    if (m) hits.push({ id: r.id, start: m.index, snippet: m[0], label: r.label, advice: r.advice })
  }
  return hits.sort((x, y) => x.start - y.start)
}

function isSubsequence(needle, haystack) {
  let i = 0
  for (const ch of haystack) {
    if (ch === needle[i]) i++
    if (i === needle.length) return true
  }
  return needle.length === 0
}

export function selfTest() {
  const items = []
  const T = (id, title, fn) => {
    try { items.push({ id, title, ok: true, detail: String(fn()) }) }
    catch (e) { items.push({ id, title, ok: false, error: { message: e.message } }) }
  }
  const closedRole = (s) => s.parts.every((p) => ROLE_SET.has(p.role))

  T('word-classes', '12 词类（实词 6 + 虚词 6）', () => {
    if (WORD_CLASSES.length !== 12) throw new Error('应为 12 类，实际 ' + WORD_CLASSES.length)
    const shi = WORD_CLASSES.filter((c) => c.group === '实词').length
    const xu = WORD_CLASSES.filter((c) => c.group === '虚词').length
    if (shi !== 6 || xu !== 6) throw new Error(`实词 ${shi} / 虚词 ${xu}`)
    if (WORD_CLASSES.some((c) => c.name === '区别词')) throw new Error('混入了高校教材体系的区别词')
    return '12 类（实 6 / 虚 6）'
  })
  T('word-dict', '词性词典 500 词', () => {
    const n = Object.keys(WORD_DICT).length
    if (n !== 500) throw new Error('应为 500 词，实际 ' + n)
    return n + ' 词'
  })
  T('classify-unknown', '未收录不猜', () => {
    if (classify('龘') !== null) throw new Error('未知词应返回 null')
    if (classify('') !== null) throw new Error('空输入应返回 null')
    return '返回 null'
  })
  T('classify-mixed', '兼类词返回多词性', () => {
    const r = classify('报告')
    if (!r || !r.mixed || r.classes.length !== 2) throw new Error(JSON.stringify(r))
    return r.classes.map((c) => c.cls).join(' / ')
  })
  T('measure-words', '量词 120 名词 + 易混 12 组', () => {
    if (MEASURES.size !== 120) throw new Error('名词应为 120，实际 ' + MEASURES.size)
    if (MW_CONFUSE.length !== 12) throw new Error('易混应为 12 组，实际 ' + MW_CONFUSE.length)
    const m = measureFor('马')
    if (!m || !m.some((x) => x.mw === '匹')) throw new Error('马 应含 匹')
    if (measureFor('不存在的名词') !== null) throw new Error('未收录应返回 null')
    return '120 名词 / 12 组易混'
  })
  T('phrase-list', '短语 10 类', () => {
    if (PHRASES.length !== 10) throw new Error('应为 10 类，实际 ' + PHRASES.length)
    return PHRASES.length + ' 类'
  })
  T('syntax-counts', '成分 7 / 句式 12 / 标注 20 / 缩句 30', () => {
    if (ELEMENTS.length !== 7) throw new Error('成分应为 7')
    if (INDEP.length !== 4) throw new Error('独立语应为 4')
    if (PATTERNS.length !== 12) throw new Error('句式应为 12')
    if (ANNOTATED.length !== 20) throw new Error('标注例应为 20')
    if (CORES.length !== 30) throw new Error('缩句例应为 30')
    return '7 / 4 / 12 / 20 / 30'
  })
  T('annotated-join', '标注块拼接严格等于原句', () => {
    for (const s of ANNOTATED) {
      const joined = s.parts.map((p) => p.t).join('')
      if (joined !== s.sentence) throw new Error(`${s.id}: ${joined} !== ${s.sentence}`)
      if (!closedRole(s)) throw new Error(`${s.id}: 非法成分标签`)
      if (!s.parts.some((p) => p.role === '主语') || !s.parts.some((p) => p.role === '谓语')) throw new Error(`${s.id}: 缺主语或谓语`)
      if (!s.core || !isSubsequence(s.core, joined)) throw new Error(`${s.id}: 主干不是原句子序列`)
    }
    return '20 例逐块校验通过'
  })
  T('cores', '缩句 30 例主干保序', () => {
    for (const c of CORES) {
      const plain = c.s.replace(/[。，]/g, '')
      if (!c.core || !isSubsequence(c.core, plain)) throw new Error(`${c.id}: 主干非原句子序列`)
      if (c.keptNeg !== /[不没别无]/.test(c.core)) throw new Error(`${c.id}: keptNeg 与主干不一致`)
    }
    return '30 例通过'
  })
  T('complex-counts', '复句 11 / 关联词 45 / 陷阱 18 / 填空 30', () => {
    if (COMPLEX.length !== 11) throw new Error('复句应为 11')
    if (CONJ.length !== 45) throw new Error('关联词配对应为 45')
    if (CONJ_TRAPS.length !== 18) throw new Error('陷阱应为 18')
    if (CONJ_FILL.length !== 30) throw new Error('填空应为 30')
    return '11 / 45 / 18 / 30'
  })
  T('conj-check', '关联词配对校验器', () => {
    if (!checkConj('虽然', '但是').ok) throw new Error('虽然……但是 应成立')
    const bad = checkConj('虽然', '所以')
    if (bad.ok !== false || !bad.fixes || !bad.fixes.length) throw new Error('虽然……所以 应判错并给改法')
    if (!checkConj('未知前', '未知后').unknown) throw new Error('未收录应返回 unknown')
    return '成立 / 错配 / 未收录 三分支正常'
  })
  T('fill-items', '关联词填空 30 题', () => {
    if (CONJ_FILL.length !== 30) throw new Error('应为 30 题')
    for (const f of CONJ_FILL) {
      if (f.opts.length < 3 || f.ans < 0 || f.ans >= f.opts.length || !f.exp) throw new Error(f.id + ' 选项/解析不完整')
    }
    return '30 题完整'
  })
  T('boju', '病句 6 类 × 6 例 = 36 例', () => {
    if (BOJU.length !== 36) throw new Error('应为 36 例，实际 ' + BOJU.length)
    for (const t of BOJU_TYPES) {
      const n = BOJU.filter((b) => b.type === t).length
      if (n !== 6) throw new Error(`${t} 应为 6 例，实际 ${n}`)
    }
    for (const b of BOJU) {
      if (b.bad === b.good || !b.cause || !b.fix || !b.flag) throw new Error(b.id + ' 字段不完整')
    }
    return '6 类 × 6 例'
  })
  T('flags', '高危模式 24 条（正例命中 / 反例不命中）', () => {
    if (FLAGS.length !== 24) throw new Error('应为 24 条，实际 ' + FLAGS.length)
    for (const r of FLAGS) {
      r.re.lastIndex = 0
      if (!r.re.test(r.pos)) throw new Error(`${r.id} 正例未命中：${r.pos}`)
      r.re.lastIndex = 0
      if (r.re.test(r.neg)) throw new Error(`${r.id} 反例误命中：${r.neg}`)
      r.re.lastIndex = 0
    }
    const hits = scanFlags('通过这次活动，使我明白了道理。')
    if (!hits.some((h) => h.id === 'fl1')) throw new Error('scanFlags 未命中 fl1')
    return '24 条正反例通过'
  })
  T('punct', '标点 17 种（点号 7 + 标号 10）', () => {
    if (PUNCT.length !== 17) throw new Error('应为 17 种')
    const d = PUNCT.filter((p) => p.group === '点号').length
    const b = PUNCT.filter((p) => p.group === '标号').length
    if (d !== 7 || b !== 10) throw new Error(`点号 ${d} / 标号 ${b}`)
    if (PUNCT.some((p) => !p.clause)) throw new Error('缺少依据字段')
    if (PUNCT_TRAPS.length !== 12 || PUNCT_FIX.length !== 15 || NUM_RULES.length !== 8) throw new Error('标点易错/改错/数字规范数量不符')
    return '17 种（7 + 10）'
  })
  T('scan-punct', '标点高危排版检查 4 条', () => {
    if (!scanPunct('他想了很久...').some((h) => h.id === 'pt1')) throw new Error('未检出英文省略点')
    if (!scanPunct('书上写着……等字样。').some((h) => h.id === 'pt3')) throw new Error('未检出省略号+等')
    if (scanPunct('规范的中文句子。').length !== 0) throw new Error('规范句误报')
    return '4 条规则正常'
  })

  const passed = items.filter((i) => i.ok).length
  return { module: 'zh-grammar', passed, failed: items.length - passed, total: items.length, ok: passed === items.length, items }
}
