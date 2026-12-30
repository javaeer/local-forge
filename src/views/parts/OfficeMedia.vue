<script setup>
import { ref } from 'vue'
import DropZone from '../../components/DropZone.vue'
import StatusPill from '../../components/StatusPill.vue'
import NextSteps from '../../components/NextSteps.vue'
import { extractOfficeMedia, packOfficeMedia } from '../../lib/office.js'
import { formatSize, downloadBlob } from '../../utils.js'
import { T } from '../../lib/i18n.dev.js'
defineProps({ locked: { type: Boolean, default: false }, preset: { type: String, default: '' } })

const file = ref(null)
const files = ref([])
const skipped = ref([])
const busy = ref(false)
const message = ref(null)
const result = ref(null)

function errText(e) {
  const code = e && e.code
  if (code === 'officeTooLarge') return T('ui.office.errTooLarge')
  if (code === 'officeBadZip') return T('ui.office.errBadZip')
  return (e && e.message) || String(e)
}

async function onFiles(list) {
  file.value = list[0] || null
  files.value = []
  skipped.value = []
  result.value = null
  message.value = null
  if (!file.value) return
  busy.value = true
  message.value = { type: 'info', text: T('ui.office.extracting') }
  try {
    const out = extractOfficeMedia(new Uint8Array(await file.value.arrayBuffer()))
    files.value = out.files
    skipped.value = out.skipped
    message.value = out.files.length
      ? { type: 'ok', text: T('ui.office.mediaFound', { n: out.files.length }) }
      : { type: 'warn', text: T('ui.office.mediaEmpty') }
  } catch (e) {
    message.value = { type: 'err', text: T('ui.office.failed', { msg: errText(e) }) }
  } finally {
    busy.value = false
  }
}

function downloadOne(f) {
  downloadBlob(new Blob([f.bytes], { type: 'application/octet-stream' }), f.name)
}
function downloadZip() {
  if (!files.value.length) return
  const bytes = packOfficeMedia(files.value)
  const base = (file.value?.name || 'office').replace(/\.[^.]+$/, '')
  const name = `${base}-media.zip`
  result.value = { blob: new Blob([bytes], { type: 'application/zip' }), name, size: bytes.length }
  downloadBlob(result.value.blob, name)
}
</script>

<template>
  <h1 v-if="!locked" class="page-title">{{ T('ui.office.mediaTitle') }}</h1>
  <p v-if="!locked" class="page-sub">{{ T('ui.office.mediaSub') }}</p>

  <button type="button" class="param-summary">
    <i class="bi bi-sliders"></i><span>{{ T('ui.office.typeLabel') }}：</span><b>{{ file ? file.name : T('shell.emptyPick') }}</b>
  </button>

  <div class="a-grid">
    <div class="panel">
      <DropZone :multiple="false" accept=".docx,.xlsx,.pptx" :single="T('ui.office.single')" :hint="T('ui.office.dropHint')" formats="DOCX / XLSX / PPTX"  :picked="file ? [file] : []" @clear="onFiles([])" @files="onFiles" />
      <div v-if="!file" class="empty-state"><i class="bi bi-images"></i>{{ T('shell.emptyPick') }}</div>
      <ul v-if="files.length" class="files" data-testid="office-media-list">
        <li v-for="f in files" :key="f.name">
          <i class="bi bi-image"></i><span class="name">{{ f.name }}</span><span class="size">{{ formatSize(f.bytes.length) }}</span>
          <button class="btn ghost" style="padding:4px 9px" @click="downloadOne(f)"><i class="bi bi-download"></i></button>
        </li>
      </ul>
      <p v-if="skipped.length" class="hint">{{ T('ui.office.mediaSkipped', { n: skipped.length }) }}</p>
      <div v-if="result" class="msg ok">{{ T('ui.office.mediaPacked', { name: result.name, size: formatSize(result.size) }) }}</div>
      <NextSteps v-if="result" from="/office-media" :files="[result]" />
    </div>
    <div class="panel a-params">
      <h3 class="sec-title"><i class="bi bi-images"></i> {{ T('shell.paramTitle') }}</h3>
      <p class="hint">{{ file ? file.name + ' · ' + formatSize(file.size) : T('shell.emptyPick') }}</p>
      <p class="hint">{{ T('ui.office.mediaTip') }}</p>
      <button class="btn a-submit" data-testid="office-pack" :disabled="busy || !files.length" @click="downloadZip"><i class="bi bi-file-earmark-zip"></i> {{ T('ui.office.packZip', { n: files.length }) }}</button>
    </div>
  </div>
  <div class="sticky-action">
    <button class="btn" :disabled="busy || !files.length" @click="downloadZip"><i class="bi bi-file-earmark-zip"></i> {{ T('ui.office.packZip', { n: files.length }) }}</button>
  </div>
  <div class="row wrap" style="margin:10px 0 0">
    <StatusPill v-if="busy" state="working" :label="T('ui.office.extracting')" />
    <StatusPill v-else-if="files.length" state="done" :label="T('ui.office.mediaFound', { n: files.length })" />
    <StatusPill v-else-if="message && message.type === 'err'" state="error" :label="message.text" />
  </div>
  <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
</template>

<style scoped>
.sec-title { font-size: 14px; margin: 0 0 12px; display: flex; align-items: center; gap: 7px; }
</style>
