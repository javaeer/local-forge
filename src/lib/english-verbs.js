// 英语语法工作台 · 数据内核（从产品原型精确导出，零手工转录）
// 纯函数 / 纯数据，零 DOM 依赖，Node 可直接单测。

// 122 条常见不规则/变体动词 [base, past, pp, ing, 中文, 音标]（core 级，零下载）
export const IRREG = [["be", "was / were", "been", "being", "是", "/biː/"], ["have", "had", "had", "having", "有", "/hæv/"], ["do", "did", "done", "doing", "做", "/duː/"], ["go", "went", "gone", "going", "去", "/ɡoʊ/"], ["get", "got", "got / gotten", "getting", "得到", "/ɡet/"], ["make", "made", "made", "making", "制作", "/meɪk/"], ["take", "took", "taken", "taking", "拿", "/teɪk/"], ["come", "came", "come", "coming", "来", "/kʌm/"], ["see", "saw", "seen", "seeing", "看见", "/siː/"], ["know", "knew", "known", "knowing", "知道", "/noʊ/"], ["think", "thought", "thought", "thinking", "认为", "/θɪŋk/"], ["say", "said", "said", "saying", "说", "/seɪ/"], ["tell", "told", "told", "telling", "告诉", "/tel/"], ["find", "found", "found", "finding", "找到", "/faɪnd/"], ["give", "gave", "given", "giving", "给", "/ɡɪv/"], ["eat", "ate", "eaten", "eating", "吃", "/iːt/"], ["drink", "drank", "drunk", "drinking", "喝", "/drɪŋk/"], ["run", "ran", "run", "running", "跑", "/rʌn/"], ["begin", "began", "begun", "beginning", "开始", "/bɪˈɡɪn/"], ["read", "read", "read", "reading", "读", "/riːd/"], ["write", "wrote", "written", "writing", "写", "/raɪt/"], ["set", "set", "set", "setting", "设置", "/set/"], ["put", "put", "put", "putting", "放", "/pʊt/"], ["cut", "cut", "cut", "cutting", "切", "/kʌt/"], ["let", "let", "let", "letting", "让", "/let/"], ["hurt", "hurt", "hurt", "hurting", "伤害", "/hɜːrt/"], ["cost", "cost", "cost", "costing", "花费", "/kɔːst/"], ["send", "sent", "sent", "sending", "发送", "/send/"], ["build", "built", "built", "building", "建造", "/bɪld/"], ["buy", "bought", "bought", "buying", "买", "/baɪ/"], ["bring", "brought", "brought", "bringing", "带来", "/brɪŋ/"], ["sell", "sold", "sold", "selling", "卖", "/sel/"], ["pay", "paid", "paid", "paying", "支付", "/peɪ/"], ["meet", "met", "met", "meeting", "遇见", "/miːt/"], ["sit", "sat", "sat", "sitting", "坐", "/sɪt/"], ["stand", "stood", "stood", "standing", "站", "/stænd/"], ["lose", "lost", "lost", "losing", "丢失", "/luːz/"], ["win", "won", "won", "winning", "赢", "/wɪn/"], ["break", "broke", "broken", "breaking", "打破", "/breɪk/"], ["hold", "held", "held", "holding", "握住", "/hoʊld/"], ["catch", "caught", "caught", "catching", "抓住", "/kætʃ/"], ["teach", "taught", "taught", "teaching", "教", "/tiːtʃ/"], ["forget", "forgot", "forgotten", "forgetting", "忘记", "/fərˈɡet/"], ["speak", "spoke", "spoken", "speaking", "说", "/spiːk/"], ["choose", "chose", "chosen", "choosing", "选择", "/tʃuːz/"], ["grow", "grew", "grown", "growing", "生长", "/ɡroʊ/"], ["lie", "lay", "lain", "lying", "躺", "/laɪ/"], ["lay", "laid", "laid", "laying", "放置", "/leɪ/"], ["rise", "rose", "risen", "rising", "升起", "/raɪz/"], ["feel", "felt", "felt", "feeling", "感觉", "/fiːl/"], ["keep", "kept", "kept", "keeping", "保持", "/kiːp/"], ["leave", "left", "left", "leaving", "离开", "/liːv/"], ["sleep", "slept", "slept", "sleeping", "睡觉", "/sliːp/"], ["wear", "wore", "worn", "wearing", "穿", "/wer/"], ["hide", "hid", "hidden", "hiding", "隐藏", "/haɪd/"], ["steal", "stole", "stolen", "stealing", "偷", "/stiːl/"], ["throw", "threw", "thrown", "throwing", "扔", "/θroʊ/"], ["draw", "drew", "drawn", "drawing", "画", "/drɔː/"], ["show", "showed", "shown", "showing", "展示", "/ʃoʊ/"], ["fall", "fell", "fallen", "falling", "落下", "/fɔːl/"], ["ride", "rode", "ridden", "riding", "骑", "/raɪd/"], ["drive", "drove", "driven", "driving", "驾驶", "/draɪv/"], ["swim", "swam", "swum", "swimming", "游泳", "/swɪm/"], ["sing", "sang", "sung", "singing", "唱", "/sɪŋ/"], ["arise", "arose", "arisen", "arising", "出现", "/əˈraɪz/"], ["beat", "beat", "beaten", "beating", "打败", "/biːt/"], ["bear", "bore", "born", "bearing", "承受/生育", "/ber/"], ["become", "became", "become", "becoming", "变成", "/bɪˈkʌm/"], ["bend", "bent", "bent", "bending", "弯曲", "/bend/"], ["bite", "bit", "bitten", "biting", "咬", "/baɪt/"], ["blow", "blew", "blown", "blowing", "吹", "/bloʊ/"], ["burn", "burnt", "burnt", "burning", "燃烧", "/bɜːrn/"], ["deal", "dealt", "dealt", "dealing", "处理", "/diːl/"], ["dig", "dug", "dug", "digging", "挖", "/dɪɡ/"], ["feed", "fed", "fed", "feeding", "喂养", "/fiːd/"], ["fight", "fought", "fought", "fighting", "战斗", "/faɪt/"], ["fly", "flew", "flown", "flying", "飞", "/flaɪ/"], ["freeze", "froze", "frozen", "freezing", "冻结", "/friːz/"], ["hang", "hung", "hung", "hanging", "悬挂", "/hæŋ/"], ["hear", "heard", "heard", "hearing", "听见", "/hɪr/"], ["kneel", "knelt", "knelt", "kneeling", "跪", "/niːl/"], ["lead", "led", "led", "leading", "领导", "/liːd/"], ["learn", "learnt", "learnt", "learning", "学习", "/lɜːrn/"], ["lend", "lent", "lent", "lending", "借出", "/lend/"], ["mean", "meant", "meant", "meaning", "意味着", "/miːn/"], ["mistake", "mistook", "mistaken", "mistaking", "弄错", "/mɪˈsteɪk/"], ["ring", "rang", "rung", "ringing", "响/打电话", "/rɪŋ/"], ["seek", "sought", "sought", "seeking", "寻找", "/siːk/"], ["shake", "shook", "shaken", "shaking", "摇动", "/ʃeɪk/"], ["shine", "shone", "shone", "shining", "发光", "/ʃaɪn/"], ["shoot", "shot", "shot", "shooting", "射击", "/ʃuːt/"], ["shut", "shut", "shut", "shutting", "关闭", "/ʃʌt/"], ["sink", "sank", "sunk", "sinking", "下沉", "/sɪŋk/"], ["spread", "spread", "spread", "spreading", "传播", "/spred/"], ["spring", "sprang", "sprung", "springing", "涌现", "/sprɪŋ/"], ["stick", "stuck", "stuck", "sticking", "粘住", "/stɪk/"], ["strike", "struck", "struck", "striking", "打击", "/straɪk/"], ["swear", "swore", "sworn", "swearing", "发誓", "/swer/"], ["sweep", "swept", "swept", "sweeping", "打扫", "/swiːp/"], ["swing", "swung", "swung", "swinging", "摇摆", "/swɪŋ/"], ["tear", "tore", "torn", "tearing", "撕", "/ter/"], ["understand", "understood", "understood", "understanding", "理解", "/ˌʌndərˈstænd/"], ["wake", "woke", "woken", "waking", "醒来", "/weɪk/"], ["weep", "wept", "wept", "weeping", "哭泣", "/wiːp/"], ["wind", "wound", "wound", "winding", "缠绕", "/wɪnd/"], ["withdraw", "withdrew", "withdrawn", "withdrawing", "撤回", "/wɪðˈdrɔː/"]]

// 补充 16 个常见动词；dream/light/smell/spell/speed/quit/bet 同时保留规则变体。
IRREG.push(
  ['hit', 'hit', 'hit', 'hitting', '打', '/hɪt/'],
  ['spend', 'spent', 'spent', 'spending', '花费', '/spend/'],
  ['split', 'split', 'split', 'splitting', '劈开', '/splɪt/'],
  ['quit', 'quit / quitted', 'quit / quitted', 'quitting', '停止', '/kwɪt/'],
  ['forbid', 'forbade', 'forbidden', 'forbidding', '禁止', '/fərˈbɪd/'],
  ['forgive', 'forgave', 'forgiven', 'forgiving', '原谅', '/fərˈɡɪv/'],
  ['bleed', 'bled', 'bled', 'bleeding', '出血', '/bliːd/'],
  ['sting', 'stung', 'stung', 'stinging', '蜇', '/stɪŋ/'],
  ['bind', 'bound', 'bound', 'binding', '绑', '/baɪnd/'],
  ['slide', 'slid', 'slid', 'sliding', '滑动', '/slaɪd/'],
  ['bet', 'bet / betted', 'bet / betted', 'betting', '打赌', '/bet/'],
  ['dream', 'dreamed / dreamt', 'dreamed / dreamt', 'dreaming', '梦想', '/driːm/'],
  ['light', 'lit / lighted', 'lit / lighted', 'lighting', '点亮', '/laɪt/'],
  ['smell', 'smelled / smelt', 'smelled / smelt', 'smelling', '闻', '/smel/'],
  ['spell', 'spelled / spelt', 'spelled / spelt', 'spelling', '拼写', '/spel/'],
  ['speed', 'sped / speeded', 'sped / speeded', 'speeding', '加速', '/spiːd/'],
)

// read 等「同形异音」动词：过去式 / 过去分词读音与原型不同，需单独标注
export const IRREG_PRON = { read: { past: '/red/', pp: '/red/' } }

// 16 时态结构助动词链（末元素决定实义动词形态）
export const AUX_CHAIN = {
  '现在-一般': [], '现在-进行': ['am/is/are'], '现在-完成': ['have/has'], '现在-完成进行': ['have/has','been'],
  '过去-一般': [], '过去-进行': ['was/were'], '过去-完成': ['had'], '过去-完成进行': ['had','been'],
  '将来-一般': ['will'], '将来-进行': ['will','be'], '将来-完成': ['will','have'], '将来-完成进行': ['will','have','been'],
  '过去将来-一般': ['would'], '过去将来-进行': ['would','be'], '过去将来-完成': ['would','have'], '过去将来-完成进行': ['would','have','been'],
}

const ROW = new Map(IRREG.map((r) => [r[0], r]))
const isBe = (v) => v === 'be'

// 三单：辅音+y→ies；s/x/z/ch/sh/o→es；be/have 特判；其余+s
export function thirdS(v) {
  v = String(v || '').trim().toLowerCase()
  if (!v) return ''
  if (isBe(v)) return 'is'
  if (v === 'have') return 'has'
  if (v === 'quiz') return 'quizzes'
  if (/[bcdfghjklmnpqrstvwxyz]y$/.test(v)) return v.slice(0, -1) + 'ies'
  if (/(s|x|z|ch|sh|o)$/.test(v)) return v + 'es'
  return v + 's'
}

// 双写只能识别「重读闭音节 + 单辅音」。仅靠末尾 CVC 会把
// open / visit / offer / happen 等非重读末音节误判为双写。
// 单音节 CVC 自动判断；多音节但确实双写的常见词用显式表覆盖。
const DOUBLE_MULTI = new Set([
  'admit', 'cancel', 'commit', 'control', 'equal', 'focus', 'format', 'kidnap',
  'label', 'model', 'occur', 'permit', 'prefer', 'refer', 'regret', 'signal',
  'travel', 'worship',
])
const NO_DOUBLE_ONE = new Set(['open'])
function doublesFinal(v) {
  if (v === 'quiz') return true
  if (DOUBLE_MULTI.has(v)) return true
  if (NO_DOUBLE_ONE.has(v)) return false
  // 元音字母组数量只作保守启发式：多音节词不进入自动双写分支。
  const vowelGroups = v.match(/[aeiouy]+/g) || []
  if (vowelGroups.length !== 1) return false
  return /[bcdfghjklmnpqrstvwxyz][aeiou][bcdfghjklmnpqrst]$/.test(v)
    && !/[wxy]$/.test(v)
}

// 过去式 / 过去分词（规则）：辅音+y→ied；ie→ied；ee 不去 e；
// 重读闭音节双写末辅音；普通 e 结尾去 e+ed；其余+ed。
function regularPast(v) {
  if (isBe(v)) return 'was'
  if (/[bcdfghjklmnpqrstvwxyz]y$/.test(v)) return v.slice(0, -1) + 'ied'
  if (/ie$/.test(v)) return v.slice(0, -2) + 'ied'
  if (doublesFinal(v)) return v + v.slice(-1) + 'ed'
  if (/e$/.test(v)) return v + 'd'
  return v + 'ed'
}
export function pastTense(v) {
  v = String(v || '').trim().toLowerCase()
  if (!v) return ''
  const r = ROW.get(v)
  return r ? r[1] : regularPast(v)
}
export function pastParticiple(v) {
  v = String(v || '').trim().toLowerCase()
  if (!v) return ''
  if (isBe(v)) return 'been'
  const r = ROW.get(v)
  return r ? r[2] : regularPast(v)
}
export function ingForm(v) {
  v = String(v || '').trim().toLowerCase()
  if (!v) return ''
  if (isBe(v)) return 'being'
  const r = ROW.get(v)
  if (r) return r[3]
  // die→dying；agree/see/flee 等 ee 结尾直接+ing；普通 e 结尾去 e。
  if (/ie$/.test(v)) return v.slice(0, -2) + 'ying'
  if (doublesFinal(v)) return v + v.slice(-1) + 'ing'
  if (/ee$/.test(v)) return v + 'ing'
  if (/e$/.test(v)) return v.slice(0, -1) + 'ing'
  return v + 'ing'
}
// 任意形态反查原形：went→go, written→write, studies→study, watches→watch。
// 先还原候选词，再用变位函数回验，避免 watches→watche、goes→goe 等假反查。
export function reverse(word) {
  const w = String(word || '').trim().toLowerCase()
  if (!w) return null
  for (const r of IRREG) for (const f of [r[0], r[1], r[2], r[3]])
    if (f.toLowerCase().split(/\s*\/\s*/).includes(w)) return r[0]

  const candidates = new Set()
  if (w === 'quizzes') candidates.add('quiz')
  if (/ies$/.test(w)) {
    const stem = w.slice(0, -3)
    if (stem.length > 2 && stem.at(-1) === stem.at(-2)) candidates.add(stem.slice(0, -1))
    candidates.add(stem + 'y')
  }
  if (/(es|s)$/.test(w)) {
    if (w.endsWith('es')) candidates.add(w.slice(0, -2))
    candidates.add(w.replace(/(es|s)$/, ''))
  }
  if (/ied$/.test(w)) {
    if (['died', 'tied', 'lied'].includes(w)) candidates.add(w.slice(0, -2) + 'e')
    candidates.add(w.slice(0, -3) + 'y')
  }
  if (/ing$/.test(w)) {
    const b = w.slice(0, -3)
    if (b.length > 2 && b.at(-1) === b.at(-2)) candidates.add(b.slice(0, -1))
    candidates.add(b)
    candidates.add(b + 'e')
    if (b.endsWith('y')) candidates.add(b.slice(0, -1) + 'ie')
  }
  if (/ed$/.test(w)) {
    const b = w.slice(0, -2)
    if (b.length > 2 && b.at(-1) === b.at(-2)) candidates.add(b.slice(0, -1))
    if (b.endsWith('i')) candidates.add(b + 'e')
    candidates.add(b)
    candidates.add(b + 'e')
  }
  for (const c of candidates) {
    if (!c) continue
    if ([thirdS(c), pastTense(c), pastParticiple(c), ingForm(c)].includes(w)) return c
  }
  return null
}
// 6 形态（视图变位生成器消费）
export function conjugate(v) {
  v = String(v || '').trim().toLowerCase()
  if (!v) return null
  const r = ROW.get(v)
  const note = IRREG_PRON[v]
  return {
    base: v, s: thirdS(v), past: pastTense(v), pp: pastParticiple(v), ing: ingForm(v),
    zh: r ? r[4] : '', ipa: r ? r[5] : '',
    regular: !r,
    pastIpa: note ? note.past : '', ppIpa: note ? note.pp : '',
  }
}

// 三态句式生成：陈述 / 否定 / 疑问。修复审计问题——
//   he + write → He writes. / He doesn't write. / Does he write?（补主语、问号前无空格）
//   be 动词在 16 时态中形式完整（is/was/has been/will be…）
export function makeSentence(subject, verb, time, aspect) {
  const rawSubj = String(subject || 'he').trim()
  const subj = rawSubj ? rawSubj[0].toUpperCase() + rawSubj.slice(1) : 'He'
  const v = String(verb || 'write').trim().toLowerCase()
  const chain = AUX_CHAIN[time + '-' + aspect]
  if (!chain) return null
  const third = /^(he|she|it)$/i.test(subj)
  const beRoot = isBe(v)

  const formOf = () => {
    const last = chain[chain.length - 1]
    if (last === 'been' || last === 'be' || last === 'am/is/are' || last === 'was/were') return ingForm(v)
    if (last === 'have/has' || last === 'had') return pastParticiple(v)
    if (last === 'will' || last === 'would') return v
    // 链空：一般现在/一般过去
    if (time === '过去') return pastTense(v)
    return third ? thirdS(v) : v
  }

  // 第一助动词（含 do 支撑）
  const auxFor = () => {
    if (chain.length) return chain[0]
    if (time === '过去') return 'did'
    return third ? 'does' : 'do'
  }
  // be 动词陈述句：助动词链 + be 的适当形式（be 自身即实义，无需 do 支撑）
  const auxForBe = () => chain.length ? chain[0] : (time === '过去' ? 'was/were 依主语' : (third ? 'is' : 'am/are'))

  const core = formOf()
  let aff, neg, qua
  if (beRoot && !chain.length) {
    const b = time === '过去' ? (third ? 'was' : 'were') : (third ? 'is' : (subj.toLowerCase() === 'i' ? 'am' : 'are'))
    aff = `${subj} ${b}.`
    neg = `${subj} ${b} not.`
    qua = `${b} ${subj}?`
  } else if (chain.length) {
    const a0 = chain[0]
    const disp = a0 === 'have/has' ? (third ? 'has' : 'have')
      : a0 === 'am/is/are' ? (third ? 'is' : (subj.toLowerCase() === 'i' ? 'am' : 'are'))
      : a0 === 'was/were' ? (third ? 'was' : 'were') : a0
    const rest = chain.slice(1)
    aff = `${subj} ${disp} ${rest.concat(core).join(' ')}.`.replace(/\s+/g, ' ').replace(' .', '.')
    neg = `${subj} ${disp} not ${rest.concat(core).join(' ')}.`.replace(/\s+/g, ' ').replace(' .', '.')
    qua = `${disp[0].toUpperCase()+disp.slice(1)} ${subj.toLowerCase()} ${rest.concat(core).join(' ')}?`.replace(/\s+/g, ' ').replace(' ?', '?')
  } else {
    const d = time === '过去' ? 'did' : (third ? 'does' : 'do')
    const dCap = d[0].toUpperCase() + d.slice(1)
    aff = `${subj} ${core}.`
    neg = `${subj} ${d} not ${v}.`
    qua = `${dCap} ${subj.toLowerCase()} ${v}?`
  }
  return { affirmative: aff, negative: neg, interrogative: qua, structure: AUX_CHAIN[time + '-' + aspect] }
}

// 自检（供 selftest.js / SelfTestPanel）
export function selfTest() {
  const items = []
  const T = (id, title, fn) => { try { items.push({ id, title, ok: true, detail: fn() }) } catch (e) { items.push({ id, title, ok: false, error: { message: e.message } }) } }
  T('irreg-count', '不规则动词表', () => { if (IRREG.length !== 122) throw new Error('应为 122 条，实际 ' + IRREG.length); return '122 条' })
  T('reverse-went', '形态反查 went→go', () => { const r = reverse('went'); if (r !== 'go') throw new Error('得到 ' + r); return 'go' })
  T('third-s', '三单规则', () => { const c = [thirdS('study'), thirdS('watch'), thirdS('go'), thirdS('be')]; if (c.join() !== 'studies,watches,goes,is') throw new Error(c.join()); return c.join(' / ') })
  T('regular-past', '规则变位双写/去e', () => { const c = [pastTense('stop'), pastTense('plan'), pastTense('write')]; if (c.join() !== 'stopped,planned,wrote') throw new Error(c.join()); return c.join(' / ') })
  T('sentence-he', 'he+write 三态', () => { const s = makeSentence('he', 'write', '现在', '一般'); if (s.affirmative !== 'He writes.') throw new Error(s.affirmative); if (s.interrogative !== 'Does he write?') throw new Error(s.interrogative); return s.affirmative + ' / ' + s.negative + ' / ' + s.interrogative })
  T('sentence-be', 'be 动词 16 时态', () => { let n = 0; for (const t of ['现在','过去','将来','过去将来']) for (const a of ['一般','进行','完成','完成进行']) { const s = makeSentence('he', 'be', t, a); if (!s || !s.affirmative) throw new Error(t + a); n++ } return n + ' 个时态句式完整' })
  T('read-pron', 'read 过去式读音标注', () => { const c = conjugate('read'); if (c.pastIpa !== '/red/') throw new Error('缺 /red/ 标注'); return '/red/' })
  return { module: 'english-verbs', items }
}
