<script setup>
import { ref, computed } from 'vue'
import HelpTip from '../../components/HelpTip.vue'
import { T } from '../../lib/i18n.dev.js'
import { locale } from '../../lib/i18n.js'
import { FUNCTION_WORDS, CONTENT_WORDS, LOANS, ANCIENT_MODERN } from '../../lib/guwen-words.js'
import { HUOYONG, PATTERNS, FIXED_PATTERNS, TRANS_RULES, TRANS_EXAMPLES } from '../../lib/guwen-syntax.js'
import { SEG_RULES, SEG_QUESTIONS, QUOTES, CULTURE, GENRES, GUWEN_EXAM } from '../../lib/guwen-culture.js'
import { lookup, findQuotes } from '../../lib/guwen.js'
defineProps({ locked: { type: Boolean, default: false }, preset: { type: String, default: '' } })

const STATIONS = [
  { id: 'words', label: 'gg.st1' },
  { id: 'syntax', label: 'gg.st2' },
  { id: 'clause', label: 'gg.st3' },
  { id: 'culture', label: 'gg.st4' },
  { id: 'exam', label: 'gg.st5' },
]
const active = ref('words')
const gridOpen = ref(false)
const stationIdx = computed(() => Math.max(0, STATIONS.findIndex((s) => s.id === active.value)))
function go(id) {
  active.value = id
  gridOpen.value = false
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

/* ---------- 工位① 字词 ---------- */
const WORD_TABS = [
  { id: 'xu', label: 'gg.wTabXu' },
  { id: 'shi', label: 'gg.wTabShi' },
  { id: 'loan', label: 'gg.wTabLoan' },
  { id: 'modern', label: 'gg.wTabModern' },
]
const wordTab = ref('xu')
const xuSel = ref('之')
const xuObj = computed(() => FUNCTION_WORDS.find((x) => x.ch === xuSel.value) || FUNCTION_WORDS[0])

const lookupInput = ref('')
const lookupRes = ref(null)
const lookupDone = ref(false)
function runLookup() {
  lookupRes.value = lookup(lookupInput.value)
  lookupDone.value = true
}
function resetLookup() {
  lookupInput.value = ''
  lookupRes.value = null
  lookupDone.value = false
}

/* ---------- 工位③ 断句翻译 ---------- */
const segGroup = ref(0)
const segChunks = computed(() => [SEG_QUESTIONS.slice(0, 6), SEG_QUESTIONS.slice(6, 12)])
const segList = computed(() => segChunks.value[segGroup.value] || [])
const segAns = ref({})
function answerSeg(q, oi) {
  if (segAns.value[q.id] !== undefined) return
  segAns.value = { ...segAns.value, [q.id]: oi }
}

/* ---------- 工位④ 名句文化 ---------- */
const QUOTE_THEMES = ['修身', '治学', '家国', '山水', '情志', '哲思']
const quoteTheme = ref('__all__')
const quoteKey = ref('')
const quoteList = computed(() => findQuotes(quoteKey.value, quoteTheme.value))

const CUL_CATS = [...new Set(CULTURE.map((c) => c.cat))]
const culCat = ref('__all__')
const culList = computed(() => (culCat.value === '__all__' ? CULTURE : CULTURE.filter((c) => c.cat === culCat.value)))

/* ---------- 工位⑤ 闯关测验 ---------- */
const LEVELS = [1, 2, 3, 4]
const examLevel = ref(1)
const picks = ref({})
const examQs = computed(() => GUWEN_EXAM[examLevel.value] || [])
function answerExam(lv, qi, oi) {
  const key = lv + '-' + qi
  if (picks.value[key]) return
  const q = (GUWEN_EXAM[lv] || [])[qi]
  if (!q) return
  picks.value = { ...picks.value, [key]: { pick: oi, ok: oi === q.ans } }
}
const examGot = computed(() => Object.values(picks.value).filter((p) => p.ok).length)
const examDone = computed(() => Object.keys(picks.value).length)
function levelGot(lv) {
  return (GUWEN_EXAM[lv] || []).filter((q, i) => picks.value[lv + '-' + i]?.ok).length
}
function resetExam() {
  const next = {}
  for (const [k, v] of Object.entries(picks.value)) if (!k.startsWith(examLevel.value + '-')) next[k] = v
  picks.value = next
}
</script>

<template>
  <section class="ggw">
    <h1 v-if="!locked" class="page-title">{{ T('gg.pageTitle') }}</h1>
    <p v-if="!locked" class="page-sub">{{ T('gg.pageSub') }}</p>

    <HelpTip :title="T('gg.helpTitle')" icon="bi-brush">
      {{ T('gg.helpBody') }}
      <details class="sys-note">
        <summary>{{ T('gg.noteSummary') }}</summary>
        <ul>
          <li>{{ T('gg.note1') }}</li>
          <li>{{ T('gg.note2') }}</li>
          <li>{{ T('gg.note3') }}</li>
        </ul>
      </details>
      <p v-if="locale !== 'zh-CN'" class="content-lang">{{ T('gg.contentLang') }}</p>
    </HelpTip>

    <p class="sys-strip">
      <span><b>{{ T('gg.sysA') }}</b>{{ T('gg.sysAVal') }}</span>
      <span><b>{{ T('gg.sysB') }}</b>{{ T('gg.sysBVal') }}</span>
      <span><b>{{ T('gg.sysC') }}</b>{{ T('gg.sysCVal') }}</span>
    </p>

    <div class="st-bar">
      <nav class="stations" aria-label="工位切换">
        <button v-for="(s, i) in STATIONS" :key="s.id" type="button"
          :class="{ on: active === s.id }" @click="go(s.id)">
          <span class="sn">{{ '①②③④⑤'[i] }}</span>{{ T(s.label) }}
        </button>
      </nav>
      <button type="button" class="st-count" :aria-expanded="gridOpen" aria-label="工位导航"
        @click="gridOpen = !gridOpen">
        {{ stationIdx + 1 }}/5
        <i class="bi" :class="gridOpen ? 'bi-chevron-up' : 'bi-chevron-right'"></i>
      </button>
    </div>
    <div v-if="gridOpen" class="st-grid">
      <button v-for="(s, i) in STATIONS" :key="'g-' + s.id" type="button"
        :class="{ on: active === s.id }" @click="go(s.id)">
        <span class="sn">{{ '①②③④⑤'[i] }}</span>{{ T(s.label) }}
      </button>
    </div>

    <!-- ===== 工位① 字词 ===== -->
    <div v-show="active === 'words'" class="station">
      <div class="panel lookup">
        <div class="blk-head inline"><h2>{{ T('gg.lookupTitle') }}</h2><span class="num">{{ T('gg.lookupSub') }}</span></div>
        <div class="row">
          <input v-model="lookupInput" type="text" class="grow lk-input"
            :placeholder="T('gg.lookupPh')" @keydown.enter="runLookup" />
          <button class="btn lk-btn" type="button" @click="runLookup">{{ T('gg.lookupBtn') }}</button>
          <button v-if="lookupDone" class="btn ghost" type="button" @click="resetLookup">×</button>
        </div>
        <div v-if="lookupDone" class="lk-res">
          <template v-if="lookupRes">
            <div v-for="(h, hi) in lookupRes.hits" :key="hi" class="lk-hit">
              <div class="lk-kind">{{ h.label }}</div>
              <template v-if="h.kind === 'function'">
                <div class="lk-head"><b>{{ h.data.ch }}</b><span class="tg t-shi">{{ h.data.cls }}</span></div>
                <div v-for="(u, ui) in h.data.uses" :key="'fu' + ui" class="lk-use">
                  <div><span class="dot">·</span>{{ u.def }}</div>
                  <div class="ex">“{{ u.ex }}”<span class="src">{{ u.src }}</span></div>
                </div>
                <div class="faint">{{ T('gg.xuTip') }}：{{ h.data.tip }}</div>
              </template>
              <template v-else-if="h.kind === 'content'">
                <div class="lk-head"><b>{{ h.data.ch }}</b></div>
                <div v-for="(u, ui) in h.data.senses" :key="'cs' + ui" class="lk-use">
                  <div><span class="dot">·</span>{{ u.def }}</div>
                  <div class="ex">“{{ u.ex }}”<span class="src">{{ u.src }}</span></div>
                </div>
              </template>
              <template v-else-if="h.kind === 'loan'">
                <div class="lk-head"><b>{{ h.data.loan }}</b><span class="tg t-xu">{{ T('gg.loanDir') }}</span><b>{{ h.data.orig }}</b></div>
                <div class="ex">“{{ h.data.ex }}”<span class="src">{{ h.data.src }}</span></div>
                <div class="faint">{{ h.data.note }}</div>
              </template>
              <template v-else>
                <div class="lk-head"><b>{{ h.data.word }}</b></div>
                <div class="cs"><b>{{ T('gg.modernAnc') }}：</b>{{ h.data.ancient }}</div>
                <div class="cs"><b>{{ T('gg.modernNow') }}：</b>{{ h.data.modern }}</div>
                <div class="ex">“{{ h.data.ex }}”<span class="src">{{ h.data.src }}</span></div>
              </template>
            </div>
          </template>
          <div v-else class="empty lk-unknown">{{ T('gg.lookupUnknown') }}</div>
        </div>
        <div class="faint lk-hint">{{ T('gg.lookupHint') }}</div>
      </div>

      <div class="row wtabs">
        <button v-for="t in WORD_TABS" :key="t.id" type="button" class="chip"
          :class="{ on: wordTab === t.id }" @click="wordTab = t.id">
          {{ T(t.label) }}
        </button>
      </div>

      <!-- 虚词 -->
      <template v-if="wordTab === 'xu'">
        <div class="blk-head"><h2>{{ T('gg.xuTitle') }}</h2><span class="num">{{ T('gg.xuSub') }}</span></div>
        <div class="grid-4 xu-grid">
          <button v-for="f in FUNCTION_WORDS" :key="f.ch" type="button" class="card wcard"
            :class="{ on: xuSel === f.ch }" @click="xuSel = f.ch">
            <span class="wch">{{ f.ch }}</span>
            <span class="wcls">{{ f.cls }}</span>
          </button>
        </div>
        <div class="panel wdetail">
          <h3>{{ xuObj.ch }} <span class="tg t-shi">{{ xuObj.cls }}</span></h3>
          <div v-for="(u, i) in xuObj.uses" :key="i" class="wuse">
            <div class="udef">{{ u.def }}</div>
            <div class="uex">“{{ u.ex }}”<span class="src">{{ u.src }}</span></div>
          </div>
          <div class="note-box">{{ T('gg.xuTip') }}：{{ xuObj.tip }}</div>
        </div>
      </template>

      <!-- 实词 -->
      <template v-else-if="wordTab === 'shi'">
        <div class="blk-head"><h2>{{ T('gg.shiTitle') }}</h2><span class="num">{{ T('gg.shiSub') }}</span></div>
        <div class="grid-2">
          <div v-for="c in CONTENT_WORDS" :key="c.ch" class="panel shi-card">
            <div class="ct"><span class="wch sm">{{ c.ch }}</span></div>
            <div v-for="(u, i) in c.senses" :key="i" class="sense">
              <b>{{ u.def }}</b>
              <div class="faint">“{{ u.ex }}”{{ u.src }}</div>
            </div>
          </div>
        </div>
      </template>

      <!-- 通假 -->
      <template v-else-if="wordTab === 'loan'">
        <div class="blk-head"><h2>{{ T('gg.loanTitle') }}</h2><span class="num">{{ T('gg.loanSub') }}</span></div>
        <div class="grid-2">
          <div v-for="l in LOANS" :key="l.loan + l.orig" class="panel loan-card">
            <div class="ct"><span class="wch sm">{{ l.loan }}</span><span class="tg t-xu">{{ T('gg.loanDir') }}</span><span class="wch sm">{{ l.orig }}</span></div>
            <div class="cs ex">“{{ l.ex }}”<span class="faint">　{{ l.src }}</span></div>
            <div class="faint">{{ l.note }}</div>
          </div>
        </div>
      </template>

      <!-- 古今异义 -->
      <template v-else>
        <div class="blk-head"><h2>{{ T('gg.modernTitle') }}</h2><span class="num">{{ T('gg.modernSub') }}</span></div>
        <div class="grid-2">
          <div v-for="a in ANCIENT_MODERN" :key="a.word" class="panel am-card">
            <div class="ct">{{ a.word }}</div>
            <div class="cs"><b>{{ T('gg.modernAnc') }}：</b>{{ a.ancient }}</div>
            <div class="cs"><b>{{ T('gg.modernNow') }}：</b>{{ a.modern }}</div>
            <div class="faint">“{{ a.ex }}”　{{ a.src }}</div>
          </div>
        </div>
      </template>
    </div>

    <!-- ===== 工位② 活用句式 ===== -->
    <div v-show="active === 'syntax'" class="station">
      <div class="blk-head"><h2>{{ T('gg.hyTitle') }}</h2><span class="num">{{ T('gg.hySub') }}</span></div>
      <div class="grid-2">
        <div v-for="h in HUOYONG" :key="h.id" class="panel hy-card">
          <div class="ct">{{ h.name }}</div>
          <div class="cs"><b>{{ T('gg.hySign') }}：</b>{{ h.sign }}</div>
          <div v-for="(e, i) in h.examples" :key="i" class="eg">
            <div class="eg-s">“{{ e.s }}”<span class="src">{{ e.src }}</span></div>
            <div class="faint">{{ e.trans }}</div>
          </div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('gg.patTitle') }}</h2><span class="num">{{ T('gg.patSub') }}</span></div>
      <div class="grid-2">
        <div v-for="p in PATTERNS" :key="p.id" class="panel pat-card">
          <div class="ct">{{ p.name }}</div>
          <div class="formula"><b>{{ T('gg.patFormula') }}：</b>{{ p.formula }}</div>
          <div class="markers">
            <span v-for="(m, i) in p.markers" :key="i" class="tg">{{ m }}</span>
          </div>
          <div v-for="(e, i) in p.examples" :key="i" class="eg">
            <div class="eg-s">“{{ e.s }}”<span class="src">{{ e.src }}</span></div>
            <div class="faint">{{ e.trans }}</div>
          </div>
          <div class="note-box">{{ T('gg.patTip') }}：{{ p.tip }}</div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('gg.fixedTitle') }}</h2><span class="num">{{ T('gg.fixedSub') }}</span></div>
      <div class="grid-4">
        <div v-for="f in FIXED_PATTERNS" :key="f.pattern" class="panel fix-card">
          <div class="ct">{{ f.pattern }}</div>
          <div class="cs">{{ f.meaning }}</div>
          <div class="cs ex">“{{ f.ex }}”<span class="faint">　{{ f.src }}</span></div>
        </div>
      </div>
    </div>

    <!-- ===== 工位③ 断句翻译 ===== -->
    <div v-show="active === 'clause'" class="station">
      <div class="blk-head"><h2>{{ T('gg.segRuleTitle') }}</h2><span class="num">{{ T('gg.segRuleSub') }}</span></div>
      <div class="grid-4">
        <div v-for="(r, i) in SEG_RULES" :key="i" class="panel seg-rule">
          <div class="ct">{{ r.title }}</div>
          <div class="cs">{{ r.desc }}</div>
          <div class="faint">{{ r.tip }}</div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('gg.segTitle') }}</h2><span class="num">{{ T('gg.segSub') }}</span></div>
      <div class="panel">
        <div class="row">
          <button v-for="(ch, gi) in segChunks" :key="'sg' + gi" type="button" class="chip"
            :class="{ on: segGroup === gi }" @click="segGroup = gi">
            {{ T('gg.segGroup', { a: gi * 6 + 1, b: Math.min(gi * 6 + 6, SEG_QUESTIONS.length) }) }}
          </button>
        </div>
        <div v-for="q in segList" :key="q.id" class="quiz-q seg-q">
          <div class="q">{{ q.s }}<span class="faint">　{{ q.src }}</span></div>
          <div class="opts">
            <button v-for="(o, oi) in q.opts" :key="oi" type="button"
              :class="{ ok: segAns[q.id] !== undefined && oi === q.ans, no: segAns[q.id] !== undefined && segAns[q.id] === oi && oi !== q.ans }"
              :disabled="segAns[q.id] !== undefined" @click="answerSeg(q, oi)">{{ o }}</button>
          </div>
          <div class="exp" :class="{ show: segAns[q.id] !== undefined }">
            {{ T('gg.segAns') }}：<b>{{ q.opts[q.ans] }}</b>　{{ T('gg.segExp') }}：{{ q.exp }}
          </div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('gg.transRuleTitle') }}</h2><span class="num">{{ T('gg.transRuleSub') }}</span></div>
      <div class="grid-3">
        <div v-for="r in TRANS_RULES" :key="r.key" class="panel trans-rule">
          <div class="ct"><span class="wch sm">{{ r.key }}</span>{{ r.title }}</div>
          <div class="cs">{{ r.desc }}</div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('gg.transTitle') }}</h2><span class="num">{{ T('gg.transSub') }}</span></div>
      <div class="grid-2">
        <div v-for="e in TRANS_EXAMPLES" :key="e.id" class="panel trans-card">
          <div class="eg-s">“{{ e.s }}”<span class="src">{{ e.src }}</span></div>
          <div class="points"><b>{{ T('gg.transPoints') }}：</b><span v-for="(p, i) in e.points" :key="i" class="tg">{{ p }}</span></div>
          <div class="ans"><b>{{ T('gg.transTrans') }}：</b>{{ e.trans }}</div>
        </div>
      </div>
    </div>

    <!-- ===== 工位④ 名句文化 ===== -->
    <div v-show="active === 'culture'" class="station">
      <div class="blk-head"><h2>{{ T('gg.quoteTitle') }}</h2><span class="num">{{ T('gg.quoteSub') }}</span></div>
      <div class="panel filter-panel">
        <div class="row">
          <input v-model="quoteKey" type="text" class="grow" :placeholder="T('gg.quotePh')" />
          <button type="button" class="chip" :class="{ on: quoteTheme === '__all__' }" @click="quoteTheme = '__all__'">{{ T('gg.quoteAll') }}</button>
          <button v-for="th in QUOTE_THEMES" :key="th" type="button" class="chip"
            :class="{ on: quoteTheme === th }" @click="quoteTheme = th">{{ th }}</button>
        </div>
      </div>
      <div v-if="quoteList.length" class="grid-2">
        <div v-for="q in quoteList" :key="q.text" class="panel quote-card">
          <div class="quote-text">{{ q.text }}</div>
          <div class="quote-meta"><span class="tg t-shi">{{ q.theme }}</span>{{ q.src }}</div>
          <div class="faint">{{ q.note }}</div>
        </div>
      </div>
      <div v-else class="panel empty">{{ T('gg.lookupUnknown') }}</div>

      <div class="blk-head"><h2>{{ T('gg.culTitle') }}</h2><span class="num">{{ T('gg.culSub') }}</span></div>
      <div class="row cul-tabs">
        <button type="button" class="chip" :class="{ on: culCat === '__all__' }" @click="culCat = '__all__'">{{ T('gg.culAll') }}</button>
        <button v-for="c in CUL_CATS" :key="c" type="button" class="chip"
          :class="{ on: culCat === c }" @click="culCat = c">{{ c }}</button>
      </div>
      <div class="grid-3">
        <div v-for="c in culList" :key="c.term" class="panel cul-card">
          <div class="ct">{{ c.term }} <span class="tg t-xu">{{ c.cat }}</span></div>
          <div class="cs">{{ c.note }}</div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('gg.genreTitle') }}</h2><span class="num">{{ T('gg.genreSub') }}</span></div>
      <div class="grid-2">
        <div v-for="g in GENRES" :key="g.name" class="panel genre-card">
          <div class="ct">{{ g.name }}</div>
          <div class="cs"><b>{{ T('gg.genreFeature') }}：</b>{{ g.feature }}</div>
          <div class="faint"><b>{{ T('gg.genreExample') }}：</b>{{ g.example }}</div>
        </div>
      </div>
    </div>

    <!-- ===== 工位⑤ 闯关测验 ===== -->
    <div v-show="active === 'exam'" class="station">
      <div class="blk-head"><h2>{{ T('gg.exTitle') }}</h2><span class="num">{{ T('gg.exSub') }}</span></div>
      <div class="panel">
        <div class="exam-top">
          <div class="row" style="flex:1">
            <button v-for="lv in LEVELS" :key="lv" type="button" class="chip"
              :class="{ on: examLevel === lv }" @click="examLevel = lv">
              <b>{{ T('gg.lv' + lv) }}</b> {{ T('gg.exLevel', { lv, a: levelGot(lv), b: examQs.length }) }}
            </button>
          </div>
          <span class="lv-score">{{ T('gg.exScore', { a: examGot, b: examDone }) }}</span>
          <button type="button" class="chip" @click="resetExam">{{ T('gg.exReset') }}</button>
        </div>
        <div v-for="(q, qi) in examQs" :key="q.id" class="exam-q">
          <div class="q">{{ qi + 1 }}. {{ q.q }}</div>
          <div class="opts">
            <button v-for="(o, oi) in q.opts" :key="oi" type="button"
              :class="{ ok: picks[examLevel + '-' + qi] && oi === q.ans, no: picks[examLevel + '-' + qi] && picks[examLevel + '-' + qi].pick === oi && oi !== q.ans }"
              :disabled="!!picks[examLevel + '-' + qi]" @click="answerExam(examLevel, qi, oi)">{{ o }}</button>
          </div>
          <div class="exp" :class="{ show: !!picks[examLevel + '-' + qi] }">
            {{ T('gg.exAns') }}：<b>{{ q.opts[q.ans] }}</b>　{{ T('gg.exExp') }}：{{ q.exp }}
          </div>
        </div>
        <div class="note-box">{{ T('gg.exNote') }}</div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.ggw { max-width: 1120px; margin: 0 auto; padding: 4px 0 40px; }
.sys-note { margin-top: 8px; font-size: 13px; }
.sys-note summary { cursor: pointer; color: var(--accent-ink); }
.sys-note ul { margin: 6px 0 0; padding-left: 18px; }
.content-lang { margin: 6px 0 0; font-size: 12px; color: var(--faint); }
.sys-strip { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 0 0 10px; font-size: 12px; color: var(--faint); }
.sys-strip b { color: var(--muted); margin-right: 6px; font-weight: 600; }
.st-bar { display: flex; align-items: center; gap: 8px; position: sticky; top: 0; z-index: 20; padding: 6px 0; margin-bottom: 12px; }
.stations { display: flex; gap: 8px; flex: 1; min-width: 0; }
.stations button, .st-grid button {
  display: inline-flex; align-items: center; gap: 6px; cursor: pointer; white-space: nowrap;
  background: var(--panel); border: 1px solid var(--line); border-radius: 999px;
  color: var(--muted); padding: 8px 14px; font-size: 14px; min-height: 38px;
}
.stations button:hover { border-color: var(--accent); color: var(--txt); }
.stations button.on, .st-grid button.on { background: var(--grad); color: var(--on-accent); border-color: transparent; font-weight: 700; }
.sn { opacity: .8; font-size: 12px; }
.st-count { display: none; align-items: center; gap: 6px; background: var(--panel); border: 1px solid var(--line); color: var(--txt); border-radius: 999px; padding: 8px 12px; min-height: 38px; cursor: pointer; font-size: 13px; }
.st-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px; }
.blk-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; margin: 22px 0 10px; }
.blk-head.inline { margin: 0 0 10px; }
.blk-head h2 { font-size: 18px; margin: 0; }
.blk-head .num { font-size: 12px; color: var(--faint); }
.panel { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 16px; box-shadow: var(--shadow); }
.grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
.grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
.grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
.row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.grow { flex: 1; min-width: 0; }
.ct { font-weight: 700; font-size: 14px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.cs { font-size: 12.5px; color: var(--muted); margin-top: 4px; }
.cs b { color: var(--faint); font-weight: 600; margin-right: 4px; }
.cs.ex { color: var(--txt); }
.tg { display: inline-block; font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--line-strong); color: var(--muted); }
.t-shi { color: var(--accent-ink); }
.t-xu { color: var(--accent-2); }
.faint { font-size: 12px; color: var(--faint); margin-top: 4px; }
.src { font-size: 11px; color: var(--faint); margin-left: 6px; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.note-box { margin-top: 10px; padding: 9px 11px; border-radius: var(--radius-sm); background: var(--panel-2); border: 1px solid var(--line); font-size: 12.5px; color: var(--muted); }
.empty { padding: 14px; color: var(--muted); font-size: 13px; }
.chip { cursor: pointer; background: var(--panel); border: 1px solid var(--line); border-radius: 999px; color: var(--muted); padding: 6px 12px; font-size: 13px; min-height: 34px; }
.chip:hover { border-color: var(--accent); color: var(--txt); }
.chip.on { background: var(--grad); color: var(--on-accent); border-color: transparent; font-weight: 700; }
.btn { cursor: pointer; border-radius: 999px; border: 1px solid transparent; background: var(--grad); color: var(--on-accent); padding: 8px 16px; font-size: 13px; font-weight: 700; min-height: 38px; }
.btn.ghost { background: var(--panel); color: var(--muted); border-color: var(--line); }
.lookup { margin-bottom: 4px; }
input[type="text"] { background: var(--panel-solid); color: var(--txt); border: 1px solid var(--line-strong); border-radius: var(--radius-sm); padding: 9px 12px; font-size: 16px; font-family: inherit; }
.lk-input { min-height: 38px; }
.lk-res { margin-top: 10px; display: flex; flex-direction: column; gap: 10px; }
.lk-hit { border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 10px 12px; background: var(--panel-2); }
.lk-kind { font-size: 11px; color: var(--accent-ink); margin-bottom: 4px; }
.lk-head { display: flex; align-items: center; gap: 8px; font-size: 15px; }
.lk-use { margin-top: 6px; font-size: 13px; color: var(--txt); }
.lk-use .ex, .lk-hit .ex { font-size: 12px; color: var(--muted); margin-top: 2px; }
.dot { color: var(--accent); margin-right: 4px; }
.lk-hint { margin-top: 8px; }
.wtabs { margin: 16px 0 4px; }
.wcard { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; cursor: pointer; text-align: left; background: var(--panel-2); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 12px 13px; color: var(--txt); min-height: 40px; }
.wcard:hover { border-color: var(--line-strong); }
.wcard.on { border-color: var(--accent); box-shadow: var(--glow); }
.wch { font-size: 20px; font-weight: 700; line-height: 1.2; }
.wch.sm { font-size: 16px; }
.wcls { font-size: 11px; color: var(--muted); }
.wdetail h3 { margin: 0 0 10px; font-size: 18px; display: flex; align-items: center; gap: 8px; }
.wuse { border-top: 1px dashed var(--line); padding: 9px 0 2px; }
.wuse:first-of-type { border-top: 0; padding-top: 0; }
.udef { font-size: 13.5px; color: var(--txt); }
.uex { font-size: 12.5px; color: var(--muted); margin-top: 3px; }
.sense { margin-top: 8px; padding-top: 6px; border-top: 1px dashed var(--line); font-size: 12.5px; }
.sense:first-of-type { border-top: 0; }
.sense b { color: var(--accent-ink); }
.eg { margin-top: 8px; padding-top: 6px; border-top: 1px dashed var(--line); }
.eg-s { font-size: 13px; color: var(--txt); }
.formula { margin-top: 6px; font-size: 12.5px; color: var(--txt); background: var(--panel-2); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 6px 9px; }
.formula b, .points b, .ans b { color: var(--faint); font-weight: 600; }
.markers { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 7px; }
.fix-card .ct { font-size: 15px; }
.seg-rule .ct { font-size: 14px; }
.quiz-q { border-top: 1px solid var(--line); padding: 12px 0 4px; }
.quiz-q:first-of-type { border-top: 0; }
.quiz-q .q { font-size: 14px; margin-bottom: 8px; line-height: 1.7; }
.opts { display: flex; flex-direction: column; gap: 6px; }
.opts button { text-align: left; cursor: pointer; background: var(--panel-2); border: 1px solid var(--line); border-radius: var(--radius-sm); color: var(--txt); padding: 8px 11px; font-size: 13px; line-height: 1.6; }
.opts button:hover:not(:disabled) { border-color: var(--accent); }
.opts button.ok { border-color: var(--accent-2); color: var(--accent-2); font-weight: 700; }
.opts button.no { border-color: var(--danger); color: var(--danger); }
.opts button:disabled { cursor: default; opacity: .9; }
.exp { display: none; margin-top: 8px; font-size: 12.5px; color: var(--muted); background: var(--panel-2); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 8px 11px; }
.exp.show { display: block; }
.points { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 8px; font-size: 12px; color: var(--muted); }
.ans { margin-top: 8px; font-size: 13px; color: var(--txt); background: var(--panel-2); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 7px 10px; }
.filter-panel { margin-bottom: 10px; }
.quote-card .quote-text { font-size: 15px; line-height: 1.7; color: var(--txt); font-weight: 600; }
.quote-meta { display: flex; align-items: center; gap: 8px; margin-top: 8px; font-size: 12px; color: var(--muted); }
.cul-tabs { margin-bottom: 10px; }
.trans-card .eg-s { font-size: 14px; }
.exam-top { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.lv-score { font-size: 12px; color: var(--accent-ink); border: 1px solid var(--line-strong); border-radius: 999px; padding: 2px 10px; background: var(--panel-2); }
.exam-q { border-top: 1px solid var(--line); padding: 12px 0 4px; }
.exam-q:first-of-type { border-top: 0; padding-top: 2px; }
.exam-q .q { font-size: 14.5px; margin-bottom: 8px; }
.station { display: block; }
@media (max-width: 760px) {
  .stations { flex-wrap: nowrap; overflow-x: auto; scroll-snap-type: x mandatory; position: static;
    margin: 0 -12px; padding: 4px 12px; scrollbar-width: none; -webkit-overflow-scrolling: touch;
    mask-image: linear-gradient(90deg, black 0, black 88%, transparent 100%); }
  .stations::-webkit-scrollbar { display: none; }
  .stations button { flex: 0 0 auto; scroll-snap-align: start; min-height: 40px; padding: 8px 13px; font-size: 13px; }
  .st-bar { position: static; margin: 0 0 6px; padding: 0; }
  .st-count { display: inline-flex; flex: none; }
  .grid-2, .grid-3, .grid-4 { grid-template-columns: 1fr 1fr; }
  .grid-2 { grid-template-columns: 1fr; }
  .opts button { min-height: 40px; }
}
@media (max-width: 340px) {
  .grid-4, .grid-3 { grid-template-columns: 1fr; }
}
@media (hover: none) {
  .stations button:hover, .chip:hover, .wcard:hover { border-color: var(--line); }
}
@media (prefers-reduced-motion: reduce) {
  * { scroll-behavior: auto !important; }
}
</style>
