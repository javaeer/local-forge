<script setup>
import { onMounted as _onMountedStaged } from 'vue'
import { consumeStagedFiles } from '../../lib/drop-files.js'
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { T } from '../../lib/i18n.dev.js'
import DropZone from '../../components/DropZone.vue'
import HelpTip from '../../components/HelpTip.vue'
import StatusPill from '../../components/StatusPill.vue'
import { extract } from '../../lib/archive.js'
import { convertMedia, onProgress, setCoreLoadHook } from '../../lib/media.js'
import { toUint8, guardSize } from '../../lib/fileio.js'
import { createProgress } from '../../lib/progress.js'
import PhaseProgress from '../../components/PhaseProgress.vue'
import { formatSize, downloadBlob, basename } from '../../utils.js'

const route = useRoute()
const props = defineProps({ locked: { type: Boolean, default: false }, preset: { type: String, default: '' } })
const mode = ref(props.preset || route.query.mode || 'convert') // convert | compress | zip

const presets = [
  { id: 'mp4-webm', label: 'MP4 → WebM', out: 'webm', mime: 'video/webm', args: ['-i', 'IN', '-c:v', 'libvpx-vp9', '-c:a', 'libopus', 'OUT'] },
  { id: 'webm-mp4', label: 'WebM → MP4', out: 'mp4', mime: 'video/mp4', args: ['-i', 'IN', '-c:v', 'libx264', '-c:a', 'aac', 'OUT'] },
  { id: 'mov-mp4', label: 'MOV → MP4', out: 'mp4', mime: 'video/mp4', args: ['-i', 'IN', '-c:v', 'libx264', '-c:a', 'aac', 'OUT'] },
  { id: 'mp4-mp3', labelKey: 'ui.mediaconvert.presetMp4Mp3', out: 'mp3', mime: 'audio/mpeg', args: ['-i', 'IN', '-vn', '-c:a', 'libmp3lame', 'OUT'] },
  { id: 'wav-mp3', label: 'WAV → MP3', out: 'mp3', mime: 'audio/mpeg', args: ['-i', 'IN', '-c:a', 'libmp3lame', 'OUT'] },
  { id: 'mp3-wav', label: 'MP3 → WAV', out: 'wav', mime: 'audio/wav', args: ['-i', 'IN', '-c:a', 'pcm_s16le', 'OUT'] },
  { id: 'compress', labelKey: 'ui.mediaconvert.presetCompress', out: 'mp4', mime: 'video/mp4', args: ['-i', 'IN', '-c:v', 'libx264', '-crf', '32', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '96k', 'OUT'] },
]

const file = ref(null)
const presetId = ref('mp4-webm')
const busy = ref(false)
const progress = ref(0)
const readPct = ref(0)
const message = ref(null)
const result = ref(null)
const sizeWarn = ref(null)
const inputUrl = ref('')
const resultUrl = ref('')

function mediaKind(name, mime) {
  const m = String(mime || '').toLowerCase()
  if (m.startsWith('video/')) return 'video'
  if (m.startsWith('audio/')) return 'audio'
  const ext = (String(name || '').split('.').pop() || '').toLowerCase()
  if (['mp4', 'webm', 'mov', 'm4v', 'mkv', 'ogv', 'avi', '3gp'].includes(ext)) return 'video'
  if (['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus'].includes(ext)) return 'audio'
  return ''
}
function revokeUrl(refObj) {
  if (refObj.value) {
    try { URL.revokeObjectURL(refObj.value) } catch { /* ignore */ }
    refObj.value = ''
  }
}
const inputKind = computed(() => (file.value ? mediaKind(file.value.name, file.value.type) : ''))
const outputKind = computed(() => (result.value ? mediaKind(result.value.name, result.value.blob?.type || preset.value?.mime) : ''))

// A-5 阶段进度：加载内核 → 读取文件 → 转码
const phase = createProgress([
  { id: 'core', label: T('ui.mediaconvert.phaseCore'), weight: 2 },
  { id: 'read', label: T('ui.mediaconvert.phaseRead'), weight: 1 },
  { id: 'run', label: T('ui.mediaconvert.phaseRun'), weight: 7 },
])
const showPhase = ref(false)

const preset = computed(() => presets.find((p) => p.id === presetId.value))

onMounted(() => {
  if (mode.value === 'compress') presetId.value = 'compress'
  onProgress((p) => { progress.value = p; phase.set('run', p / 100) })
  // 内核加载阶段无进度事件，用钩子切换阶段（首次约数秒）
  setCoreLoadHook((state) => {
    if (state === 'start') phase.set('core', 0.15)
    else if (state === 'end') phase.set('core', 1)
    else phase.set('core', 0)
  })
})

function onFiles(list) {
  revokeUrl(inputUrl)
  revokeUrl(resultUrl)
  file.value = list[0] || null
  result.value = null
  message.value = null
  progress.value = 0
  readPct.value = 0
  sizeWarn.value = file.value ? guardSize(file.value) : null
  if (file.value && inputKind.value) inputUrl.value = URL.createObjectURL(file.value)
}
async function resolveInputData() {
  // 若从 ZIP 内提取媒体
  if (mode.value === 'zip' && file.value?.name?.toLowerCase().endsWith('.zip')) {
    const entries = await extract(file.value)
    const media = entries.find((e) => /\.(mp4|webm|mov|mp3|wav|m4a)$/i.test(e.name))
    if (!media) throw new Error(T('ui.mediaconvert.noMediaInZip'))
    return { data: new Uint8Array(await (await media.getBlob()).arrayBuffer()), name: 'input' }
  }
  // 大文件走分块流式读取（A-4），避免一次性大分配导致 OOM
  const data = await toUint8(file.value, (p) => {
    readPct.value = p.total ? Math.round((p.offset / p.total) * 100) : 0
    phase.set('read', p.total ? p.offset / p.total : 1)
  })
  return { data, name: 'input' }
}
async function convert() {
  if (!file.value) return
  if (sizeWarn.value && sizeWarn.value.level === 'block') {
    message.value = { type: 'err', text: sizeWarn.value.message }
    return
  }
  busy.value = true
  progress.value = 0
  readPct.value = 0
  phase.reset()
  showPhase.value = true
  revokeUrl(resultUrl)
  result.value = null
  message.value = { type: 'info', text: T('ui.mediaconvert.loading') }
  try {
    // 内核已加载时直接置满，避免阶段卡在"内核"
    phase.set('core', 1)
    const { data, name } = await resolveInputData()
    const outName = 'output.' + preset.value.out
    const args = preset.value.args.map((a) => (a === 'IN' ? name : a === 'OUT' ? outName : a))
    const blob = await convertMedia(data, name, args, outName, preset.value.mime)
    result.value = { blob, name: outName }
    if (mediaKind(outName, preset.value.mime)) resultUrl.value = URL.createObjectURL(blob)
    progress.value = 100
    phase.finish()
    message.value = { type: 'ok', text: T('ui.mediaconvert.doneMsg', { size: formatSize(blob.size) }) }
  } catch (e) {
    message.value = { type: 'err', text: T('ui.mediaconvert.failed', { msg: e.message || e }) }
  } finally {
    busy.value = false
  }
}
function download() {
  if (result.value) downloadBlob(result.value.blob, result.value.name)
}

onUnmounted(() => {
  revokeUrl(inputUrl)
  revokeUrl(resultUrl)
})

// 首页智能拖放推荐落点：自动填入暂存文件（纯内存、60s 过期）
_onMountedStaged(() => {
  const staged = consumeStagedFiles()
  if (staged && staged.length) onFiles(staged)
})
</script>

<template>
  <h1 v-if="!locked" class="page-title">{{ T('ui.mediaconvert.title') }}</h1>
  <p v-if="!locked" class="page-sub">{{ T('ui.mediaconvert.sub') }}</p>

  <HelpTip :title="T('ui.common.helpTitle')" icon="bi-steps" tone="tip">
    <div v-safe-html="T('ui.mediaconvert.help')"></div>
  </HelpTip>

  <DropZone :multiple="false" accept="video/*,audio/*,.zip" :single="T('ui.mediaconvert.dropSingle')" :hint="T('ui.mediaconvert.dropHint')" formats="MP4 / WebM / MOV / MP3 / WAV / ZIP"  :picked="file ? [file] : []" @clear="onFiles([])" @files="onFiles" />

  <div v-if="file" class="panel">
    <div class="row wrap" style="margin-top:0">
      <StatusPill v-if="busy" state="working" :label="progress ? T('ui.mediaconvert.converting', { p: progress }) : (readPct ? T('ui.mediaconvert.reading', { p: readPct }) : T('ui.mediaconvert.loading'))" />
      <StatusPill v-else-if="result" state="done" :label="T('ui.mediaconvert.doneLabel')" />
      <StatusPill v-else-if="message && message.type === 'err'" state="error" :label="message.text" />
    </div>
    <div class="row wrap">
      <div v-if="!locked" class="field">
        <label>{{ T('ui.mediaconvert.modeLabel') }}</label>
        <select v-model="mode">
          <option value="convert">{{ T('ui.mediaconvert.modeConvert') }}</option>
          <option value="compress">{{ T('ui.mediaconvert.modeCompress') }}</option>
          <option value="zip">{{ T('ui.mediaconvert.modeZip') }}</option>
        </select>
      </div>
      <div class="field" v-if="mode !== 'zip'">
        <label>{{ T('ui.mediaconvert.targetLabel') }}</label>
        <select v-model="presetId"><option v-for="p in presets" :key="p.id" :value="p.id">{{ p.labelKey ? T(p.labelKey) : p.label }}</option></select>
      </div>
      <button class="btn" :disabled="busy" @click="convert"><i class="bi bi-arrow-left-right"></i> {{ T('ui.mediaconvert.btnStart') }}</button>
    </div>
    <div class="status">{{ T('ui.mediaconvert.sourceFile') }}<b style="color:var(--txt)">{{ file.name }}</b> · {{ formatSize(file.size) }}</div>
    <div class="mc-preview">
      <div v-if="inputKind" class="mc-preview-card" data-testid="mc-input-preview">
        <div class="mc-preview-head">{{ T('ui.mediaconvert.previewInput') }}</div>
        <video v-if="inputKind === 'video'" :src="inputUrl" controls playsinline preload="metadata"></video>
        <audio v-else :src="inputUrl" controls preload="metadata"></audio>
      </div>
      <div v-else class="mc-preview-card mc-preview-empty" data-testid="mc-input-preview">
        <div class="mc-preview-head">{{ T('ui.mediaconvert.previewInput') }}</div>
        <span class="hint">{{ T('ui.mediaconvert.previewUnsupported') }}</span>
      </div>
      <div v-if="result" class="mc-preview-card" data-testid="mc-output-preview">
        <div class="mc-preview-head">{{ T('ui.mediaconvert.previewOutput') }}</div>
        <video v-if="outputKind === 'video'" :src="resultUrl" controls playsinline preload="metadata"></video>
        <audio v-else-if="outputKind === 'audio'" :src="resultUrl" controls preload="metadata"></audio>
        <span v-else class="hint">{{ T('ui.mediaconvert.previewUnsupported') }}</span>
      </div>
      <div v-else class="mc-preview-card mc-preview-empty">
        <div class="mc-preview-head">{{ T('ui.mediaconvert.previewOutput') }}</div>
        <span class="hint">{{ T('ui.mediaconvert.previewPending') }}</span>
      </div>
    </div>
    <div v-if="sizeWarn && sizeWarn.level !== 'ok'" class="msg" :class="sizeWarn.level === 'block' ? 'err' : 'info'">
      <i class="bi" :class="sizeWarn.level === 'block' ? 'bi-x-octagon' : 'bi-exclamation-triangle'"></i>
      {{ sizeWarn.message }}
    </div>
    <PhaseProgress v-if="busy && showPhase" :progress="phase" />
    <div v-else-if="progress" class="progress"><span :style="{ width: progress + '%' }"></span></div>
    <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
    <button v-if="result" class="btn green" @click="download"><i class="bi bi-download"></i> {{ T('ui.common.download') }} {{ result.name }} ({{ formatSize(result.blob.size) }})</button>
  </div>
</template>

<style scoped>
.mc-preview { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 12px 0; }
.mc-preview-card {
  min-width: 0; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px;
  background: var(--panel-2);
}
.mc-preview-head { font-size: 12px; color: var(--muted); font-weight: 600; margin-bottom: 8px; }
.mc-preview-card video, .mc-preview-card audio { width: 100%; max-height: 280px; display: block; border-radius: 8px; background: var(--bg-2); }
.mc-preview-card audio { background: transparent; }
.mc-preview-empty { display: flex; flex-direction: column; justify-content: center; min-height: 96px; }
@media (max-width: 899px) { .mc-preview { grid-template-columns: 1fr; } }
</style>
