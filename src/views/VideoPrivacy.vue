<script setup>
import { onMounted as _onMountedStaged } from 'vue'
import { consumeStagedFiles } from '../lib/drop-files.js'
import { ref, reactive, watch, computed } from 'vue'
import { useRoute } from 'vue-router'
import DropZone from '../components/DropZone.vue'
import HelpTip from '../components/HelpTip.vue'
import StatusPill from '../components/StatusPill.vue'
import VideoRegionEditor from '../components/VideoRegionEditor.vue'
import { probeMedia } from '../lib/mediapro.js'
import { stripVideoMetadata, sanitizeAudio, blurRegions, detectFaces, releaseDetector } from '../lib/videoprivacy.js'
import { detectionsToRegions } from '../lib/videoprivacy-core.js'
import { isPro } from '../lib/pro-gate.js'
import { formatSize, downloadBlob, basename } from '../utils.js'
import { T } from '../lib/i18n.dev.js'
import { onUnmounted } from 'vue'

const route = useRoute()
const aiUnlocked = isPro() // 工作流级门控：L3 随 Pro 工作流整体解锁，不单独收费
const TABS = aiUnlocked ? ['meta', 'audio', 'blur', 'ai'] : ['meta', 'audio', 'blur']
onUnmounted(() => {
  releaseDetector()
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
})
const tab = ref(TABS.includes(route.query.tab) ? route.query.tab : 'meta')
watch(() => route.query.tab, (v) => { if (TABS.includes(v)) tab.value = v })

const file = ref(null)
const info = ref(null)
const previewUrl = ref('')
const busy = ref(false)
const state = ref('idle')
const message = ref(null)
const lastCmd = ref('')
function setMsg(t, text) { message.value = { type: t, text } }

async function onFiles(fs) {
  if (previewUrl.value) { URL.revokeObjectURL(previewUrl.value); previewUrl.value = '' }
  file.value = (fs && fs[0]) || null
  info.value = null
  lastCmd.value = ''
  if (!file.value) return
  previewUrl.value = URL.createObjectURL(file.value)
  state.value = 'working'
  setMsg('info', T('ui.videoPrivacy.reading'))
  try {
    info.value = await probeMedia(file.value)
    state.value = 'idle'
    const res = info.value.hasVideo ? `${info.value.width}×${info.value.height}` : T('ui.videoPrivacy.audioOnly')
    setMsg('ok', T('ui.videoPrivacy.msgRead', { dur: fmtDur(info.value.duration), res, size: formatSize(info.value.fileSize) }))
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.videoPrivacy.errRead') + (errText(e) || T('ui.videoPrivacy.errUnknown')))
  }
  resetRegions()
}
function fmtDur(s) {
  if (!isFinite(s)) return T('ui.videoPrivacy.unknownDur')
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${String(sec).padStart(2, '0')}${T('ui.videoPrivacy.durTail', { s: s.toFixed(1) })}`
}
function errText(e) {
  if (!e) return ''
  if (typeof e === 'string') return e
  return e.message || e.reason?.message || e.error?.message || e.name || ''
}
function guard() {
  if (!file.value) { setMsg('err', T('ui.videoPrivacy.errNoFile')); return false }
  return true
}
async function doRun(fn) {
  busy.value = true
  state.value = 'working'
  setMsg('info', T('ui.videoPrivacy.stWorking'))
  try {
    const r = await fn()
    lastCmd.value = r.cmd || ''
    downloadBlob(r.blob, r.name)
    setMsg('ok', T('ui.videoPrivacy.stDone') + ' · ' + formatSize(r.blob.size))
    state.value = 'done'
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.videoPrivacy.errProcess') + (errText(e) || T('ui.videoPrivacy.errUnknown')))
  } finally {
    busy.value = false
  }
}

/* ---------- L1 元数据 ---------- */
const meta = reactive({ streamTags: true })
function runMeta() { return doRun(() => stripVideoMetadata(file.value, { streamTags: meta.streamTags })) }

/* ---------- L1 声音脱敏 ---------- */
const audio = reactive({ mode: 'mute', pitch: 0.9, rate: 44100 })
function runAudio() {
  return doRun(() => sanitizeAudio(file.value, { mode: audio.mode, pitch: audio.pitch, rate: audio.rate, streamTags: meta.streamTags }))
}

/* ---------- L2 区域打码 ---------- */
let regionSeq = 0
const regions = ref([])
const preset = ref('ultrafast')
const editorTime = ref(0)
const selectedRegionId = ref(null)
function resetRegions() { regions.value = []; regionSeq = 0; selectedRegionId.value = null }
function onEditorTime(t) { editorTime.value = t }
function setRegionTime(which) {
  const r = regions.value.find((x) => x.id === selectedRegionId.value)
  if (!r) return
  r[which] = Number(editorTime.value.toFixed(1))
}
function addRegion() {
  regions.value.push({
    id: ++regionSeq, mode: 'blur',
    x: 0.1, y: 0.1, w: 0.3, h: 0.2,
    intensity: 20, start: -1, end: -1,
  })
}
function removeRegion(id) { regions.value = regions.value.filter((r) => r.id !== id) }
function pixelBox(r) {
  if (!info.value || !info.value.hasVideo) return null
  const W = info.value.width, H = info.value.height
  const even = (n) => Math.max(2, Math.floor(n / 2) * 2)
  const x = Math.max(0, Math.min(W - 2, Math.round(r.x * W)))
  const y = Math.max(0, Math.min(H - 2, Math.round(r.y * H)))
  const w = even(Math.max(2, Math.min(W - x, Math.round(r.w * W))))
  const h = even(Math.max(2, Math.min(H - y, Math.round(r.h * H))))
  return { x, y, w, h }
}
function runBlur() {
  if (!regions.value.length) { setMsg('err', T('ui.videoPrivacy.needRegion')); return }
  const W = info.value?.width || 1280
  const H = info.value?.height || 720
  return doRun(() => blurRegions(file.value, {
    regions: regions.value.map((r) => ({ ...r })), width: W, height: H, preset: preset.value,
  }))
}

/* ---------- L3 AI 人脸（Pro，门控） ---------- */
const ai = reactive({ fps: 2, maxFrames: 60, minScore: 0.5, mode: 'blur', intensity: 24, tail: 0.5 })
const aiPhase = ref('') // detect 进度文案
const aiCandidates = ref([]) // 检测出的候选框（含勾选状态）
// 在预览画面上叠加显示检测到的候选框（含未勾选的，供核对漏检/误检）
const candRegions = computed(() => aiCandidates.value.map((c) => ({
  id: c.key, x: c.x, y: c.y, w: c.w, h: c.h,
  mode: c.mode, intensity: c.intensity, start: c.start, end: c.end,
})))

async function runDetect() {
  if (!(await guard())) return
  if (!info.value?.hasVideo) { setMsg('err', T('ui.videoPrivacy.aiNoVideo')); return }
  busy.value = true
  state.value = 'working'
  aiCandidates.value = []
  setMsg('info', T('ui.videoPrivacy.aiDetecting'))
  try {
    const detections = await detectFaces(file.value, {
      fps: ai.fps, maxFrames: ai.maxFrames, minScore: ai.minScore,
      onProgress: (phase, done, total) => {
        aiPhase.value = `${T('ui.videoPrivacy.aiPhase_' + phase)} ${done}/${total}`
      },
    })
    const cands = detectionsToRegions(detections, {
      mode: ai.mode, intensity: ai.intensity, tail: ai.tail, minScore: ai.minScore,
    })
    if (!cands.length) {
      setMsg('err', T('ui.videoPrivacy.aiNoFace'))
    } else {
      aiCandidates.value = cands.map((c, i) => ({ ...c, key: i, picked: true }))
      setMsg('ok', T('ui.videoPrivacy.aiFound', { n: cands.length }))
    }
    state.value = 'done'
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.videoPrivacy.aiErrDetect') + (errText(e) || T('ui.videoPrivacy.errUnknown')))
  } finally {
    busy.value = false
    aiPhase.value = ''
  }
}

// 把勾选的候选区域灌进 L2 区域列表，用户可在「打码」tab 继续微调
function applyCandidates() {
  const picked = aiCandidates.value.filter((c) => c.picked)
  if (!picked.length) { setMsg('err', T('ui.videoPrivacy.aiNeedPick')); return }
  picked.forEach((c) => {
    regions.value.push({
      id: ++regionSeq, mode: c.mode, x: c.x, y: c.y, w: c.w, h: c.h,
      intensity: c.intensity, start: c.start, end: c.end,
    })
  })
  tab.value = 'blur'
  setMsg('ok', T('ui.videoPrivacy.aiApplied', { n: picked.length }))
}

_onMountedStaged(() => {
  const staged = consumeStagedFiles()
  if (staged && staged.length) onFiles(staged)
})
</script>

<template>
  <h1 class="page-title">{{ T('ui.videoPrivacy.pageTitle') }}</h1>
  <p class="page-sub">{{ T('ui.videoPrivacy.sub') }}</p>

  <HelpTip :title="T('ui.videoPrivacy.helpTitle')" icon="bi-shield-lock">
    <ol class="howto">
      <li v-safe-html="T('ui.videoPrivacy.helpMeta')"></li>
      <li v-safe-html="T('ui.videoPrivacy.helpAudio')"></li>
      <li v-safe-html="T('ui.videoPrivacy.helpBlur')"></li>
    </ol>
    <p style="margin:8px 0 0">{{ T('ui.videoPrivacy.note') }}</p>
  </HelpTip>

  <DropZone
    :multiple="false" accept="video/*" :single="T('ui.videoPrivacy.single')"
    :hint="T('ui.videoPrivacy.dropHint')" :formats="T('ui.videoPrivacy.formats')" :picked="file ? [file] : []" @clear="onFiles([])" @files="onFiles"
  />

  <div v-if="info" class="info-box">
    <div class="kpi"><span class="num">{{ info.hasVideo ? info.width + '×' + info.height : T('ui.videoPrivacy.audioOnly') }}</span><span class="lbl">{{ T('ui.videoPrivacy.resolution') }}</span></div>
    <div class="kpi"><span class="num">{{ fmtDur(info.duration) }}</span><span class="lbl">{{ T('ui.videoPrivacy.duration') }}</span></div>
    <div class="kpi"><span class="num">{{ formatSize(info.fileSize) }}</span><span class="lbl">{{ T('ui.videoPrivacy.size') }}</span></div>
    <div class="kpi"><span class="num">{{ info.type }}</span><span class="lbl">{{ T('ui.videoPrivacy.type') }}</span></div>
  </div>

  <div class="tabs">
    <button :class="{ active: tab === 'meta' }" @click="tab = 'meta'"><i class="bi bi-eraser"></i> {{ T('ui.videoPrivacy.tabMeta') }}</button>
    <button :class="{ active: tab === 'audio' }" @click="tab = 'audio'"><i class="bi bi-soundwave"></i> {{ T('ui.videoPrivacy.tabAudio') }}</button>
    <button :class="{ active: tab === 'blur' }" @click="tab = 'blur'"><i class="bi bi-grid-3x3"></i> {{ T('ui.videoPrivacy.tabBlur') }}</button>
    <button v-if="aiUnlocked" :class="{ active: tab === 'ai' }" @click="tab = 'ai'"><i class="bi bi-person-bounding-box"></i> {{ T('ui.videoPrivacy.tabAi') }} <i class="bi bi-stars"></i></button>
  </div>

  <div class="panel">
    <!-- 元数据 / GPS -->
    <div v-if="tab === 'meta'">
      <p class="hint">{{ T('ui.videoPrivacy.metaIntro') }}</p>
      <label class="check"><input type="checkbox" v-model="meta.streamTags" /> {{ T('ui.videoPrivacy.streamTags') }}</label>
      <div class="row wrap" style="margin-top:12px">
        <button class="btn green" :disabled="busy || !file" @click="guard() && runMeta()">
          <i class="bi bi-eraser"></i> {{ busy ? T('ui.videoPrivacy.btnBusy') : T('ui.videoPrivacy.btnMeta') }}
        </button>
        <StatusPill :state="state" :label="state === 'working' ? T('ui.videoPrivacy.stWorking') : state === 'done' ? T('ui.videoPrivacy.stDone') : T('ui.videoPrivacy.stIdle')" />
      </div>
    </div>

    <!-- 声音脱敏 -->
    <div v-else-if="tab === 'audio'">
      <p class="hint">{{ T('ui.videoPrivacy.audioIntro') }}</p>
      <div class="row wrap">
        <div class="field">
          <label>{{ T('ui.videoPrivacy.tabAudio') }}</label>
          <select v-model="audio.mode">
            <option value="mute">{{ T('ui.videoPrivacy.modeMute') }}</option>
            <option value="pitch">{{ T('ui.videoPrivacy.modePitch') }}</option>
          </select>
        </div>
        <div class="field" v-if="audio.mode === 'pitch'">
          <label>{{ T('ui.videoPrivacy.pitchLabel', { n: audio.pitch }) }}</label>
          <input type="range" min="0.5" max="2" step="0.05" v-model.number="audio.pitch" style="width:150px" />
        </div>
        <div class="field" v-if="audio.mode === 'pitch'">
          <label>{{ T('ui.videoPrivacy.rateLabel') }}</label>
          <select v-model.number="audio.rate"><option :value="44100">44100</option><option :value="48000">48000</option></select>
        </div>
      </div>
      <div class="row wrap" style="margin-top:12px">
        <button class="btn green" :disabled="busy || !file" @click="guard() && runAudio()">
          <i class="bi bi-soundwave"></i> {{ busy ? T('ui.videoPrivacy.btnBusy') : T('ui.videoPrivacy.btnAudio') }}
        </button>
        <StatusPill :state="state" :label="state === 'working' ? T('ui.videoPrivacy.stWorking') : state === 'done' ? T('ui.videoPrivacy.stDone') : T('ui.videoPrivacy.stIdle')" />
      </div>
    </div>

    <!-- 区域打码 -->
    <div v-else-if="tab === 'blur'">
      <p class="hint">{{ T('ui.videoPrivacy.blurIntro') }}</p>
      <VideoRegionEditor
        v-if="previewUrl && info"
        v-model="regions"
        :src="previewUrl"
        :video-w="info.width"
        :video-h="info.height"
        :duration="info.duration"
        @change-time="onEditorTime"
        @select="selectedRegionId = $event"
      />
      <details class="region-advanced">
        <summary>{{ T('ui.videoPrivacy.vreAdvanced') }}</summary>
        <div class="region-list">
        <div v-for="(r, i) in regions" :key="r.id" class="region-card">
          <div class="region-head">
            <b>{{ T('ui.videoPrivacy.regionN', { n: i + 1 }) }}</b>
            <button class="btn tiny" @click="removeRegion(r.id)">{{ T('ui.videoPrivacy.removeRegion') }}</button>
          </div>
          <div class="row wrap">
            <div class="field">
              <label>{{ T('ui.videoPrivacy.modeBlur') }}</label>
              <select v-model="r.mode">
                <option value="blur">{{ T('ui.videoPrivacy.modeBlur') }}</option>
                <option value="pixelate">{{ T('ui.videoPrivacy.modePixelate') }}</option>
                <option value="black">{{ T('ui.videoPrivacy.modeBlack') }}</option>
              </select>
            </div>
            <div class="field" v-if="r.mode !== 'black'">
              <label>{{ T('ui.videoPrivacy.intensity', { n: r.intensity }) }}</label>
              <input type="range" min="4" max="60" step="2" v-model.number="r.intensity" style="width:120px" />
            </div>
            <div class="field"><label>X</label><input type="number" min="0" max="1" step="0.01" v-model.number="r.x" style="width:70px" /></div>
            <div class="field"><label>Y</label><input type="number" min="0" max="1" step="0.01" v-model.number="r.y" style="width:70px" /></div>
            <div class="field"><label>W</label><input type="number" min="0.02" max="1" step="0.01" v-model.number="r.w" style="width:70px" /></div>
            <div class="field"><label>H</label><input type="number" min="0.02" max="1" step="0.01" v-model.number="r.h" style="width:70px" /></div>
            <div class="field"><label>{{ T('ui.videoPrivacy.startSec') }}</label><input type="number" min="-1" step="0.5" v-model.number="r.start" style="width:80px" /></div>
            <div class="field"><label>{{ T('ui.videoPrivacy.endSec') }}</label><input type="number" min="-1" step="0.5" v-model.number="r.end" style="width:80px" /></div>
          </div>
          <p class="hint" v-if="pixelBox(r)">{{ T('ui.videoPrivacy.wholeVideo') }} · {{ pixelBox(r).x }},{{ pixelBox(r).y }} {{ pixelBox(r).w }}×{{ pixelBox(r).h }}px</p>
        </div>
      </div>
      </details>
      <div class="row wrap" style="margin-top:10px">
        <button class="btn" @click="addRegion()"><i class="bi bi-plus-square"></i> {{ T('ui.videoPrivacy.addRegion') }}</button>
        <button class="btn tiny" :disabled="selectedRegionId == null" @click="setRegionTime('start')">{{ T('ui.videoPrivacy.vreSetStart') }}</button>
        <button class="btn tiny" :disabled="selectedRegionId == null" @click="setRegionTime('end')">{{ T('ui.videoPrivacy.vreSetEnd') }}</button>
        <div class="field">
          <label>{{ T('ui.videoPrivacy.preset') }}</label>
          <select v-model="preset"><option value="ultrafast">ultrafast</option><option value="veryfast">veryfast</option></select>
        </div>
      </div>
      <div class="row wrap" style="margin-top:12px">
        <button class="btn green" :disabled="busy || !file || !regions.length" @click="guard() && runBlur()">
          <i class="bi bi-grid-3x3"></i> {{ busy ? T('ui.videoPrivacy.btnBusy') : T('ui.videoPrivacy.btnBlur') }}
        </button>
        <StatusPill :state="state" :label="state === 'working' ? T('ui.videoPrivacy.stWorking') : state === 'done' ? T('ui.videoPrivacy.stDone') : T('ui.videoPrivacy.stIdle')" />
      </div>
    </div>

    <!-- L3 AI 人脸（Pro 门控） -->
    <div v-else-if="tab === 'ai'">
      <template v-if="!aiUnlocked">
        <div class="upgrade-card">
          <i class="bi bi-stars" style="font-size:24px"></i>
          <h3>{{ T('ui.videoPrivacy.aiProTitle') }}</h3>
          <p>{{ T('ui.videoPrivacy.aiProDesc') }}</p>
          <ul class="howto">
            <li>{{ T('ui.videoPrivacy.aiProBullet1') }}</li>
            <li>{{ T('ui.videoPrivacy.aiProBullet2') }}</li>
            <li>{{ T('ui.videoPrivacy.aiProBullet3') }}</li>
          </ul>
          <a class="btn green" href="https://lf.yunlou.net.cn" target="_blank" rel="noopener noreferrer">
            <i class="bi bi-unlock"></i> {{ T('ui.videoPrivacy.aiProCta') }}
          </a>
          <p class="hint" style="margin-top:8px">{{ T('ui.videoPrivacy.aiProNote') }}</p>
        </div>
      </template>
      <template v-else>
        <p class="hint">{{ T('ui.videoPrivacy.aiIntro') }}</p>
        <div class="row wrap">
          <div class="field">
            <label>{{ T('ui.videoPrivacy.aiFps') }}</label>
            <select v-model.number="ai.fps"><option :value="1">1</option><option :value="2">2</option><option :value="4">4</option></select>
          </div>
          <div class="field"><label>{{ T('ui.videoPrivacy.aiMaxFrames') }}</label><input type="number" min="10" max="300" step="10" v-model.number="ai.maxFrames" style="width:80px" /></div>
          <div class="field"><label>{{ T('ui.videoPrivacy.aiMinScore') }}</label><input type="range" min="0.1" max="0.9" step="0.05" v-model.number="ai.minScore" style="width:120px" /></div>
          <div class="field">
            <label>{{ T('ui.videoPrivacy.modeBlur') }}</label>
            <select v-model="ai.mode"><option value="blur">{{ T('ui.videoPrivacy.modeBlur') }}</option><option value="pixelate">{{ T('ui.videoPrivacy.modePixelate') }}</option><option value="black">{{ T('ui.videoPrivacy.modeBlack') }}</option></select>
          </div>
        </div>
        <div class="row wrap" style="margin-top:12px">
          <button class="btn green" :disabled="busy || !file || !info?.hasVideo" @click="runDetect()">
            <i class="bi bi-person-bounding-box"></i> {{ busy ? T('ui.videoPrivacy.aiPhase_detecting') : T('ui.videoPrivacy.aiDetectBtn') }}
          </button>
          <StatusPill :state="state" :label="state === 'working' ? T('ui.videoPrivacy.stWorking') : state === 'done' ? T('ui.videoPrivacy.stDone') : T('ui.videoPrivacy.stIdle')" />
          <span v-if="aiPhase" class="hint">{{ aiPhase }}</span>
        </div>

        <div v-if="aiCandidates.length" class="cand-list">
          <p class="hint">{{ T('ui.videoPrivacy.aiCandHint') }}</p>
          <VideoRegionEditor
            v-if="previewUrl && info"
            :model-value="candRegions"
            :src="previewUrl"
            :video-w="info.width"
            :video-h="info.height"
            :duration="info.duration"
            readonly
          />
          <label v-for="(c, i) in aiCandidates" :key="c.key" class="check cand" :class="{ unpicked: !c.picked }">
            <input type="checkbox" v-model="c.picked" />
            <span>{{ T('ui.videoPrivacy.regionN', { n: i + 1 }) }} · t={{ c.start }}–{{ c.end }}s · [{{ c.x.toFixed(2) }},{{ c.y.toFixed(2) }} {{ c.w.toFixed(2) }}×{{ c.h.toFixed(2) }}]</span>
          </label>
          <div class="row wrap" style="margin-top:10px">
            <button class="btn green" :disabled="busy || !aiCandidates.some((c) => c.picked)" @click="applyCandidates()">
              <i class="bi bi-check2-square"></i> {{ T('ui.videoPrivacy.aiApplyBtn') }}
            </button>
          </div>
        </div>
        <p class="hint" style="margin-top:10px">{{ T('ui.videoPrivacy.aiDisclaimer') }}</p>
      </template>
    </div>

    <p v-if="busy" class="hint"><i class="bi bi-hourglass-split"></i> {{ T('ui.videoPrivacy.busyHint') }}</p>
    <div v-if="busy" class="progress indeterminate"><span></span></div>
    <details v-if="lastCmd" class="cmd"><summary>{{ T('ui.videoPrivacy.cmdSummary') }}</summary><code>{{ lastCmd }}</code></details>
  </div>

  <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
</template>

<style scoped>
.info-box { display: flex; gap: 10px; flex-wrap: wrap; margin: 14px 0; }
.kpi {
  flex: 1; min-width: 120px; padding: 10px 12px; border-radius: 10px; text-align: center;
  background: var(--panel-2); border: 1px solid var(--line);
}
.kpi .num { display: block; font-size: 15px; font-weight: 700; color: var(--txt); }
.kpi .lbl { display: block; font-size: 12px; color: var(--muted); margin-top: 2px; }
.region-list { display: flex; flex-direction: column; gap: 10px; }
.region-advanced { margin: 10px 0; }
.region-advanced summary { cursor: pointer; font-size: 13px; color: var(--muted); }
.region-card {
  padding: 10px 12px; border-radius: 10px;
  background: var(--panel-2); border: 1px solid var(--line);
}
.region-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.btn.tiny { padding: 2px 8px; font-size: 11px; }
.cmd { margin-top: 12px; }
.cmd summary { cursor: pointer; font-size: 13px; color: var(--muted); }
.cmd code {
  display: block; margin-top: 6px; padding: 8px 10px; border-radius: 10px; font-size: 12px;
  background: var(--line); color: var(--txt); word-break: break-all; white-space: pre-wrap;
}
.upgrade-card {
  padding: 20px; border-radius: 14px; text-align: center;
  background: linear-gradient(145deg, rgba(120,90,200,.12), rgba(60,180,150,.10));
  border: 1px solid rgba(150,120,220,.3);
}
.upgrade-card h3 { margin: 8px 0; color: var(--txt); }
.upgrade-card p { color: var(--muted); margin: 6px 0; }
.upgrade-card .howto { text-align: left; max-width: 460px; margin: 12px auto; }
.cand-list {
  margin-top: 14px; padding: 12px; border-radius: 10px;
  background: var(--panel-2); border: 1px solid var(--line);
}
.cand.check { display: flex; align-items: center; gap: 8px; padding: 5px 0; cursor: pointer; }
.cand.unpicked { opacity: .45; text-decoration: line-through; }
</style>
