<script setup>
import { ref, computed, shallowRef, onMounted } from 'vue'
import HelpTip from '../../components/HelpTip.vue'
import { T } from '../../lib/i18n.dev.js'
import { locale } from '../../lib/i18n.js'
import { WORD_CLASSES, PHRASES } from '../../lib/zh-grammar-words.js'
import { ELEMENTS, INDEP, PATTERNS, ANNOTATED, CORES } from '../../lib/zh-grammar-syntax.js'
import { COMPLEX, CONJ, CONJ_TRAPS, CONJ_FILL, BOJU, BOJU_TYPES, PUNCT, PUNCT_TRAPS, PUNCT_FIX, NUM_RULES } from '../../lib/zh-grammar-sentences.js'
import { classify, measureFor, checkConj, scanFlags, scanPunct } from '../../lib/zh-grammar.js'
defineProps({ locked: { type: Boolean, default: false }, preset: { type: String, default: '' } })

/* ---------- 五工位 ---------- */
const STATIONS = [
  { id: 'words', label: 'zg.st1' },
  { id: 'syntax', label: 'zg.st2' },
  { id: 'complex', label: 'zg.st3' },
  { id: 'norm', label: 'zg.st4' },
  { id: 'exam', label: 'zg.st5' },
]
const active = ref('words')
const gridOpen = ref(false)
const stationIdx = computed(() => Math.max(0, STATIONS.findIndex((s) => s.id === active.value)))
function go(id) {
  active.value = id
  gridOpen.value = false
  if (id === 'exam') ensureExam()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

/* ---------- 工位① 词类短语 ---------- */
const classSel = ref('noun')
const classDetail = computed(() => WORD_CLASSES.find((c) => c.id === classSel.value) || WORD_CLASSES[0])

const wordInput = ref('')
const wordRes = ref(null)
const wordErr = ref('')
function runWord() {
  const w = wordInput.value.trim()
  if (!w) { wordRes.value = null; wordErr.value = '请输入一个词语。'; return }
  const r = classify(w)
  wordRes.value = r
  wordErr.value = r ? '' : 'zg.unknownWord'
}
const mwInput = ref('')
const mwRes = ref(null)
const mwErr = ref('')
function runMw() {
  const w = mwInput.value.trim()
  if (!w) { mwRes.value = null; mwErr.value = '请输入一个名词。'; return }
  const r = measureFor(w)
  mwRes.value = r
  mwErr.value = r ? '' : 'zg.unknownMw'
}

/* ---------- 工位② 成分句型 ---------- */
const sentSel = ref('a1')
const tokSel = ref(-1)
const coreOnly = ref(false)
const sentObj = computed(() => ANNOTATED.find((s) => s.id === sentSel.value) || ANNOTATED[0])
const coreSet = computed(() => {
  const s = sentObj.value
  const target = s.core
  const idx = []
  function dfs(start, pos) {
    if (pos === target.length) return true
    for (let i = start; i < s.parts.length; i++) {
      const t = s.parts[i].t
      if (target.startsWith(t, pos)) {
        idx.push(i)
        if (dfs(i + 1, pos + t.length)) return true
        idx.pop()
      }
    }
    return false
  }
  dfs(0, 0)
  return new Set(idx)
})
const sentKeptNeg = computed(() => /[不没别无]/.test(sentObj.value.core))
const sentKeptModal = computed(() => /[能会应可愿该敢]/.test(sentObj.value.core))
const tokDetail = computed(() => {
  const s = sentObj.value
  if (tokSel.value < 0 || !s.parts[tokSel.value]) return null
  return s.parts[tokSel.value]
})
function pickSent(id) { sentSel.value = id; tokSel.value = -1; coreOnly.value = false }
function pickTok(i) { tokSel.value = i }

/* ---------- 工位③ 复句关联 ---------- */
const conjPre = ref('')
const conjPost = ref('')
const conjOut = ref(null)
const pres = [...new Set([...CONJ.map((c) => c.pre), ...CONJ_TRAPS.map((t) => t.pre)])]
const posts = [...new Set([...CONJ.map((c) => c.post), ...CONJ_TRAPS.map((t) => t.post)])]
function runConj() {
  if (!conjPre.value || !conjPost.value) { conjOut.value = { empty: true }; return }
  conjOut.value = checkConj(conjPre.value, conjPost.value)
}
function conjDemo() { conjPre.value = '虽然'; conjPost.value = '所以'; runConj() }

const fillGroup = ref(0)
const fillAns = ref({})
const fillChunks = computed(() => {
  const out = []
  for (let i = 0; i < CONJ_FILL.length; i += 10) out.push(CONJ_FILL.slice(i, i + 10).map((q, j) => ({ ...q, gi: i + j })))
  return out
})
const fillList = computed(() => fillChunks.value[fillGroup.value] || [])
function answerFill(gi, oi) {
  if (fillAns.value[gi]) return
  fillAns.value = { ...fillAns.value, [gi]: oi }
}

/* ---------- 工位④ 病句标点 ---------- */
const bojuType = ref('__all__')
const bojuOpen = ref({})
const bojuList = computed(() => bojuType.value === '__all__' ? BOJU : BOJU.filter((b) => b.type === bojuType.value))
function toggleBoju(id) { bojuOpen.value = { ...bojuOpen.value, [id]: !bojuOpen.value[id] } }

const scanText = ref('通过这次活动，使我明白了：他的成绩之所以进步，是因为他平时努力的原因。这次参加的人数大约有五十人左右，学校反复强调防止类似事故不再发生。')
const scanDone = ref(false)
const scanResult = ref({ flags: [], punct: [] })
function doScan() { scanResult.value = { flags: scanFlags(scanText.value), punct: scanPunct(scanText.value) }; scanDone.value = true }
function scanClean() {
  scanText.value = '这次活动让我明白了合作的重要性，大家约定今后要互相帮助。'
  doScan()
}

const pfixGroup = ref(0)
const pfixAns = ref({})
const pfixChunks = computed(() => {
  const out = []
  for (let i = 0; i < PUNCT_FIX.length; i += 5) out.push(PUNCT_FIX.slice(i, i + 5).map((q, j) => ({ ...q, gi: i + j })))
  return out
})
const pfixList = computed(() => pfixChunks.value[pfixGroup.value] || [])
function answerPfix(gi, oi) {
  if (pfixAns.value[gi]) return
  pfixAns.value = { ...pfixAns.value, [gi]: oi }
}

/* ---------- 工位⑤ 闯关测验（按需加载题库） ---------- */
const examData = shallowRef(null)
const examLoading = ref(false)
const examLevel = ref('')
const picks = ref({})
async function ensureExam() {
  if (examData.value || examLoading.value) return
  examLoading.value = true
  try {
    const m = await import('../../lib/zh-grammar-exam.js')
    examData.value = { levels: m.EXAM_LEVELS, ...m.EXAM }
    examLevel.value = m.EXAM_LEVELS[0]
  } finally {
    examLoading.value = false
  }
}
const examQs = computed(() => (examData.value ? (examData.value[examLevel.value] || []) : []))
function levelGot(lv) {
  if (!examData.value) return 0
  const qs = examData.value[lv] || []
  return qs.filter((_, i) => picks.value[lv + '-' + i] && picks.value[lv + '-' + i].ok).length
}
function answerExam(lv, qi, oi) {
  const key = lv + '-' + qi
  if (picks.value[key]) return
  const q = (examData.value[lv] || [])[qi]
  if (!q) return
  picks.value = { ...picks.value, [key]: { pick: oi, ok: oi === q.ans } }
}
const examGot = computed(() => Object.values(picks.value).filter((p) => p.ok).length)
const examDone = computed(() => Object.keys(picks.value).length)
function resetExam() { picks.value = {} }

onMounted(() => { if (active.value === 'exam') ensureExam() })
</script>

<template>
  <section class="zgw">
    <h1 v-if="!locked" class="page-title">{{ T('zg.pageTitle') }}</h1>
    <p v-if="!locked" class="page-sub">{{ T('zg.pageSub') }}</p>

    <HelpTip :title="T('zg.helpTitle')" icon="bi-journal-check">
      {{ T('zg.helpBody') }}
      <details class="sys-note">
        <summary>{{ T('zg.noteSummary') }}</summary>
        <ul>
          <li>{{ T('zg.note1') }}</li>
          <li>{{ T('zg.note2') }}</li>
          <li>{{ T('zg.note3') }}</li>
        </ul>
      </details>
      <p v-if="locale !== 'zh-CN'" class="content-lang">{{ T('zg.contentLang') }}</p>
    </HelpTip>

    <p class="sys-strip">
      <span><b>{{ T('zg.sysA') }}</b>{{ T('zg.sysAVal') }}</span>
      <span><b>{{ T('zg.sysB') }}</b>{{ T('zg.sysBVal') }}</span>
      <span><b>{{ T('zg.sysC') }}</b>{{ T('zg.sysCVal') }}</span>
    </p>

    <!-- 工位切换 -->
    <div class="st-bar">
      <nav class="stations" aria-label="工位切换">
        <button v-for="(s, i) in STATIONS" :key="s.id" type="button"
          :class="{ on: active === s.id }" @click="go(s.id)">
          <span class="sn">{{ '①②③④⑤'[i] }}</span>{{ T(s.label) }}
        </button>
      </nav>
      <button type="button" class="st-count" :aria-expanded="gridOpen" aria-label="工位导航"
        @click="gridOpen = !gridOpen">
        {{ stationIdx + 1 }}/{{ STATIONS.length }}
        <i class="bi" :class="gridOpen ? 'bi-chevron-up' : 'bi-chevron-right'"></i>
      </button>
    </div>
    <div v-if="gridOpen" class="st-grid">
      <button v-for="(s, i) in STATIONS" :key="'g-' + s.id" type="button" :class="{ on: active === s.id }" @click="go(s.id)">
        <span class="sn">{{ '①②③④⑤'[i] }}</span>{{ T(s.label) }}
      </button>
    </div>

    <!-- ===== 工位① 词类短语 ===== -->
    <div v-show="active === 'words'" class="station">
      <div class="blk-head"><h2>{{ T('zg.cTitle') }}</h2><span class="num">{{ T('zg.cSub') }}</span></div>
      <div class="grid-4">
        <button v-for="c in WORD_CLASSES" :key="c.id" type="button" class="c sel-card"
          :class="{ on: classSel === c.id }" @click="classSel = c.id">
          <div class="ct">{{ c.name }} <span class="tg" :class="c.group === '实词' ? 't-shi' : 't-xu'">{{ c.group }}</span></div>
          <div class="cs">{{ c.def }}</div>
        </button>
      </div>
      <div class="panel detail">
        <h3>{{ classDetail.name }} <span class="tg" :class="classDetail.group === '实词' ? 't-shi' : 't-xu'">{{ classDetail.group }}</span></h3>
        <div class="kv"><b>{{ T('zg.cDef') }}</b>{{ classDetail.def }}</div>
        <div class="kv"><b>{{ T('zg.cFeatures') }}</b></div>
        <ul class="ul"><li v-for="(f, i) in classDetail.features" :key="i">{{ f }}</li></ul>
        <div class="kv"><b>{{ T('zg.cExamples') }}</b><span class="mono">{{ classDetail.examples.join(' · ') }}</span></div>
        <div class="kv"><b>{{ T('zg.cConfuse') }}</b></div>
        <div v-for="(x, i) in classDetail.confusions" :key="'cf' + i" class="note-box">
          <b>{{ x.a }}</b> vs <b>{{ x.b }}</b>：{{ x.tip }}
        </div>
        <div class="kv" style="margin-top:10px"><b>{{ T('zg.cErrors') }}</b></div>
        <template v-if="classDetail.errors && classDetail.errors.length">
          <div v-for="(x, i) in classDetail.errors" :key="'er' + i" class="err-item">
            <div class="bad">✕ {{ x.bad }}</div>
            <div class="good">✓ {{ x.good }}</div>
            <div class="faint">{{ x.why }}</div>
          </div>
        </template>
        <div v-else class="faint">{{ T('zg.cNoErr') }}</div>
      </div>

      <div class="blk-head"><h2>{{ T('zg.pTitle') }}</h2><span class="num">{{ T('zg.pSub') }}</span></div>
      <div class="grid-2">
        <div v-for="p in PHRASES" :key="p.id" class="panel pcard">
          <div class="ct">{{ p.name }}</div>
          <div class="formula">{{ p.formula }}</div>
          <div class="cs">{{ T('zg.pCheck') }}：{{ p.check }}</div>
          <div class="cs ex">{{ p.examples.join(' / ') }}</div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('zg.lkTitle') }}</h2><span class="num">{{ T('zg.lkSub') }}</span></div>
      <div class="grid-2">
        <div class="panel">
          <div class="row">
            <input v-model="wordInput" type="text" :placeholder="T('zg.wordPh')" class="grow" @keydown.enter="runWord" />
            <button class="btn" type="button" @click="runWord">{{ T('zg.wordBtn') }}</button>
          </div>
          <div v-if="wordErr" class="empty">{{ wordErr.startsWith('zg.') ? T(wordErr) : wordErr }}</div>
          <div v-else-if="wordRes" class="lk-res">
            <div class="kv">
              <b>{{ wordRes.word }}</b>
              <span v-for="(c, i) in wordRes.classes" :key="i" class="tg t-shi" style="margin-left:6px">{{ c.cls }}</span>
              <span v-if="wordRes.mixed" class="tg t-adv" style="margin-left:6px">{{ T('zg.mixedTag') }}</span>
            </div>
            <div v-for="(c, i) in wordRes.classes" :key="'n' + i" class="note-box">
              <b>{{ c.cls }}</b>：{{ c.note }}<div v-if="c.ex" class="faint">{{ c.ex }}</div>
            </div>
          </div>
        </div>
        <div class="panel">
          <div class="row">
            <input v-model="mwInput" type="text" :placeholder="T('zg.mwPh')" class="grow" @keydown.enter="runMw" />
            <button class="btn" type="button" @click="runMw">{{ T('zg.mwBtn') }}</button>
          </div>
          <div v-if="mwErr" class="empty">{{ mwErr.startsWith('zg.') ? T(mwErr) : mwErr }}</div>
          <div v-else-if="mwRes" class="lk-res">
            <div v-for="(m, i) in mwRes" :key="i" class="note-box">
              <b class="mw-sym">{{ m.mw }}</b>　{{ m.ex }}
              <div v-if="m.note" class="faint">{{ m.note }}</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ===== 工位② 成分句型 ===== -->
    <div v-show="active === 'syntax'" class="station">
      <div class="blk-head"><h2>{{ T('zg.elTitle') }}</h2><span class="num">{{ T('zg.elSub') }}</span></div>
      <div class="grid-3">
        <div v-for="e in ELEMENTS" :key="e.id" class="panel ecard">
          <div class="ct"><span class="sym">{{ e.symbol }}</span>{{ e.name }}</div>
          <div class="cs"><b>{{ T('zg.elQ') }}</b>{{ e.question }}</div>
          <div class="cs"><b>{{ T('zg.elPos') }}</b>{{ e.position }}</div>
          <div class="cs ex">{{ e.examples.join(' / ') }}</div>
          <div class="cs warn">{{ T('zg.elPitfall') }}：{{ e.pitfall }}</div>
        </div>
      </div>
      <div class="panel indep">
        <div class="ct">{{ T('zg.indepTitle') }}</div>
        <div class="grid-4" style="margin-top:8px">
          <div v-for="x in INDEP" :key="x.id" class="indep-item">
            <b>{{ x.name }}</b><div class="faint">{{ x.note }}</div><div class="cs ex">{{ x.ex }}</div>
          </div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('zg.anTitle') }}</h2><span class="num">{{ T('zg.anSub') }}</span></div>
      <div class="panel">
        <div class="row">
          <button v-for="(s, i) in ANNOTATED" :key="s.id" type="button" class="chip"
            :class="{ on: sentSel === s.id }" @click="pickSent(s.id)">{{ i + 1 }}</button>
        </div>
        <div class="tokens">
          <button v-for="(p, i) in sentObj.parts" :key="i" type="button" class="tok"
            :class="['t-' + p.kind, { sel: tokSel === i, dim: coreOnly && !coreSet.has(i) }]" @click="pickTok(i)">
            {{ p.t }}<span class="ul" :class="'u-' + p.kind"></span>
            <span class="rlabel">{{ p.role }}</span>
          </button>
        </div>
        <div class="core-bar">
          <button type="button" class="chip" :class="{ on: coreOnly }" @click="coreOnly = !coreOnly">
            {{ coreOnly ? T('zg.coreOn') : T('zg.coreOff') }}
          </button>
          <span v-if="!coreOnly" class="faint">{{ T('zg.coreHint') }}</span>
          <span v-else class="core-text">
            {{ sentObj.core }}
            <span v-if="sentKeptNeg" class="tg t-shi">{{ T('zg.coreKeptNeg') }}</span>
            <span v-if="sentKeptModal" class="tg t-xu">{{ T('zg.coreKeptModal') }}</span>
          </span>
        </div>
        <div class="panel tok-detail">
          <template v-if="tokDetail">
            <div class="kv"><b>{{ tokDetail.t }}</b> <span class="tg t-shi">{{ tokDetail.role }}</span></div>
            <div class="kv">{{ tokDetail.why }}</div>
          </template>
          <div v-else class="faint">{{ T('zg.tokHint') }}</div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('zg.coreLibTitle') }}</h2><span class="num">{{ T('zg.coreLibSub') }}</span></div>
      <div class="grid-2">
        <div v-for="c in CORES" :key="c.id" class="panel pcard">
          <div class="cs"><b>{{ T('zg.coreOrig') }}</b>{{ c.s }}</div>
          <div class="core-text">{{ T('zg.coreLand') }}：{{ c.core }}
            <span v-if="c.keptNeg" class="tg t-shi">{{ T('zg.coreKeptNeg') }}</span>
            <span v-if="c.keptModal" class="tg t-xu">{{ T('zg.coreKeptModal') }}</span>
          </div>
          <div class="faint">{{ c.note }}</div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('zg.patTitle') }}</h2><span class="num">{{ T('zg.patSub') }}</span></div>
      <div class="grid-3">
        <div v-for="p in PATTERNS" :key="p.id" class="panel pcard">
          <div class="ct">{{ p.name }}</div>
          <div class="formula">{{ p.formula }}</div>
          <div class="cs ex">{{ p.examples.join(' / ') }}</div>
          <div class="cs"><b>{{ T('zg.patTransform') }}</b>{{ p.transform }}</div>
          <div class="cs warn"><b>{{ T('zg.patLimit') }}</b>{{ p.limit }}</div>
        </div>
      </div>
    </div>

    <!-- ===== 工位③ 复句关联 ===== -->
    <div v-show="active === 'complex'" class="station">
      <div class="blk-head"><h2>{{ T('zg.cpTitle') }}</h2><span class="num">{{ T('zg.cpSub') }}</span></div>
      <div class="grid-3">
        <div v-for="c in COMPLEX" :key="c.id" class="panel pcard">
          <div class="ct">{{ c.name }} <span class="tg" :class="c.group.startsWith('联合') ? 't-shi' : 't-xu'">{{ c.group }}</span></div>
          <div class="formula lh">{{ c.conj.join(' / ') }}</div>
          <div class="cs ex">{{ c.ex }}</div>
          <div class="cs">{{ c.tip }}</div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('zg.conjTitle') }}</h2><span class="num">{{ T('zg.conjSub') }}</span></div>
      <div class="panel">
        <div class="conj-form">
          <label>{{ T('zg.conjPre') }}
            <select v-model="conjPre">
              <option value="">—</option>
              <option v-for="x in pres" :key="'pre-' + x" :value="x">{{ x }}</option>
            </select>
          </label>
          <label>{{ T('zg.conjPost') }}
            <select v-model="conjPost">
              <option value="">—</option>
              <option v-for="x in posts" :key="'post-' + x" :value="x">{{ x }}</option>
            </select>
          </label>
          <button class="btn" type="button" @click="runConj">{{ T('zg.conjBtn') }}</button>
          <button class="btn ghost" type="button" @click="conjDemo">{{ T('zg.conjDemo') }}</button>
        </div>
        <div class="conj-out">
          <div v-if="conjOut && conjOut.empty" class="res-box">{{ T('zg.conjPickHint') }}</div>
          <div v-else-if="conjOut && conjOut.ok === true" class="res-box ok">
            <div class="headline">✓ {{ T('zg.conjOkTitle') }} · {{ conjOut.kind }}</div>
            <div>{{ conjOut.ex }}</div>
            <div v-if="conjOut.pairs && conjOut.pairs.length" class="faint">
              {{ T('zg.conjSame') }}：{{ conjOut.pairs.join('；') }}
            </div>
            <div v-if="conjOut.positionTip" class="faint">{{ conjOut.positionTip }}</div>
          </div>
          <div v-else-if="conjOut && conjOut.ok === false" class="res-box no">
            <div class="headline">✗ {{ T('zg.conjNoTitle') }}</div>
            <div>{{ conjOut.reason }}</div>
            <div class="fixes">{{ T('zg.conjFix') }}：<b v-for="(f, i) in conjOut.fixes" :key="i">{{ f }}<span v-if="i < conjOut.fixes.length - 1">　/　</span></b></div>
            <div class="faint">{{ T('zg.conjPos') }}</div>
          </div>
          <div v-else-if="conjOut && conjOut.unknown" class="res-box">
            <div class="headline">{{ T('zg.conjUnknownTitle') }}</div>
            <div>{{ T('zg.conjUnknownBody') }}</div>
            <div class="faint">{{ T('zg.conjUnknownTip') }}</div>
          </div>
        </div>
        <div class="note-box">{{ T('zg.conjTip') }}</div>

        <details class="traps">
          <summary>常见错配 18 组（{{ T('zg.cpTrap') }}）</summary>
          <div class="grid-2" style="margin-top:8px">
            <div v-for="(t, i) in CONJ_TRAPS" :key="i" class="trap-card">
              <div class="bad">✕ {{ t.pre }}……{{ t.post }}……</div>
              <div>{{ t.why }}</div>
              <div class="good">→ {{ t.fixes.join(' / ') }}</div>
            </div>
          </div>
        </details>
      </div>

      <div class="blk-head"><h2>{{ T('zg.fillTitle') }}</h2><span class="num">{{ T('zg.fillSub') }}</span></div>
      <div class="panel">
        <div class="row">
          <button v-for="(ch, gi) in fillChunks" :key="'fg' + gi" type="button" class="chip"
            :class="{ on: fillGroup === gi }" @click="fillGroup = gi">
            {{ T('zg.fillGroup', { a: gi * 10 + 1, b: Math.min(gi * 10 + 10, CONJ_FILL.length) }) }}
          </button>
        </div>
        <div v-for="q in fillList" :key="q.id" class="quiz-q">
          <div class="q">{{ q.q }}</div>
          <div class="opts">
            <button v-for="(o, oi) in q.opts" :key="oi" type="button"
              :class="{ ok: fillAns[q.gi] !== undefined && oi === q.ans, no: fillAns[q.gi] !== undefined && fillAns[q.gi] === oi && oi !== q.ans }"
              :disabled="fillAns[q.gi] !== undefined" @click="answerFill(q.gi, oi)">{{ o }}</button>
          </div>
          <div class="exp" :class="{ show: fillAns[q.gi] !== undefined }">
            {{ T('zg.fillAns') }}：<b>{{ q.opts[q.ans] }}</b>　{{ T('zg.fillExp') }}：{{ q.exp }}
          </div>
        </div>
      </div>
    </div>

    <!-- ===== 工位④ 病句标点 ===== -->
    <div v-show="active === 'norm'" class="station">
      <div class="blk-head"><h2>{{ T('zg.bjTitle') }}</h2><span class="num">{{ T('zg.bjSub') }}</span></div>
      <div class="panel">
        <div class="row boju-tabs">
          <button type="button" class="chip" :class="{ on: bojuType === '__all__' }" @click="bojuType = '__all__'">{{ T('zg.bjAll') }}</button>
          <button v-for="t in BOJU_TYPES" :key="t" type="button" class="chip"
            :class="{ on: bojuType === t }" @click="bojuType = t">{{ t }}</button>
        </div>
        <div class="grid-2" style="margin-top:10px">
          <div v-for="b in bojuList" :key="b.id" class="boju-card" :class="{ open: bojuOpen[b.id] }">
            <div class="ct"><span class="tg t-adv">{{ b.type }}</span></div>
            <div class="badline bad">✕ {{ b.bad }}</div>
            <div class="goodline good">✓ {{ b.good }}</div>
            <button type="button" class="reveal" @click="toggleBoju(b.id)">
              {{ bojuOpen[b.id] ? T('zg.bjHide') : T('zg.bjReveal') }}
            </button>
            <div v-if="bojuOpen[b.id]" class="boju-meta faint">
              <div>{{ T('zg.bjCause') }}：{{ b.cause }}</div>
              <div>{{ T('zg.bjFix') }}：{{ b.fix }}</div>
              <div>{{ T('zg.bjFlag') }}：{{ b.flag }}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('zg.scanTitle') }}</h2><span class="num">{{ T('zg.scanSub') }}</span></div>
      <div class="panel">
        <textarea v-model="scanText" rows="3"></textarea>
        <div class="row scan-row">
          <button class="btn" type="button" @click="doScan">{{ T('zg.scanBtn') }}</button>
          <button class="btn ghost" type="button" @click="scanClean">{{ T('zg.scanClean') }}</button>
          <span class="faint">{{ T('zg.scanHint') }}</span>
        </div>
        <div v-if="scanDone" class="scan-out">
          <template v-if="scanResult.flags.length || scanResult.punct.length">
            <div class="note-box">
              <b>{{ T('zg.scanHits', { n: scanResult.flags.length + scanResult.punct.length }) }}</b>
            </div>
            <div v-for="h in scanResult.flags" :key="h.id" class="hit">
              <b>{{ h.label }}</b>　命中「{{ h.snippet }}」<div>{{ h.cause }}　→ {{ h.advice }}</div>
            </div>
            <div v-for="h in scanResult.punct" :key="h.id" class="hit">
              <b>{{ h.label }}</b>　命中「{{ h.snippet }}」<div>{{ h.advice }}</div>
            </div>
          </template>
          <div v-else class="note-box">{{ T('zg.scanNone') }}</div>
          <div class="faint disclaimer">{{ T('zg.scanDisclaimer') }}</div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('zg.puTitle') }}</h2><span class="num">{{ T('zg.puSub') }}</span></div>
      <div class="panel">
        <div class="grid-4">
          <div v-for="(p, i) in PUNCT" :key="i" class="punct-card">
            <div class="pc-top"><span class="pc-sym">{{ p.sym }}</span><span class="pc-name">{{ p.name }}</span><span class="tg t-xu">{{ p.group }}</span></div>
            <div class="cs">{{ p.use }}</div>
            <div class="faint">{{ T('zg.puErr') }}：{{ p.err }}</div>
          </div>
        </div>
        <div class="note-box">{{ T('zg.puTip') }}</div>
      </div>

      <div class="blk-head"><h2>{{ T('zg.puTraps') }}</h2></div>
      <div class="grid-2">
        <div v-for="(t, i) in PUNCT_TRAPS" :key="i" class="panel trap-box">
          <div class="bad">✕ {{ t.bad }}</div>
          <div class="good">✓ {{ t.good }}</div>
          <div class="faint">{{ t.why }}</div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('zg.puFix') }}</h2></div>
      <div class="panel">
        <div class="row">
          <button v-for="(ch, gi) in pfixChunks" :key="'pg' + gi" type="button" class="chip"
            :class="{ on: pfixGroup === gi }" @click="pfixGroup = gi">
            {{ gi * 5 + 1 }}–{{ Math.min(gi * 5 + 5, PUNCT_FIX.length) }}
          </button>
        </div>
        <div v-for="q in pfixList" :key="q.id" class="quiz-q">
          <div class="q">{{ q.q }}</div>
          <div class="opts">
            <button v-for="(o, oi) in q.opts" :key="oi" type="button"
              :class="{ ok: pfixAns[q.gi] !== undefined && oi === q.ans, no: pfixAns[q.gi] !== undefined && pfixAns[q.gi] === oi && oi !== q.ans }"
              :disabled="pfixAns[q.gi] !== undefined" @click="answerPfix(q.gi, oi)">{{ o }}</button>
          </div>
          <div class="exp" :class="{ show: pfixAns[q.gi] !== undefined }">
            {{ T('zg.fillAns') }}：<b>{{ q.opts[q.ans] }}</b>　{{ T('zg.fillExp') }}：{{ q.exp }}
          </div>
        </div>
      </div>

      <div class="blk-head"><h2>{{ T('zg.puNum') }}</h2></div>
      <div class="grid-2">
        <div v-for="r in NUM_RULES" :key="r.id" class="panel pcard">
          <div class="ct">{{ r.title }}</div>
          <div class="cs">{{ r.rule }}</div>
          <div class="cs ex mono">{{ r.ex }}</div>
        </div>
      </div>
    </div>

    <!-- ===== 工位⑤ 闯关测验 ===== -->
    <div v-show="active === 'exam'" class="station">
      <div class="blk-head"><h2>{{ T('zg.exTitle') }}</h2><span class="num">{{ T('zg.exSub') }}</span></div>
      <div class="panel">
        <div v-if="!examData" class="empty">{{ T('zg.exLoading') }}</div>
        <template v-else>
          <div class="exam-top">
            <div class="row" style="flex:1">
              <button v-for="lv in examData.levels" :key="lv" type="button" class="chip"
                :class="{ on: examLevel === lv }" @click="examLevel = lv">
                {{ T('zg.exLevel', { lv, a: levelGot(lv), b: examData[lv].length }) }}
              </button>
            </div>
            <span class="lv-score">{{ T('zg.exScore', { a: examGot, b: examDone }) }}</span>
            <button type="button" class="chip" @click="resetExam">{{ T('zg.exReset') }}</button>
          </div>
          <div v-for="(q, qi) in examQs" :key="q.id" class="exam-q">
            <div class="q">{{ qi + 1 }}. {{ q.q }}</div>
            <div class="opts">
              <template v-for="(o, oi) in q.opts" :key="oi">
                <button type="button"
                  :class="{ ok: picks[examLevel + '-' + qi] && oi === q.ans, no: picks[examLevel + '-' + qi] && picks[examLevel + '-' + qi].pick === oi && oi !== q.ans }"
                  :disabled="!!picks[examLevel + '-' + qi]" @click="answerExam(examLevel, qi, oi)">{{ o }}</button>
              </template>
            </div>
            <div class="exp" :class="{ show: !!picks[examLevel + '-' + qi] }">
              {{ T('zg.exAns') }}：<b>{{ q.opts[q.ans] }}</b>　{{ T('zg.exExp') }}：{{ q.exp }}
            </div>
          </div>
          <div class="note-box">{{ T('zg.exNote') }}</div>
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.zgw { max-width: 1120px; margin: 0 auto; padding: 4px 0 40px; }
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
.blk-head h2 { font-size: 18px; margin: 0; }
.blk-head .num { font-size: 12px; color: var(--faint); }
.panel { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 16px; box-shadow: var(--shadow); }
.grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
.grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
.grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
.sel-card { text-align: left; cursor: pointer; background: var(--panel-2); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 12px 13px; color: var(--txt); min-height: 40px; }
.sel-card:hover { border-color: var(--line-strong); }
.sel-card.on { border-color: var(--accent); box-shadow: var(--glow); }
.ct { font-weight: 700; font-size: 14px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.cs { font-size: 12.5px; color: var(--muted); margin-top: 4px; }
.cs b { color: var(--faint); font-weight: 600; margin-right: 4px; }
.cs.ex { color: var(--txt); }
.cs.warn { color: var(--warn); }
.tg { display: inline-block; font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--line-strong); color: var(--muted); }
.t-shi { color: var(--accent-ink); }
.t-xu { color: var(--accent-2); }
.t-adv { color: var(--warn); }
.detail { margin-top: 12px; }
.detail h3 { margin: 0 0 8px; font-size: 17px; display: flex; align-items: center; gap: 8px; }
.kv { font-size: 13.5px; margin: 6px 0; }
.kv b { color: var(--muted); font-weight: 600; margin-right: 6px; }
.ul { margin: 6px 0; padding-left: 18px; font-size: 13.5px; color: var(--muted); }
.ul li { margin: 3px 0; }
.mono { font-family: var(--mono); }
.faint { color: var(--faint); font-size: 12px; }
.bad { color: var(--danger); }
.good { color: var(--accent-2); }
.note-box { border-left: 3px solid var(--accent); background: var(--panel-2); padding: 8px 12px; border-radius: 0 var(--radius-sm) var(--radius-sm) 0; font-size: 12.5px; color: var(--muted); margin-top: 8px; }
.err-item { margin-top: 8px; font-size: 13.5px; }
.pcard { cursor: default; }
.formula { font-family: var(--mono); font-size: 12px; color: var(--accent-ink); margin: 4px 0 6px; }
.formula.lh { line-height: 1.7; }
.row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.grow { flex: 1; min-width: 140px; font-size: 16px; }
input[type="text"], select, textarea { background: var(--panel-solid); color: var(--txt); border: 1px solid var(--line-strong); border-radius: var(--radius-sm); padding: 9px 12px; font-size: 16px; font-family: inherit; }
textarea { width: 100%; resize: vertical; min-height: 86px; line-height: 1.6; }
.btn { background: var(--grad); color: var(--on-accent); border: 0; border-radius: var(--radius-sm); padding: 9px 16px; font-weight: 700; cursor: pointer; min-height: 40px; font-size: 14px; }
.btn.ghost { background: var(--panel-2); color: var(--txt); border: 1px solid var(--line-strong); font-weight: 600; }
.chip { background: var(--panel-2); color: var(--muted); border: 1px solid var(--line); border-radius: 999px; padding: 6px 12px; font-size: 13px; cursor: pointer; min-height: 32px; }
.chip:hover, .chip.on { border-color: var(--accent); color: var(--txt); }
.chip.on { background: var(--grad); color: var(--on-accent); border-color: transparent; font-weight: 700; }
.empty { margin-top: 10px; color: var(--faint); font-size: 13px; }
.empty-res, .lk-res { margin-top: 10px; font-size: 13.5px; }
.mw-sym { color: var(--accent-ink); font-size: 16px; font-family: var(--mono); }
.ecard .sym { font-family: var(--mono); color: var(--accent-ink); }
.indep { margin-top: 12px; }
.indep-item { background: var(--panel-2); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 10px 12px; font-size: 13px; }
.tokens { display: flex; flex-wrap: wrap; gap: 12px 14px; padding: 14px 14px 26px; border: 1px dashed var(--line-strong); border-radius: var(--radius-sm); background: var(--panel-2); margin-top: 10px; }
.tok { position: relative; cursor: pointer; padding: 6px 4px 12px; border-radius: 6px; font-size: 17px; line-height: 1.4; background: transparent; border: 0; color: var(--txt); }
.tok:hover { background: var(--panel); }
.tok.sel { background: var(--panel); outline: 1px solid var(--accent); }
.tok.dim { opacity: .28; }
.tok .rlabel { position: absolute; left: 50%; bottom: -20px; transform: translateX(-50%); font-size: 11px; color: var(--accent-ink); white-space: nowrap; }
.tok .ul { position: absolute; left: 2px; right: 2px; bottom: 2px; height: 2px; background: var(--muted); }
.tok .u-subj { height: 4px; border-top: 2px solid var(--accent); border-bottom: 2px solid var(--accent); background: transparent; }
.tok .u-pred { background: var(--accent); }
.tok .u-obj { height: 3px; background: repeating-linear-gradient(90deg, var(--accent-2) 0 4px, transparent 4px 7px); }
.tok .u-attr { background: transparent; border-top: 1px dotted var(--muted); }
.tok .u-advl { background: transparent; border-top: 1px dashed var(--warn); }
.tok .u-comp { background: transparent; border-top: 1px dashed var(--accent-2); }
.tok .u-aux { display: none; }
.tok.t-aux { opacity: .75; font-size: 15px; }
.tok.t-aux.dim { opacity: .25; }
.core-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
.core-text { color: var(--accent-ink); font-weight: 700; font-size: 14px; }
.tok-detail { margin-top: 12px; background: var(--panel-2); }
.conj-form { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; }
.conj-form label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.conj-form select { min-width: 130px; }
.conj-out { margin-top: 12px; }
.res-box { border: 1px solid var(--line); background: var(--panel-2); border-radius: var(--radius-sm); padding: 12px 14px; font-size: 13.5px; }
.res-box.ok { border-color: var(--accent-2); }
.res-box.no { border-color: var(--danger); }
.res-box .headline { font-weight: 700; font-size: 15px; margin-bottom: 4px; }
.res-box.ok .headline { color: var(--accent-2); }
.res-box.no .headline { color: var(--danger); }
.fixes { margin-top: 6px; }
.traps { margin-top: 10px; }
.traps summary { cursor: pointer; font-size: 13px; color: var(--accent-ink); }
.trap-card { background: var(--panel-2); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 10px 12px; font-size: 13px; }
.boju-tabs { margin-bottom: 4px; }
.boju-card { background: var(--panel-2); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 12px 13px; }
.boju-card .badline { font-size: 14px; margin-top: 6px; }
.boju-card .goodline { display: none; font-size: 14px; margin-top: 4px; }
.boju-card.open .goodline { display: block; }
.reveal { margin-top: 8px; font-size: 12px; color: var(--accent-ink); cursor: pointer; background: none; border: 0; padding: 0; }
.boju-meta { margin-top: 6px; }
.scan-row { margin-top: 10px; }
.scan-out { margin-top: 6px; }
.hit { border-left: 3px solid var(--warn); background: var(--panel-2); padding: 8px 12px; border-radius: 0 var(--radius-sm) var(--radius-sm) 0; margin-top: 8px; font-size: 13px; }
.hit b { color: var(--warn); }
.disclaimer { margin-top: 8px; }
.punct-card { background: var(--panel-2); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 10px 12px; }
.pc-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pc-sym { font-size: 20px; line-height: 1; font-family: var(--mono); color: var(--accent-ink); min-width: 24px; }
.pc-name { font-weight: 700; font-size: 14px; }
.trap-box { font-size: 13.5px; }
.quiz-q { border-top: 1px solid var(--line); padding: 12px 0 4px; }
.quiz-q:first-of-type { border-top: 0; padding-top: 4px; }
.quiz-q .q { font-size: 14.5px; margin-bottom: 8px; }
.opts { display: flex; flex-wrap: wrap; gap: 8px; }
.opts button { background: var(--panel-2); color: var(--txt); border: 1px solid var(--line-strong); border-radius: var(--radius-sm); padding: 8px 12px; font-size: 13.5px; cursor: pointer; text-align: left; min-height: 40px; }
.opts button:hover:not(:disabled) { border-color: var(--accent); }
.opts button.ok { border-color: var(--accent-2); color: var(--accent-2); font-weight: 700; }
.opts button.no { border-color: var(--danger); color: var(--danger); }
.opts button:disabled { cursor: default; opacity: .88; }
.exp { display: none; margin-top: 8px; font-size: 12.5px; color: var(--muted); background: var(--panel-2); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 8px 11px; }
.exp.show { display: block; }
.exam-top { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.exam-q { border-top: 1px solid var(--line); padding: 12px 0 4px; }
.exam-q:first-of-type { border-top: 0; padding-top: 2px; }
.exam-q .q { font-size: 14.5px; margin-bottom: 8px; }
.lv-score { font-size: 12px; color: var(--accent-ink); border: 1px solid var(--line-strong); border-radius: 999px; padding: 2px 10px; background: var(--panel-2); }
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
  .punct-card .cs, .ecard .cs { font-size: 12px; }
  .conj-form { align-items: stretch; }
  .conj-form label, .conj-form select, .conj-form .btn { width: 100%; }
  .tokens { gap: 10px 8px; padding: 12px 8px 28px; }
  .tok { font-size: 16px; }
}
@media (max-width: 340px) {
  .grid-4, .grid-3 { grid-template-columns: 1fr; }
}
@media (hover: none) {
  .stations button:hover, .chip:hover, .sel-card:hover { border-color: var(--line); }
}
@media (prefers-reduced-motion: reduce) {
  * { scroll-behavior: auto !important; }
}
</style>
