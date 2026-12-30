<script setup>
import { ref, computed, onMounted } from 'vue'
import HelpTip from '../../components/HelpTip.vue'
import { T } from '../../lib/i18n.dev.js'
import { coreStatus } from '../../lib/offline.js'
import { IRREG, conjugate, makeSentence, selfTest as verbsSelfTest } from '../../lib/english-verbs.js'
import { LEC, STRUCT, ASPECTS, TIMES, SIG, lectureOf, structOf, signalsFor } from '../../lib/english-tenses-content.js'
import { EXAM, CONTRASTS, examCount, practiceOptions } from '../../lib/tense-contrast.js'
import { TERMS, PATS, TERM_CATS, PAT_CATS, termsByCat, patsByCat } from '../../lib/english-grammar-kb.js'
defineProps({ locked: { type: Boolean, default: false }, preset: { type: String, default: '' } })

/* ---------- 五工位 ---------- */
const STATIONS = [
  { id: 'matrix', label: '时态矩阵' },
  { id: 'conjugate', label: '动词变位' },
  { id: 'terms', label: '术语解剖' },
  { id: 'patterns', label: '句型库' },
  { id: 'exam', label: '闯关测验' },
]
const active = ref('matrix')
const stationIdx = computed(() => Math.max(0, STATIONS.findIndex((x) => x.id === active.value)))
const gridOpen = ref(false)
function go(id) {
  active.value = id
  gridOpen.value = false
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

/* ---------- 词典增强条：异步订阅 SW 内核就绪态，不静态 import dict.js ---------- */
const dictReady = ref(false)
const dictChecked = ref(false)
onMounted(async () => {
  try {
    const g = await coreStatus()
    dictReady.value = !!(g && g['dict-en'] && g['dict-en'].ready)
  } catch { dictReady.value = false }
  finally { dictChecked.value = true }
})

/* ---------- 工位①：时态矩阵 ---------- */
const sel = ref({ t: '现在', a: '完成' })
const lecture = computed(() => lectureOf(sel.value.t, sel.value.a))
const struct = computed(() => structOf(sel.value.t, sel.value.a))
const layer = ref('use')
const LAYERS = [
  { id: 'use', label: '用法语境' }, { id: 'ex', label: '真实例句' },
  { id: 'contrast', label: '近义辨析' }, { id: 'err', label: '易错诊断' }, { id: 'quiz', label: '梯度练习' },
]
function pickCell(t, a) { sel.value = { t, a }; layer.value = 'use' }
function setLayer(id) { layer.value = id }
const MATERIALS = computed(() => {
  const d = lecture.value
  if (!d) return {}
  return {
    use: d.use,
    ex: d.ex,
    contrast: (d.contrast || []).map(c => `<div class="cbox"><b>${c[0]}</b>${c[1]}</div>`).join(''),
    err: d.err,
    quiz: (d.quiz || []).map(q => ({
      q: q[0], base: q[1], ans: q[2],
      opts: practiceOptions(q),
    })),
  }
})
const quizDone = ref({})
function answerQuiz(qi, oi, ans) {
  if (quizDone.value[qi]) return
  quizDone.value[qi] = { pick: oi, ans }
}
const signals = ref('')
const signalHits = computed(() => signals.value ? signalsFor(...signals.value.split('|')) : [])

/* ---------- 工位②：动词变位 ---------- */
const verbInput = ref('write')
const verbCard = ref(null)
function runConjugate() { verbCard.value = conjugate(verbInput.value) }
runConjugate()
const irrQuery = ref('')
const irrRows = computed(() => {
  const q = irrQuery.value.trim().toLowerCase()
  if (!q) return IRREG
  return IRREG.filter(r => r.some(x => String(x).toLowerCase().includes(q)))
})
const sentenceSubj = ref('he')
const sentenceVerb = ref('write')
const sentenceTense = ref('现在')
const sentenceAspect = ref('一般')
const sentence = computed(() => makeSentence(sentenceSubj.value, sentenceVerb.value, sentenceTense.value, sentenceAspect.value))

/* ---------- 工位③：术语解剖 ---------- */
const termCat = ref('all')
const termList = computed(() => termsByCat(termCat.value).map(([k, v]) => ({ k, ...v })))
const termSel = ref(null)
function pickTerm(k) { termSel.value = k }
onMounted(() => { if (!termSel.value && TERMS.tense) termSel.value = 'tense' })
const termDetail = computed(() => termSel.value ? TERMS[termSel.value] : null)

/* ---------- 工位④：句型库 ---------- */
const patCat = ref('all')
const patList = computed(() => patsByCat(patCat.value))

/* ---------- 工位⑤：闯关测验 ---------- */
const examScore = ref(0)
const examPicked = ref({})
const examEntries = computed(() => Object.entries(EXAM))
function answerExam(li, qi, opt, ans) {
  const key = li + '-' + qi
  if (examPicked.value[key]) return
  examPicked.value[key] = { opt, ans, correct: opt === ans }
  if (opt === ans) examScore.value++
}
function levelScore(li) {
  const qs = EXAM[examEntries.value[li][0]]
  let n = 0
  qs.forEach((_, qi) => { const p = examPicked.value[li + '-' + qi]; if (p && p.correct) n++ })
  return n
}
function resetExam() { examPicked.value = {}; examScore.value = 0 }
</script>

<template>
  <section class="gw">
    <!-- 页头三件套 -->
    <h1 v-if="!locked" class="page-title">{{ T('gw.pageTitle') }}</h1>
    <p v-if="!locked" class="page-sub">{{ T('gw.pageSub') }}</p>
    <HelpTip :title="T('gw.helpTitle')" icon="bi-shield-lock">
      {{ T('gw.helpBody') }}
    </HelpTip>

    <!-- 词典增强条：装载 ECDICT 才显示，未装载静默隐藏 -->
    <div v-if="dictReady" class="dict-bar">
      <span class="db-dot"></span>
      <b>{{ T('gw.dictOn') }}</b>
      <span>{{ T('gw.dictOnDesc') }}</span>
    </div>

    <!-- 五工位切换（窄屏横向滑动 + 计数/宫格） -->
    <div class="st-bar">
      <nav class="stations" aria-label="工位切换">
        <button v-for="(s, i) in STATIONS" :key="s.id"
          :class="{ on: active === s.id }" @click="go(s.id)">
          <span class="sn">{{ '①②③④⑤'[i] }}</span>{{ s.label }}
        </button>
      </nav>
      <button type="button" class="st-count" :aria-expanded="gridOpen" aria-label="工位导航"
        @click="gridOpen = !gridOpen">
        {{ stationIdx + 1 }}/{{ STATIONS.length }}
        <i class="bi" :class="gridOpen ? 'bi-chevron-up' : 'bi-chevron-right'"></i>
      </button>
    </div>
    <div v-if="gridOpen" class="st-grid">
      <button v-for="(s, i) in STATIONS" :key="'g-' + s.id" :class="{ on: active === s.id }" @click="go(s.id)">
        <span class="sn">{{ '①②③④⑤'[i] }}</span>{{ s.label }}
      </button>
    </div>

    <!-- ===== 工位① 时态矩阵 ===== -->
    <div v-show="active === 'matrix'" class="station">
      <div class="blk-head"><h2>{{ T('gw.s1Title') }}</h2><span class="num">{{ T('gw.s1Sub') }}</span></div>
      <div class="panel matrix-wrap">
        <div class="matrix">
          <div class="hd"></div>
          <div class="hd" v-for="t in TIMES" :key="'h' + t">{{ t }}</div>
          <template v-for="a in ASPECTS" :key="a">
            <div class="mlabel">{{ a }}</div>
            <div v-for="t in TIMES" :key="t + a" class="cell"
              :class="{ sel: sel.t === t && sel.a === a }" @click="pickCell(t, a)">
              <div class="cname">{{ t + ' · ' + a }}</div>
              <div class="cstruct" v-safe-html="structOf(t, a)"></div>
            </div>
          </template>
        </div>
      </div>

      <div class="panel lecture" v-if="lecture">
        <div class="lhead">
          <div class="lt">{{ sel.t + ' · ' + sel.a }}</div>
          <div class="lf">{{ struct }}</div>
        </div>
        <div class="ltabs">
          <button v-for="l in LAYERS" :key="l.id" :class="{ on: layer === l.id }" @click="setLayer(l.id)">{{ l.label }}</button>
        </div>
        <div class="lbody">
          <div v-if="layer === 'use'" v-safe-html="lecture.use"></div>
          <div v-else-if="layer === 'ex'" v-safe-html="lecture.ex"></div>
          <div v-else-if="layer === 'contrast'" class="contrast" v-safe-html="MATERIALS.contrast"></div>
          <div v-else-if="layer === 'err'" v-safe-html="lecture.err"></div>
          <div v-else-if="layer === 'quiz'">
            <div class="quiz-q" v-for="(q, qi) in MATERIALS.quiz" :key="qi">
              <div class="q">{{ q.q }}</div>
              <div class="opts">
                <button v-for="(o, oi) in q.opts" :key="oi"
                  :class="{ ok: quizDone[qi] && o === q.ans, no: quizDone[qi] && o !== q.ans && quizDone[qi].pick === oi }"
                  :disabled="!!quizDone[qi]" @click="answerQuiz(qi, oi, q.ans)">{{ o }}</button>
              </div>
              <div class="exp" :class="{ show: quizDone[qi] }">正确答案：<b>{{ q.ans }}</b>　原形：{{ q.base }}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('gw.signalsTitle') }}</h2><span class="num">{{ T('gw.signalsSub') }}</span></div>
      <div class="panel">
        <div class="chips">
          <button v-for="s in Object.keys(SIG)" :key="s" class="chip"
            :class="{ on: signals === s }" @click="signals = signals === s ? '' : s">{{ s }}</button>
        </div>
        <div class="signal-detail" v-if="signalHits.length">
          <div v-for="k in signalHits" :key="k" class="sd-row">
            <b>{{ k }}</b> <span class="en">{{ structOf(k.split('-')[0], k.split('-')[1]) }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- ===== 工位② 动词变位 ===== -->
    <div v-show="active === 'conjugate'" class="station">
      <div class="blk-head"><h2>{{ T('gw.conjTitle') }}</h2><span class="num">{{ T('gw.conjSub') }}</span></div>
      <div class="panel">
        <div class="row">
          <input v-model="verbInput" type="text" :placeholder="T('gw.conjPh')" @keydown.enter="runConjugate"
            style="font-size:16px;flex:1;min-width:160px" />
          <button class="btn" @click="runConjugate">{{ T('gw.conjBtn') }}</button>
        </div>
        <div class="verbcard" v-if="verbCard">
          <div class="vc" v-for="f in ['base','s','past','pp','ing']" :key="f">
            <div class="vk">{{ ({base:'原形',s:'三单',past:'过去式',pp:'过去分词',ing:'现在分词'})[f] }}</div>
            <div class="vv">{{ verbCard[f] }}</div>
          </div>
          <div class="vc note" v-if="verbCard.pastIpa">
            <div class="vk">{{ T('gw.pron') }}</div>
            <div class="vv">{{ verbCard.past }} {{ verbCard.pastIpa }}</div>
          </div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('gw.irrTitle') }}</h2><span class="num">{{ IRREG.length + ' ' + T('gw.irrUnit') }}</span></div>
      <div class="panel">
        <input v-model="irrQuery" type="text" :placeholder="T('gw.irrPh')" style="font-size:16px;width:100%" />
        <div class="irr-scroll">
          <table class="irr-table">
            <thead><tr><th>原形</th><th>过去式</th><th>过去分词</th><th>现在分词</th><th>释义</th><th>音标</th></tr></thead>
            <tbody>
              <tr v-for="r in irrRows" :key="r[0]">
                <td data-l="原形"><b>{{ r[0] }}</b></td>
                <td data-l="过去式">{{ r[1] }}</td>
                <td data-l="过去分词">{{ r[2] }}</td>
                <td data-l="现在分词">{{ r[3] }}</td>
                <td data-l="释义">{{ r[4] }}</td>
                <td data-l="音标"><span class="ipa">{{ r[5] }}</span></td>
              </tr>
            </tbody>
          </table>
          <div v-if="!irrRows.length" class="empty">{{ T('gw.irrEmpty') }}</div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('gw.sentTitle') }}</h2><span class="num">{{ T('gw.sentSub') }}</span></div>
      <div class="panel">
        <div class="row">
          <select v-model="sentenceSubj"><option>he</option><option>she</option><option>it</option><option>I</option><option>they</option></select>
          <input v-model="sentenceVerb" type="text" style="font-size:16px;width:100px" />
          <select v-model="sentenceTense"><option v-for="t in TIMES" :key="t">{{ t }}</option></select>
          <select v-model="sentenceAspect"><option v-for="a in ASPECTS" :key="a">{{ a }}</option></select>
        </div>
        <div class="sent-result" v-if="sentence">
          <div><span class="lab">{{ T('gw.affirm') }}</span><b>{{ sentence.affirmative }}</b></div>
          <div><span class="lab">{{ T('gw.neg') }}</span><b>{{ sentence.negative }}</b></div>
          <div><span class="lab">{{ T('gw.inter') }}</span><b>{{ sentence.interrogative }}</b></div>
        </div>
      </div>
    </div>

    <!-- ===== 工位③ 术语解剖 ===== -->
    <div v-show="active === 'terms'" class="station">
      <div class="blk-head"><h2>{{ T('gw.termTitle') }}</h2><span class="num">{{ Object.keys(TERMS).length + ' ' + T('gw.termUnit') }}</span></div>
      <div class="filters">
        <button v-for="c in TERM_CATS" :key="c.id" :class="{ on: termCat === c.id }" @click="termCat = c.id">{{ c.label }}</button>
      </div>
      <div class="term-layout">
        <div class="term-grid">
          <div v-for="t in termList" :key="t.k" class="term" :class="{ on: termSel === t.k }" @click="pickTerm(t.k)">
            <div class="tn">{{ t.n }}<span class="te">{{ t.en }}</span></div>
          </div>
        </div>
        <div class="term-detail panel" v-if="termDetail">
          <h4>{{ termDetail.n }} <span class="te">{{ termDetail.en }}</span></h4>
          <div><span class="lab">{{ T('gw.literal') }}</span><span v-safe-html="termDetail.lit"></span></div>
          <div><span class="lab">{{ T('gw.role') }}</span><span v-safe-html="termDetail.role"></span></div>
          <div><span class="lab">{{ T('gw.why') }}</span><span v-safe-html="termDetail.why"></span></div>
          <div><span class="lab">{{ T('gw.example') }}</span><span class="en" v-safe-html="termDetail.ex"></span></div>
        </div>
      </div>
    </div>

    <!-- ===== 工位④ 句型库 ===== -->
    <div v-show="active === 'patterns'" class="station">
      <div class="blk-head"><h2>{{ T('gw.patTitle') }}</h2><span class="num">{{ PATS.length + ' ' + T('gw.patUnit') }}</span></div>
      <div class="filters">
        <button v-for="c in PAT_CATS" :key="c.id" :class="{ on: patCat === c.id }" @click="patCat = c.id">{{ c.label }}</button>
      </div>
      <div class="pat-grid">
        <div v-for="p in patList" :key="p[0]" class="pat panel">
          <div class="pt">{{ p[0] }}<span class="lv">{{ ({base:'基本',special:'特殊',clause:'从句'})[p[3]] }}</span></div>
          <div class="pf">{{ p[1] }}</div>
          <div class="pe" v-safe-html="p[2]"></div>
        </div>
      </div>
    </div>

    <!-- ===== 工位⑤ 闯关测验 ===== -->
    <div v-show="active === 'exam'" class="station">
      <div class="blk-head"><h2>{{ T('gw.examTitle') }}</h2><span class="num">{{ examScore + ' / ' + examCount() }}</span></div>
      <div class="row">
        <button class="btn ghost" @click="resetExam">{{ T('gw.examReset') }}</button>
      </div>
      <div v-for="(entry, li) in examEntries" :key="entry[0]" class="exam-level">
        <div class="level-title"><span>◆ {{ entry[0] }}</span><span class="bar"></span><span class="lv-score">{{ levelScore(li) + ' / 5' }}</span></div>
        <div class="exam-q panel" v-for="(q, qi) in entry[1]" :key="qi">
          <div class="num">{{ T('gw.q') + ' ' + (li * 5 + qi + 1) }}</div>
          <div class="q">{{ q[0] }}</div>
          <div class="opts">
            <button v-for="(o, oi) in practiceOptions(q)" :key="oi"
              :class="{ ok: examPicked[li+'-'+qi] && o === q[2], no: examPicked[li+'-'+qi] && examPicked[li+'-'+qi].opt === o && o !== q[2] }"
              :disabled="!!examPicked[li+'-'+qi]" @click="answerExam(li, qi, o, q[2])">{{ o }}</button>
          </div>
          <div class="exp" :class="{ show: examPicked[li+'-'+qi] }">{{ T('gw.answer') }}：<b>{{ q[2] }}</b>　{{ T('gw.base') }}：{{ q[1] }}</div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.gw { max-width: 1120px; margin: 0 auto; padding: 4px 0 40px; }
.en { color: var(--accent); font-family: var(--mono); }
.lab { color: var(--muted); font-size: 12px; display: inline-block; min-width: 92px; }
.hd-head { color: var(--muted); }

/* 词典增强条 */
.dict-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 10px 14px; margin: 0 0 14px; border: 1px solid var(--line);
  border-left: 3px solid var(--accent-2); border-radius: var(--radius-sm);
  background: var(--panel-2); font-size: 13px; color: var(--muted); }
.dict-bar b { color: var(--txt); }
.db-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent-2); box-shadow: 0 0 8px var(--accent-2); }

/* 工位切换 */
.st-bar { display: contents; }
.st-count { display: none; }
.stations { display: flex; gap: 8px; flex-wrap: wrap; position: sticky; top: 0; z-index: 20;
  padding: 10px 0; margin-bottom: 10px; background: var(--bg); }
.stations button { display: inline-flex; align-items: center; gap: 6px; cursor: pointer;
  padding: 9px 15px; border: 1px solid var(--line-strong); border-radius: 999px;
  background: var(--panel); color: var(--muted); font-size: 13px; white-space: nowrap; }
.stations button:hover { border-color: var(--accent); color: var(--txt); }
.stations button.on { background: var(--grad); color: var(--on-accent); border-color: transparent; font-weight: 700; }
.stations .sn { opacity: .8; }
.station { animation: fade .2s ease; }
@keyframes fade { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }

.blk-head { display: flex; align-items: baseline; gap: 12px; margin: 22px 0 10px; }
.blk-head h2 { font-size: 16px; margin: 0; color: var(--txt); }
.blk-head .num { font-size: 12px; color: var(--faint); }

/* 时态矩阵 */
.matrix-wrap { overflow-x: auto; }
.matrix { display: grid; grid-template-columns: 46px repeat(4, minmax(120px, 1fr)); gap: 6px; min-width: 560px; }
.matrix .hd { font-size: 12px; color: var(--muted); text-align: center; padding: 6px 0; font-weight: 600; }
.matrix .mlabel { font-size: 12px; color: var(--muted); display: flex; align-items: center; justify-content: center; writing-mode: vertical-rl; }
.matrix .cell { cursor: pointer; padding: 9px 8px; border: 1px solid var(--line); border-radius: var(--radius-sm);
  background: var(--panel-2); transition: .15s; min-height: 54px; }
.matrix .cell:hover { border-color: var(--accent); }
.matrix .cell.sel { border-color: var(--accent); background: var(--grad-soft); box-shadow: var(--glow); }
.matrix .cname { font-size: 11px; color: var(--faint); margin-bottom: 5px; }
.matrix .cstruct { font-size: 12px; color: var(--txt); font-family: var(--mono); line-height: 1.35; }
.matrix .cstruct :deep(b) { color: var(--accent); }

/* 五层讲解 */
.lecture { margin-top: 12px; padding: 0; overflow: hidden; }
.lhead { display: flex; align-items: baseline; gap: 14px; flex-wrap: wrap; padding: 14px 16px; border-bottom: 1px solid var(--line); background: var(--panel-2); }
.lhead .lt { font-size: 15px; font-weight: 700; color: var(--txt); }
.lhead .lf { font-family: var(--mono); color: var(--accent); font-size: 13px; }
.ltabs { display: flex; gap: 4px; flex-wrap: wrap; padding: 10px 16px 0; }
.ltabs button { cursor: pointer; padding: 6px 12px; border: 1px solid transparent; border-radius: 10px;
  background: transparent; color: var(--muted); font-size: 13px; }
.ltabs button:hover { color: var(--txt); }
.ltabs button.on { background: var(--grad-soft); border-color: var(--line-strong); color: var(--accent); font-weight: 600; }
.lbody { padding: 14px 16px 18px; font-size: 14px; line-height: 1.85; color: var(--txt); }
.lbody :deep(.en) { color: var(--accent); font-family: var(--mono); }
.lbody :deep(.zh) { color: var(--muted); }
.lbody :deep(.bad) { color: var(--danger); }
.lbody :deep(.good) { color: var(--accent-2); }
.contrast { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
.cbox { padding: 11px 13px; border: 1px solid var(--line); border-left: 3px solid var(--accent); border-radius: var(--radius-sm); background: var(--panel-2); }
.cbox b { display: block; color: var(--accent); margin-bottom: 4px; font-size: 13px; }
.quiz-q { padding: 10px 0; border-bottom: 1px dashed var(--line); }
.quiz-q .q { margin-bottom: 7px; }
.opts { display: flex; gap: 7px; flex-wrap: wrap; }
.opts button { cursor: pointer; padding: 5px 12px; min-height: 34px; border: 1px solid var(--line-strong); border-radius: 10px;
  background: var(--panel); color: var(--txt); font-size: 13px; font-family: var(--mono); min-height: 34px; }
.opts button.ok { border-color: var(--accent-2); color: var(--accent-2); background: rgba(52,211,153,.1); }
.opts button.no { border-color: var(--danger); color: var(--danger); }
.opts button:disabled { cursor: default; opacity: .78; }
.exp { font-size: 12px; color: var(--muted); margin-top: 7px; display: none; }
.quiz-q .exp { display: none; }
.exp.show, .quiz-q .exp.show { display: block; }

/* 标志词 */
.chips { display: flex; gap: 7px; flex-wrap: wrap; }
.chip { cursor: pointer; padding: 5px 11px; border: 1px solid var(--line-strong); border-radius: 999px;
  background: var(--panel); color: var(--muted); font-size: 12px; font-family: var(--mono); }
.chip:hover { border-color: var(--accent); color: var(--txt); }
.chip.on { border-color: var(--accent); color: var(--accent); background: var(--grad-soft); }
.signal-detail { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--line); }
.sd-row { padding: 5px 0; font-size: 13px; }
.sd-row b { color: var(--txt); margin-right: 8px; }

/* 变位卡 */
.verbcard { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; margin-top: 12px; }
.vc { padding: 12px 14px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--panel-2); }
.vc .vk { font-size: 11px; color: var(--muted); margin-bottom: 5px; }
.vc .vv { font-size: 17px; font-weight: 700; color: var(--accent); font-family: var(--mono); word-break: break-all; }
.vc.note .vv { font-size: 14px; color: var(--accent-3); }
input, select { padding: 9px 12px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm);
  background: var(--panel); color: var(--txt); outline: none; }
input:focus, select:focus { border-color: var(--accent); }

/* 不规则动词表 */
.irr-scroll { margin-top: 12px; max-height: 460px; overflow: auto; }
.irr-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.irr-table th { position: sticky; top: 0; text-align: left; padding: 8px 10px; color: var(--muted);
  font-size: 12px; font-weight: 600; background: var(--panel-solid); border-bottom: 1px solid var(--line-strong); }
.irr-table td { padding: 7px 10px; border-bottom: 1px solid var(--line); color: var(--txt); }
.irr-table td[data-l="原形"] b { color: var(--accent); }
.irr-table .ipa { color: var(--muted); font-family: var(--mono); font-size: 12px; }
.empty { text-align: center; color: var(--muted); padding: 24px; }

/* 句式生成 */
.sent-result { margin-top: 12px; display: grid; gap: 8px; }
.sent-result > div { padding: 10px 13px; border: 1px solid var(--line); border-left: 3px solid var(--accent); border-radius: var(--radius-sm); background: var(--panel-2); }
.sent-result b { color: var(--txt); font-family: var(--mono); font-size: 14px; }

/* 术语 */
.filters { display: flex; gap: 7px; flex-wrap: wrap; margin: 10px 0 14px; }
.filters button { cursor: pointer; padding: 6px 13px; border: 1px solid var(--line-strong); border-radius: 999px;
  background: var(--panel); color: var(--muted); font-size: 13px; }
.filters button.on { border-color: var(--accent); color: var(--accent); background: var(--grad-soft); }
.term-layout { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.term-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; align-content: start; }
.term { cursor: pointer; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--panel-2); }
.term:hover { border-color: var(--accent); }
.term.on { border-color: var(--accent); background: var(--grad-soft); }
.term .tn { font-size: 13px; font-weight: 700; color: var(--txt); }
.term .te { display: block; font-size: 11px; color: var(--faint); font-family: var(--mono); font-weight: 400; margin-top: 3px; }
.term-detail { padding: 16px; align-self: start; font-size: 13px; line-height: 1.8; }
.term-detail h4 { margin: 0 0 12px; font-size: 16px; color: var(--txt); }
.term-detail .te { color: var(--faint); font-family: var(--mono); font-size: 12px; font-weight: 400; }
.term-detail > div { margin: 7px 0; }

/* 句型 */
.pat-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
.pat .pt { font-size: 14px; font-weight: 700; color: var(--txt); display: flex; justify-content: space-between; gap: 8px; }
.pat .lv { font-size: 11px; color: var(--accent); font-weight: 400; }
.pat .pf { font-size: 12px; color: var(--muted); font-family: var(--mono); margin: 7px 0; }
.pat .pe { font-size: 13px; color: var(--txt); line-height: 1.6; }
.pat :deep(.pe b) { color: var(--accent-2); }

/* 测验 */
.exam-level { margin-top: 18px; }
.level-title { display: flex; align-items: center; gap: 12px; color: var(--accent); font-size: 13px; font-weight: 700; }
.level-title .bar { flex: 1; height: 1px; background: var(--line); }
.level-title .lv-score { color: var(--accent); font-family: var(--mono); font-size: 12px;
  padding: 3px 9px; border: 1px solid var(--line-strong); border-radius: 999px; background: var(--panel-2); }
.exam-q { margin-top: 10px; padding: 13px 15px; }
.exam-q .num { font-size: 11px; color: var(--faint); }
.exam-q .q { font-size: 14px; color: var(--txt); margin: 6px 0 10px; }
.exam-q .opts button { min-height: 36px; }

/* ---------- 移动端 ---------- */
@media (max-width: 760px) {
  .st-bar { display: flex; align-items: center; gap: 6px; position: sticky; top: 0; z-index: 20;
    background: var(--bg); padding: 8px 0; margin-bottom: 8px; }
  .stations { flex-wrap: nowrap; overflow-x: auto; position: static; margin: 0; padding: 4px;
    background: transparent; scrollbar-width: none; -webkit-overflow-scrolling: touch;
    flex: 1; min-width: 0; scroll-snap-type: x mandatory;
    -webkit-mask-image: linear-gradient(to right, black 0, black calc(100% - 24px), transparent 100%);
    mask-image: linear-gradient(to right, black 0, black calc(100% - 24px), transparent 100%); }
  .stations::-webkit-scrollbar { display: none; }
  .stations button { scroll-snap-align: start; min-height: 40px; padding: 9px 14px; }
  .st-count { display: inline-flex; align-items: center; gap: 2px; flex: none; min-height: 40px;
    padding: 6px 10px; border: 1px solid var(--line-strong); border-radius: 999px; cursor: pointer;
    background: var(--panel); color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
  .st-count i { font-size: 12px; }
  .st-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 0 0 12px; }
  .st-grid button { display: inline-flex; align-items: center; gap: 6px; min-height: 44px;
    padding: 10px 12px; border: 1px solid var(--line-strong); border-radius: 10px;
    background: var(--panel); color: var(--txt); font-size: 13px; cursor: pointer; }
  .st-grid button.on { background: var(--grad); color: var(--on-accent); border-color: transparent; font-weight: 700; }
  .term-layout { grid-template-columns: 1fr; }
  .term-detail { order: -1; }
  .matrix { min-width: 480px; grid-template-columns: 34px repeat(4, minmax(96px, 1fr)); }
  .matrix .cell { padding: 6px 5px; min-height: 48px; }
  .matrix .cname { font-size: 10px; }
  .matrix .cstruct { font-size: 11px; }
  .ltabs { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; scroll-snap-type: x mandatory;
    -webkit-overflow-scrolling: touch; }
  .ltabs::-webkit-scrollbar { display: none; }
  .ltabs button { flex: none; scroll-snap-align: start; min-height: 40px; padding: 8px 14px; }
  .irr-table thead { display: none; }
  .irr-table, .irr-table tbody, .irr-table tr, .irr-table td { display: block; width: 100%; }
  .irr-table tr { border: 1px solid var(--line); border-radius: var(--radius-sm); margin-bottom: 8px; padding: 6px 4px; }
  .irr-table td { border: none; padding: 3px 10px; display: flex; gap: 10px; }
  .irr-table td::before { content: attr(data-l) '：'; color: var(--muted); font-size: 11px; min-width: 68px; }
  .verbcard { grid-template-columns: repeat(2, 1fr); }
}
@media (max-width: 760px) {
  .opts button { min-height: 40px; }
}
@media (hover: none) {
  .stations button:hover, .chip:hover, .term:hover, .matrix .cell:hover { border-color: var(--line-strong); }
  .btn:hover { transform: none; }
}
</style>
