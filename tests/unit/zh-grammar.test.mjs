// 汉语语法工作台 · 内核与数据完整性单测
import test from 'node:test'
import assert from 'node:assert/strict'
import { WORD_CLASSES, PHRASES, WORD_DICT, MEASURES, MW_CONFUSE } from '../../src/lib/zh-grammar-words.js'
import { ELEMENTS, INDEP, PATTERNS, ANNOTATED, CORES } from '../../src/lib/zh-grammar-syntax.js'
import { COMPLEX, CONJ, CONJ_TRAPS, CONJ_FILL, BOJU, BOJU_TYPES, FLAGS, PUNCT, PUNCT_TRAPS, PUNCT_FIX, NUM_RULES } from '../../src/lib/zh-grammar-sentences.js'
import { EXAM, EXAM_LEVELS, examCount } from '../../src/lib/zh-grammar-exam.js'
import { classify, measureFor, checkConj, scanFlags, scanPunct, selfTest } from '../../src/lib/zh-grammar.js'

const isSubsequence = (needle, haystack) => {
  let i = 0
  for (const ch of haystack) { if (ch === needle[i]) i++; if (i === needle.length) return true }
  return needle.length === 0
}

test('数据规模符合施工图口径', () => {
  assert.equal(WORD_CLASSES.length, 12)
  assert.equal(WORD_CLASSES.filter((c) => c.group === '实词').length, 6)
  assert.equal(WORD_CLASSES.filter((c) => c.group === '虚词').length, 6)
  assert.equal(PHRASES.length, 10)
  assert.equal(Object.keys(WORD_DICT).length, 500)
  assert.equal(MEASURES.size, 120)
  assert.equal(MW_CONFUSE.length, 12)
  assert.equal(ELEMENTS.length, 7)
  assert.equal(INDEP.length, 4)
  assert.equal(PATTERNS.length, 12)
  assert.equal(ANNOTATED.length, 20)
  assert.equal(CORES.length, 30)
  assert.equal(COMPLEX.length, 11)
  assert.equal(CONJ.length, 45)
  assert.equal(CONJ_TRAPS.length, 18)
  assert.equal(CONJ_FILL.length, 30)
  assert.equal(BOJU.length, 36)
  assert.equal(FLAGS.length, 24)
  assert.equal(PUNCT.length, 17)
  assert.equal(PUNCT.filter((p) => p.group === '点号').length, 7)
  assert.equal(PUNCT.filter((p) => p.group === '标号').length, 10)
  assert.equal(PUNCT_TRAPS.length, 12)
  assert.equal(PUNCT_FIX.length, 15)
  assert.equal(NUM_RULES.length, 8)
  assert.equal(examCount(), 32)
  for (const lv of EXAM_LEVELS) assert.equal(EXAM[lv].length, 8)
})

test('词类体系：12 类闭集且不混入区别词', () => {
  const names = WORD_CLASSES.map((c) => c.name)
  assert.deepEqual(names, ['名词', '动词', '形容词', '数词', '量词', '代词', '副词', '介词', '连词', '助词', '叹词', '拟声词'])
  assert.ok(!names.includes('区别词'))
  for (const c of WORD_CLASSES) {
    assert.ok(c.def && c.features.length >= 3 && c.examples.length >= 5, c.name + ' 字段不完整')
    assert.ok(Array.isArray(c.confusions) && c.confusions.length >= 1, c.name + ' 缺易混辨析')
    assert.ok(Array.isArray(c.errors), c.name + ' errors 缺失')
  }
})

test('词性词典：500 条且全部 12 类均有覆盖', () => {
  const classes = new Set()
  for (const [w, arr] of Object.entries(WORD_DICT)) {
    assert.ok(w && arr.length >= 1, w)
    for (const e of arr) {
      assert.ok(e.cls && e.note, `${w} 词条字段缺失`)
      classes.add(e.cls)
    }
  }
  assert.equal(classes.size, 12)
})

test('classify：兼类 / 未收录不猜', () => {
  const rep = classify('报告')
  assert.equal(rep.mixed, true)
  assert.deepEqual(rep.classes.map((c) => c.cls), ['名词', '动词'])
  assert.equal(classify('龘'), null)
  assert.equal(classify(''), null)
  assert.equal(classify('   '), null)
  assert.equal(classify('虽然').classes[0].cls, '连词')
})

test('measureFor：多量词并列 / 未收录返回 null', () => {
  const fish = measureFor('鱼')
  assert.ok(fish.some((m) => m.mw === '条'))
  assert.ok(fish.some((m) => m.mw === '尾'))
  assert.equal(measureFor('马')[0].mw, '匹')
  assert.equal(measureFor('不存在的名词'), null)
  assert.equal(measureFor(''), null)
})

test('短语 / 句式 / 复句：字段完整', () => {
  for (const p of PHRASES) assert.ok(p.name && p.formula && p.check && p.examples.length >= 3, p.name)
  for (const p of PATTERNS) assert.ok(p.name && p.formula && p.examples.length >= 2 && p.limit && p.transform, p.id)
  for (const c of COMPLEX) assert.ok(c.name && c.group && c.conj.length >= 3 && c.ex && c.tip, c.id)
  for (const e of ELEMENTS) assert.ok(e.name && e.symbol && e.question && e.position && e.examples.length >= 2 && e.pitfall, e.id)
})

test('成分标注：token 拼接严格等于原句，标签闭集，主干为 token 边界子序列', () => {
  const roleSet = new Set(['主语', '谓语', '宾语', '定语', '状语', '补语', '中心语', '独立语', '助词'])
  for (const s of ANNOTATED) {
    const joined = s.parts.map((p) => p.t).join('')
    assert.equal(joined, s.sentence, s.id + ' 拼接不一致')
    for (const p of s.parts) assert.ok(roleSet.has(p.role), `${s.id}: 非法成分 ${p.role}`)
    assert.ok(s.parts.some((p) => p.role === '主语') && s.parts.some((p) => p.role === '谓语'), s.id + ' 缺主/谓')
    assert.ok(isSubsequence(s.core, joined), s.id + ' 主干不是原句子序列')
    // token 边界验证：主干必须可由 tokens 的保序子序列拼出
    let found = false
    const dfs = (start, pos) => {
      if (pos === s.core.length) return true
      for (let i = start; i < s.parts.length; i++) {
        if (s.core.startsWith(s.parts[i].t, pos) && dfs(i + 1, pos + s.parts[i].t.length)) return true
      }
      return false
    }
    found = dfs(0, 0)
    assert.ok(found, s.id + ' 主干无法由完整 token 拼出')
  }
})

test('成分标注：20 例 id/原句唯一', () => {
  assert.equal(new Set(ANNOTATED.map((s) => s.id)).size, 20)
  assert.equal(new Set(ANNOTATED.map((s) => s.sentence)).size, 20)
  assert.equal(new Set(ANNOTATED.map((s) => s.core)).size, 20)
})

test('缩句 30 例：主干保序，否定/能愿标记与主干一致', () => {
  for (const c of CORES) {
    const plain = c.s.replace(/[。，]/g, '')
    assert.ok(c.core && isSubsequence(c.core, plain), c.id + ' 主干非原句子序列')
    assert.equal(c.keptNeg, /[不没别无]/.test(c.core), c.id + ' keptNeg 不一致')
    assert.equal(c.keptModal, /[能会应可愿该敢]/.test(c.core), c.id + ' keptModal 不一致')
    assert.ok(c.note, c.id + ' 缺删留说明')
  }
  assert.equal(new Set(CORES.map((c) => c.id)).size, 30)
})

test('关联词 45 组：id 唯一、配对可用', () => {
  assert.equal(new Set(CONJ.map((c) => c.id)).size, 45)
  assert.equal(new Set(CONJ.map((c) => c.pre + '|' + c.post)).size, 45)
  for (const c of CONJ) {
    const r = checkConj(c.pre, c.post)
    assert.equal(r.ok, true, `${c.pre}……${c.post} 应成立`)
    assert.equal(r.kind, c.kind)
  }
})

test('关联词错配 18 组：必须判错并给改法，且与合法表不冲突', () => {
  const valid = new Set(CONJ.map((c) => c.pre + '|' + c.post))
  for (const t of CONJ_TRAPS) {
    assert.ok(!valid.has(t.pre + '|' + t.post), `${t.pre}|${t.post} 不应在合法表`)
    const r = checkConj(t.pre, t.post)
    assert.equal(r.ok, false, `${t.pre}……${t.post} 应判错`)
    assert.ok(r.fixes && r.fixes.length > 0, `${t.pre}……${t.post} 缺改法`)
    assert.ok(r.reason, `${t.pre}……${t.post} 缺原因`)
  }
  assert.equal(new Set(CONJ_TRAPS.map((t) => t.pre + '|' + t.post)).size, 18)
})

test('checkConj：同义变体不误判 / 未收录三分支', () => {
  assert.equal(checkConj('虽然', '可是').ok, true)
  assert.equal(checkConj('虽然', '却').ok, true)
  assert.equal(checkConj('虽然', '不过').ok, true)
  assert.equal(checkConj('虽然', '所以').ok, false)
  assert.equal(checkConj('', '所以').unknown, true)
  const u = checkConj('倘若', '那么')
  assert.equal(u.ok, true)
  const unknown = checkConj(' totally-fake', 'connector')
  assert.equal(unknown.unknown, true)
})

test('关联词填空 30 题：选项 ≥3、答案有效、解析非空', () => {
  assert.equal(new Set(CONJ_FILL.map((q) => q.id)).size, 30)
  assert.equal(new Set(CONJ_FILL.map((q) => q.q)).size, 30)
  for (const q of CONJ_FILL) {
    assert.ok(q.opts.length >= 3, q.id + ' 选项不足 3')
    assert.equal(new Set(q.opts).size, q.opts.length, q.id + ' 选项重复')
    assert.ok(q.ans >= 0 && q.ans < q.opts.length, q.id + ' 答案越界')
    assert.ok(q.exp && q.exp.length >= 4, q.id + ' 解析过短')
  }
})

test('病句 36 例：6 类各 6、bad ≠ good、字段完整', () => {
  assert.equal(new Set(BOJU.map((b) => b.id)).size, 36)
  assert.equal(new Set(BOJU.map((b) => b.bad)).size, 36)
  assert.equal(BOJU_TYPES.length, 6)
  for (const t of BOJU_TYPES) assert.equal(BOJU.filter((b) => b.type === t).length, 6, t + ' 例数不符')
  for (const b of BOJU) {
    assert.ok(BOJU_TYPES.includes(b.type), b.id + ' 类型非法')
    assert.notEqual(b.bad, b.good, b.id + ' bad 与 good 相同')
    assert.ok(b.cause && b.fix && b.flag, b.id + ' 缺字段')
  }
})

test('高危模式 24 条：正例必命中、反例必不命中', () => {
  assert.equal(new Set(FLAGS.map((f) => f.id)).size, 24)
  for (const r of FLAGS) {
    r.re.lastIndex = 0
    assert.ok(r.re.test(r.pos), `${r.id} 正例未命中：${r.pos}`)
    r.re.lastIndex = 0
    assert.ok(!r.re.test(r.neg), `${r.id} 反例误命中：${r.neg}`)
    r.re.lastIndex = 0
  }
})

test('scanFlags：无输入安全 / 多处命中按位置排序', () => {
  assert.deepEqual(scanFlags(''), [])
  assert.deepEqual(scanFlags('这次活动让我明白了合作的重要性。'), [])
  const hits = scanFlags('参加的人数大约五十人左右，学校防止事故不再发生。')
  assert.ok(hits.length >= 2)
  for (let i = 1; i < hits.length; i++) assert.ok(hits[i].start >= hits[i - 1].start)
})

test('标点 17 种：条款字段非空 / 易错与改错完整', () => {
  assert.equal(new Set(PUNCT.map((p) => p.name)).size, 17)
  for (const p of PUNCT) {
    assert.ok(p.use && p.clause && p.err && p.sym, p.name + ' 字段缺失')
  }
  for (const t of PUNCT_TRAPS) assert.ok(t.bad !== t.good && t.why, '标点易错字段缺失')
  assert.equal(new Set(PUNCT_TRAPS.map((t) => t.bad)).size, 12)
  assert.equal(new Set(PUNCT_FIX.map((q) => q.id)).size, 15)
  for (const q of PUNCT_FIX) {
    assert.ok(q.opts.length >= 3 && q.ans >= 0 && q.ans < q.opts.length && q.exp, q.id + ' 不完整')
  }
  assert.equal(NUM_RULES.length, 8)
})

test('scanPunct：4 条高置信检查且不误报', () => {
  assert.ok(scanPunct('他想了很久...').some((h) => h.id === 'pt1'))
  assert.ok(scanPunct('破折号写成 -- 了。').some((h) => h.id === 'pt2'))
  assert.ok(scanPunct('书上写着……等字样。').some((h) => h.id === 'pt3'))
  assert.ok(scanPunct('真的吗？？？？').some((h) => h.id === 'pt4'))
  assert.deepEqual(scanPunct('规范的中文句子，标点正确。'), [])
  assert.deepEqual(scanPunct(''), [])
})

test('闯关测验 32 题：四关各 8 题、选项与解析完整、题干唯一', () => {
  const all = EXAM_LEVELS.flatMap((lv) => EXAM[lv])
  assert.equal(all.length, 32)
  assert.equal(new Set(all.map((q) => q.q)).size, 32)
  assert.equal(new Set(all.map((q) => q.id)).size, 32)
  for (const q of all) {
    assert.ok(q.opts.length >= 3, q.id + ' 选项 < 3')
    assert.equal(new Set(q.opts).size, q.opts.length, q.id + ' 选项重复')
    assert.ok(q.ans >= 0 && q.ans < q.opts.length, q.id + ' 答案越界')
    assert.ok(q.exp && q.exp.length >= 4, q.id + ' 缺解析')
    assert.ok(q.tag, q.id + ' 缺 tag')
  }
})

test('内核自检 16 项全绿', () => {
  const rep = selfTest()
  assert.equal(rep.ok, true, rep.items.filter((i) => !i.ok).map((i) => i.id + ':' + (i.error && i.error.message)).join(' | '))
  assert.ok(rep.total >= 16)
  assert.equal(rep.passed, rep.total)
})
