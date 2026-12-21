// 英语语法工作台 · 数据内核单测
import test from 'node:test'
import assert from 'node:assert/strict'
import { IRREG, thirdS, pastTense, pastParticiple, ingForm, reverse, conjugate, makeSentence, selfTest } from '../../src/lib/english-verbs.js'
import { LEC, SIG, STRUCT, ASPECTS, TIMES, lectureOf, signalsFor } from '../../src/lib/english-tenses-content.js'
import { EXAM, CONTRASTS, examCount } from '../../src/lib/tense-contrast.js'
import { TERMS, PATS, termsByCat, patsByCat } from '../../src/lib/english-grammar-kb.js'

test('数据规模完整', () => {
  assert.equal(IRREG.length, 106)
  assert.equal(Object.keys(LEC).length, 16)
  assert.equal(Object.keys(SIG).length, 30)
  assert.equal(Object.keys(STRUCT).length, 16)
  assert.equal(Object.keys(TERMS).length, 39)
  assert.equal(PATS.length, 30)
  assert.equal(examCount(), 20)
  assert.equal(Object.keys(CONTRASTS).length, 8)
})
test('16 时态五层讲解齐全', () => {
  for (const t of TIMES) for (const a of ASPECTS) {
    const d = lectureOf(t, a)
    assert.ok(d, `${t}-${a} 缺讲解`)
    for (const f of ['use', 'ex', 'contrast', 'err', 'quiz']) assert.ok(d[f], `${t}-${a} 缺 ${f}`)
  }
})
test('不规则动词无重复原形', () => {
  const forms = IRREG.map(r => r[0])
  assert.equal(new Set(forms).size, forms.length)
})
test('规则变位：三单/过去/现在分词', () => {
  assert.deepEqual([thirdS('study'), thirdS('watch'), thirdS('go'), thirdS('be')], ['studies','watches','goes','is'])
  assert.deepEqual([pastTense('stop'), pastTense('plan'), pastTense('write')], ['stopped','planned','wrote'])
  assert.deepEqual([ingForm('stop'), ingForm('write'), ingForm('be')], ['stopping','writing','being'])
})
test('形态反查 went→go', () => {
  assert.equal(reverse('went'), 'go')
  assert.equal(reverse('written'), 'write')
})
test('read 过去式标注 /red/', () => {
  assert.equal(conjugate('read').pastIpa, '/red/')
})
test('三态句式 he+write（补主语、问号无空格）', () => {
  const s = makeSentence('he', 'write', '现在', '一般')
  assert.equal(s.affirmative, 'He writes.')
  assert.equal(s.negative, 'He does not write.')
  assert.equal(s.interrogative, 'Does he write?')
})
test('be 动词 16 时态句式完整', () => {
  for (const t of TIMES) for (const a of ASPECTS) assert.ok(makeSentence('he','be',t,a).affirmative)
})
test('标志词反查指向时态', () => {
  assert.ok(signalsFor('过去', '一般').includes('yesterday'))
  assert.ok(signalsFor('现在', '完成').includes('already'))
})
test('术语/句型分类筛选', () => {
  assert.ok(termsByCat('role').length > 0)
  assert.ok(patsByCat('clause').length > 0)
})
test('内核自检全绿', () => {
  const rep = selfTest()
  assert.equal(rep.items.filter(x=>!x.ok).length, 0, JSON.stringify(rep.items.filter(x=>!x.ok)))
})
