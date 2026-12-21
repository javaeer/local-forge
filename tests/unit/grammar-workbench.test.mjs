// 英语语法工作台 · 数据内核单测
import test from 'node:test'
import assert from 'node:assert/strict'
import { IRREG, thirdS, pastTense, pastParticiple, ingForm, reverse, conjugate, makeSentence, selfTest } from '../../src/lib/english-verbs.js'
import { LEC, SIG, STRUCT, ASPECTS, TIMES, lectureOf, signalsFor } from '../../src/lib/english-tenses-content.js'
import { EXAM, CONTRASTS, examCount, practiceOptions } from '../../src/lib/tense-contrast.js'
import { TERMS, PATS, termsByCat, patsByCat } from '../../src/lib/english-grammar-kb.js'

test('数据规模完整', () => {
  assert.equal(IRREG.length, 122)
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

// 177 个常见规则动词的独立期望值：[原形, 三单, 过去式/过去分词, 现在分词]。
// 期望值不调用被测函数生成，防止「实现与测试共享同一个错误公式」。
const REGULAR_CASES = [
  ['accept','accepts','accepted','accepting'], ['act','acts','acted','acting'],
  ['add','adds','added','adding'], ['admire','admires','admired','admiring'],
  ['admit','admits','admitted','admitting'], ['advise','advises','advised','advising'],
  ['agree','agrees','agreed','agreeing'], ['allow','allows','allowed','allowing'],
  ['answer','answers','answered','answering'], ['appear','appears','appeared','appearing'],
  ['arrive','arrives','arrived','arriving'], ['ask','asks','asked','asking'],
  ['attack','attacks','attacked','attacking'], ['attend','attends','attended','attending'],
  ['bake','bakes','baked','baking'], ['believe','believes','believed','believing'],
  ['belong','belongs','belonged','belonging'], ['borrow','borrows','borrowed','borrowing'],
  ['box','boxes','boxed','boxing'], ['call','calls','called','calling'],
  ['care','cares','cared','caring'], ['carry','carries','carried','carrying'],
  ['change','changes','changed','changing'], ['clean','cleans','cleaned','cleaning'],
  ['clear','clears','cleared','clearing'], ['climb','climbs','climbed','climbing'],
  ['close','closes','closed','closing'], ['collect','collects','collected','collecting'],
  ['compare','compares','compared','comparing'], ['complete','completes','completed','completing'],
  ['concern','concerns','concerned','concerning'], ['consider','considers','considered','considering'],
  ['continue','continues','continued','continuing'], ['control','controls','controlled','controlling'],
  ['cook','cooks','cooked','cooking'], ['copy','copies','copied','copying'],
  ['correct','corrects','corrected','correcting'], ['count','counts','counted','counting'],
  ['cover','covers','covered','covering'], ['cry','cries','cried','crying'],
  ['dance','dances','danced','dancing'], ['decide','decides','decided','deciding'],
  ['deliver','delivers','delivered','delivering'], ['depend','depends','depended','depending'],
  ['describe','describes','described','describing'], ['deserve','deserves','deserved','deserving'],
  ['destroy','destroys','destroyed','destroying'], ['develop','develops','developed','developing'],
  ['die','dies','died','dying'], ['disagree','disagrees','disagreed','disagreeing'],
  ['discover','discovers','discovered','discovering'], ['discuss','discusses','discussed','discussing'],
  ['dress','dresses','dressed','dressing'], ['drop','drops','dropped','dropping'],
  ['dry','dries','dried','drying'], ['earn','earns','earned','earning'],
  ['employ','employs','employed','employing'], ['end','ends','ended','ending'],
  ['enjoy','enjoys','enjoyed','enjoying'], ['enter','enters','entered','entering'],
  ['escape','escapes','escaped','escaping'], ['explain','explains','explained','explaining'],
  ['fail','fails','failed','failing'], ['fill','fills','filled','filling'],
  ['finish','finishes','finished','finishing'], ['fix','fixes','fixed','fixing'],
  ['float','floats','floated','floating'], ['flow','flows','flowed','flowing'],
  ['fold','folds','folded','folding'], ['follow','follows','followed','following'],
  ['glow','glows','glowed','glowing'], ['guess','guesses','guessed','guessing'],
  ['happen','happens','happened','happening'], ['hate','hates','hated','hating'],
  ['help','helps','helped','helping'], ['hire','hires','hired','hiring'],
  ['hope','hopes','hoped','hoping'], ['identify','identifies','identified','identifying'],
  ['improve','improves','improved','improving'], ['include','includes','included','including'],
  ['increase','increases','increased','increasing'], ['influence','influences','influenced','influencing'],
  ['invite','invites','invited','inviting'], ['join','joins','joined','joining'],
  ['jump','jumps','jumped','jumping'], ['kick','kicks','kicked','kicking'],
  ['kill','kills','killed','killing'], ['kiss','kisses','kissed','kissing'],
  ['knock','knocks','knocked','knocking'], ['lack','lacks','lacked','lacking'],
  ['land','lands','landed','landing'], ['last','lasts','lasted','lasting'],
  ['laugh','laughs','laughed','laughing'], ['like','likes','liked','liking'],
  ['listen','listens','listened','listening'], ['live','lives','lived','living'],
  ['look','looks','looked','looking'], ['love','loves','loved','loving'],
  ['manage','manages','managed','managing'], ['mark','marks','marked','marking'],
  ['match','matches','matched','matching'], ['miss','misses','missed','missing'],
  ['mix','mixes','mixed','mixing'], ['move','moves','moved','moving'],
  ['need','needs','needed','needing'], ['notice','notices','noticed','noticing'],
  ['obey','obeys','obeyed','obeying'], ['occur','occurs','occurred','occurring'],
  ['offer','offers','offered','offering'], ['open','opens','opened','opening'],
  ['order','orders','ordered','ordering'], ['own','owns','owned','owning'],
  ['pass','passes','passed','passing'], ['perform','performs','performed','performing'],
  ['pick','picks','picked','picking'], ['plan','plans','planned','planning'],
  ['play','plays','played','playing'], ['point','points','pointed','pointing'],
  ['prefer','prefers','preferred','preferring'], ['prepare','prepares','prepared','preparing'],
  ['promise','promises','promised','promising'], ['protect','protects','protected','protecting'],
  ['prove','proves','proved','proving'], ['pull','pulls','pulled','pulling'],
  ['push','pushes','pushed','pushing'], ['raise','raises','raised','raising'],
  ['reach','reaches','reached','reaching'], ['realize','realizes','realized','realizing'],
  ['receive','receives','received','receiving'], ['record','records','recorded','recording'],
  ['reduce','reduces','reduced','reducing'], ['refer','refers','referred','referring'],
  ['refuse','refuses','refused','refusing'], ['regret','regrets','regretted','regretting'],
  ['relax','relaxes','relaxed','relaxing'], ['remember','remembers','remembered','remembering'],
  ['repeat','repeats','repeated','repeating'], ['reply','replies','replied','replying'],
  ['report','reports','reported','reporting'], ['return','returns','returned','returning'],
  ['roll','rolls','rolled','rolling'], ['rub','rubs','rubbed','rubbing'],
  ['rule','rules','ruled','ruling'], ['rush','rushes','rushed','rushing'],
  ['save','saves','saved','saving'], ['search','searches','searched','searching'],
  ['seem','seems','seemed','seeming'], ['serve','serves','served','serving'],
  ['sign','signs','signed','signing'], ['ski','skis','skied','skiing'],
  ['smile','smiles','smiled','smiling'], ['snow','snows','snowed','snowing'],
  ['solve','solves','solved','solving'], ['start','starts','started','starting'],
  ['stay','stays','stayed','staying'], ['stop','stops','stopped','stopping'],
  ['study','studies','studied','studying'], ['suggest','suggests','suggested','suggesting'],
  ['talk','talks','talked','talking'], ['thank','thanks','thanked','thanking'],
  ['touch','touches','touched','touching'], ['train','trains','trained','training'],
  ['travel','travels','travelled','travelling'], ['try','tries','tried','trying'],
  ['type','types','typed','typing'], ['use','uses','used','using'],
  ['visit','visits','visited','visiting'], ['wait','waits','waited','waiting'],
  ['walk','walks','walked','walking'], ['want','wants','wanted','wanting'],
  ['warm','warms','warmed','warming'], ['wash','washes','washed','washing'],
  ['watch','watches','watched','watching'], ['wave','waves','waved','waving'],
  ['wish','wishes','wished','wishing'], ['work','works','worked','working'],
  ['worry','worries','worried','worrying'],
]

test('177 个常见规则动词变位全部正确', () => {
  assert.equal(REGULAR_CASES.length, 177)
  for (const [base, s, past, ing] of REGULAR_CASES) {
    assert.equal(thirdS(base), s, `${base} 三单`)
    assert.equal(pastTense(base), past, `${base} 过去式`)
    assert.equal(pastParticiple(base), past, `${base} 过去分词`)
    assert.equal(ingForm(base), ing, `${base} 现在分词`)
  }
})

test('用户报告的双写/ie/ee 边界案例', () => {
  const cases = {
    play: ['plays','played','playing'], open: ['opens','opened','opening'],
    visit: ['visits','visited','visiting'], listen: ['listens','listened','listening'],
    offer: ['offers','offered','offering'], enter: ['enters','entered','entering'],
    happen: ['happens','happened','happening'], fix: ['fixes','fixed','fixing'],
    mix: ['mixes','mixed','mixing'], relax: ['relaxes','relaxed','relaxing'],
    snow: ['snows','snowed','snowing'], allow: ['allows','allowed','allowing'],
    follow: ['follows','followed','following'], borrow: ['borrows','borrowed','borrowing'],
    die: ['dies','died','dying'], agree: ['agrees','agreed','agreeing'],
    quiz: ['quizzes','quizzed','quizzing'],
  }
  for (const [base, expected] of Object.entries(cases)) {
    assert.deepEqual([thirdS(base), pastTense(base), ingForm(base)], expected, base)
  }
})

test('三单特判与 16 个补充动词', () => {
  assert.deepEqual(
    ['be','have','do','go','teach','catch','fly'].map(thirdS),
    ['is','has','does','goes','teaches','catches','flies'],
  )
  const expected = {
    hit: ['hit','hit','hitting'], spend: ['spent','spent','spending'],
    split: ['split','split','splitting'], quit: ['quit / quitted','quit / quitted','quitting'],
    forbid: ['forbade','forbidden','forbidding'], forgive: ['forgave','forgiven','forgiving'],
    bleed: ['bled','bled','bleeding'], sting: ['stung','stung','stinging'],
    bind: ['bound','bound','binding'], slide: ['slid','slid','sliding'],
    bet: ['bet / betted','bet / betted','betting'], dream: ['dreamed / dreamt','dreamed / dreamt','dreaming'],
    light: ['lit / lighted','lit / lighted','lighting'], smell: ['smelled / smelt','smelled / smelt','smelling'],
    spell: ['spelled / spelt','spelled / spelt','spelling'], speed: ['sped / speeded','sped / speeded','speeding'],
  }
  for (const [base, forms] of Object.entries(expected)) {
    assert.deepEqual([pastTense(base), pastParticiple(base), ingForm(base)], forms, base)
  }
})

test('52 道练习均有至少 3 个完整选项且包含正确答案', () => {
  const quiz = [...Object.values(LEC).flatMap(x => x.quiz), ...Object.values(EXAM).flat()]
  assert.equal(quiz.length, 52)
  for (const q of quiz) {
    const opts = practiceOptions(q)
    assert.ok(opts.length >= 3, `${q[0]} 选项不足：${opts}`)
    assert.ok(opts.includes(q[2]), `${q[0]} 缺正确答案`)
    assert.equal(new Set(opts).size, opts.length, `${q[0]} 选项重复`)
    assert.ok(opts.every(o => typeof o === 'string' && o.trim()), `${q[0]} 含空选项`)
  }
  const multiBlank = LEC['现在-完成'].quiz[0]
  assert.ok(practiceOptions(multiBlank).includes('have / eaten'))
  assert.ok(practiceOptions(multiBlank).every(o => o !== 'have' && o !== 'eaten'))
  const know = Object.values(EXAM).flat().find(q => q[0].includes('I am know him'))
  assert.equal(know[2], 'knows')
  assert.ok(practiceOptions(know).length >= 3)
})

test('规则形态反查回验，不返回拼写残片', () => {
  assert.equal(reverse('goes'), 'go')
  assert.equal(reverse('watches'), 'watch')
  assert.equal(reverse('studies'), 'study')
  assert.equal(reverse('stopped'), 'stop')
  assert.equal(reverse('writing'), 'write')
  assert.equal(reverse('died'), 'die')
  assert.equal(reverse('quizzes'), 'quiz')
})
