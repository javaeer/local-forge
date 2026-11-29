<script setup>
import { ref, reactive, watch } from 'vue'
import { useRoute } from 'vue-router'
import DropZone from '../components/DropZone.vue'
import HelpTip from '../components/HelpTip.vue'
import StatusPill from '../components/StatusPill.vue'
import { probeMedia } from '../lib/mediapro.js'
import { stripVideoMetadata, sanitizeAudio, blurRegions } from '../lib/videoprivacy.js'
import { formatSize, downloadBlob, basename } from '../utils.js'
import { T } from '../lib/i18n.dev.js'

const route = useRoute()
const TABS = ['meta', 'audio', 'blur']
const tab = ref(TABS.includes(route.query.tab) ? route.query.tab : 'meta')
watch(() => route.query.tab, (v) => { if (TABS.includes(v)) tab.value = v })

const file = ref(null)
const info = ref(null)
const busy = ref(false)
const state = ref('idle')
const message = ref(null)
const lastCmd = ref('')
function setMsg(t, text) { message.value = { type: t, text } }

async function onFiles(fs) {
  file.value = (fs && fs[0]) || null
  info.value = null
  lastCmd.value = ''
  if (!file.value) return
  state.value = 'working'
  setMsg('info', T('ui.videoPrivacy.reading'))
  try {
    info.value = await probeMedia(file.value)
    state.value = 'idle'
    const res = info.value.hasVideo ? `${info.value.width}×${info.value.height}` : T('ui.videoPrivacy.audioOnly')
    setMsg('ok', T('ui.videoPrivacy.msgRead', { dur: fmtDur(info.value.duration), res, size: formatSize(info.value.fileSize) }))
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.videoPrivacy.errRead') + e.message)
  }
  resetRegions()
}
function fmtDur(s) {
  if (!isFinite(s)) return T('ui.videoPrivacy.unknownDur')
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${String(sec).padStart(2, '0')}${T('ui.videoPrivacy.durTail', { s: s.toFixed(1) })}`
}
async function guard() {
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
    setMsg('err', T('ui.videoPrivacy.errProcess') + e.message)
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
function resetRegions() { regions.value = []; regionSeq = 0 }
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
</script>

<template>
  <h1 class="page-title">{{ T('ui.videoPrivacy.pageTitle') }}</h1>
  <p class="page-sub">{{ T('ui.videoPrivacy.sub') }}</p>

  <HelpTip :title="T('ui.videoPrivacy.helpTitle')" icon="bi-shield-lock" open>
    <ol class="howto">
      <li v-html="T('ui.videoPrivacy.helpMeta')"></li>
      <li v-html="T('ui.videoPrivacy.helpAudio')"></li>
      <li v-html="T('ui.videoPrivacy.helpBlur')"></li>
    </ol>
    <p style="margin:8px 0 0">{{ T('ui.videoPrivacy.note') }}</p>
  </HelpTip>

  <DropZone
    :multiple="false" accept="video/*" :single="T('ui.videoPrivacy.single')"
    :hint="T('ui.videoPrivacy.dropHint')" :formats="T('ui.videoPrivacy.formats')"
    @files="onFiles"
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
    <div v-else>
      <p class="hint">{{ T('ui.videoPrivacy.blurIntro') }}</p>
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
      <div class="row wrap" style="margin-top:10px">
        <button class="btn" @click="addRegion()"><i class="bi bi-plus-square"></i> {{ T('ui.videoPrivacy.addRegion') }}</button>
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

    <p v-if="busy" class="hint"><i class="bi bi-hourglass-split"></i> {{ T('ui.videoPrivacy.busyHint') }}</p>
    <div v-if="busy" class="progress indeterminate"><span></span></div>
    <details v-if="lastCmd" class="cmd"><summary>{{ T('ui.videoPrivacy.cmdSummary') }}</summary><code>{{ lastCmd }}</code></details>
  </div>

  <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
</template>

<style scoped>
.info-box { display: flex; gap: 10px; flex-wrap: wrap; margin: 14px 0; }
.kpi {
  flex: 1; min-width: 120px; padding: 10px 12px; border-radius: 12px; text-align: center;
  background: var(--panel-2, rgba(28,37,60,.55)); border: 1px solid var(--line, rgba(120,150,200,.16));
}
.kpi .num { display: block; font-size: 15px; font-weight: 700; color: var(--txt, #e6ebf2); }
.kpi .lbl { display: block; font-size: 11.5px; color: var(--muted, #93a2bd); margin-top: 2px; }
.region-list { display: flex; flex-direction: column; gap: 10px; }
.region-card {
  padding: 10px 12px; border-radius: 10px;
  background: var(--panel-2, rgba(28,37,60,.45)); border: 1px solid var(--line, rgba(120,150,200,.16));
}
.region-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.btn.tiny { padding: 2px 8px; font-size: 11px; }
.cmd { margin-top: 12px; }
.cmd summary { cursor: pointer; font-size: 12.5px; color: var(--muted, #93a2bd); }
.cmd code {
  display: block; margin-top: 6px; padding: 8px 10px; border-radius: 8px; font-size: 11.5px;
  background: rgba(120,150,200,.1); color: var(--txt, #e6ebf2); word-break: break-all; white-space: pre-wrap;
}
</style>
