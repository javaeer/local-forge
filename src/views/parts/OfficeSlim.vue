<script setup>
import { ref } from 'vue'
import DropZone from '../../components/DropZone.vue'
import StatusPill from '../../components/StatusPill.vue'
import NextSteps from '../../components/NextSteps.vue'
import { slimOfficeMedia } from '../../lib/office-slim.js'
import { formatSize, downloadBlob } from '../../utils.js'
import { T } from '../../lib/i18n.dev.js'

const file = ref(null)
const quality = ref(0.8)
const busy = ref(false)
const message = ref(null)
const result = ref(null)

function errText(e) {
  const code = e && e.code
  if (code === 'officeTooLarge') return T('ui.office.errTooLarge')
  if (code === 'officeBadZip') return T('ui.office.errBadZip')
  return (e && e.message) || String(e)
}

function onFiles(list) {
  file.value = list[0] || null
  result.value = null
  message.value = null
}

async function slim() {
  if (!file.value || busy.value) return
  busy.value = true
  result.value = null
  message.value = { type: 'info', text: T('ui.office.slimWorking') }
  try {
    const out = await slimOfficeMedia(file.value, { quality: Number(quality.value) })
    if (!out.blob) {
      result.value = { changed: [], skipped: out.skipped, blob: null, savedBytes: 0 }
      message.value = { type: 'warn', text: T('ui.office.slimNoImage') }
      return
    }
    result.value = {
      blob: out.blob, name: out.name, changed: out.changed,
      skipped: out.skipped, savedBytes: out.savedBytes,
    }
    message.value = { type: 'ok', text: T('ui.office.slimDone', { name: out.name, size: formatSize(out.blob.size) }) }
  } catch (e) {
    message.value = { type: 'err', text: T('ui.office.slimFailed', { msg: errText(e) }) }
  } finally {
    busy.value = false
  }
}

function download() {
  if (result.value && result.value.blob) downloadBlob(result.value.blob, result.value.name)
}
</script>

<template>
  <h1 class="page-title">{{ T('ui.office.slimTitle') }}</h1>
  <p class="page-sub">{{ T('ui.office.slimSub') }}</p>

  <button type="button" class="param-summary">
    <i class="bi bi-sliders"></i><span>{{ T('ui.office.typeLabel') }}：</span><b>{{ file ? file.name : T('shell.emptyPick') }}</b>
  </button>

  <div class="a-grid">
    <div class="panel">
      <DropZone :multiple="false" accept=".docx,.xlsx,.pptx" :single="T('ui.office.single')" :hint="T('ui.office.dropHint')" formats="DOCX / XLSX / PPTX" :picked="file ? [file] : []" @clear="onFiles([])" @files="onFiles" />
      <div v-if="!file" class="empty-state"><i class="bi bi-image"></i>{{ T('shell.emptyPick') }}</div>
      <div v-if="result && result.changed.length" data-testid="office-slim-list">
        <p class="hint">{{ T('ui.office.slimListTitle') }}</p>
        <ul class="files">
          <li v-for="c in result.changed" :key="c.name">
            <i class="bi bi-image"></i>
            <span class="name">{{ c.name.replace(/^.*\//, '') }}</span>
            <span class="size">{{ formatSize(c.before) }} → {{ formatSize(c.after) }}</span>
          </li>
        </ul>
        <p class="hint" data-testid="office-slim-saved">{{ T('ui.office.slimSaved', { size: formatSize(result.savedBytes), n: result.changed.length }) }}</p>
      </div>
      <p v-if="result && result.skipped && result.skipped.length" class="hint">{{ T('ui.office.slimSkipped', { n: result.skipped.length }) }}</p>
      <button v-if="result && result.blob" class="btn green" data-testid="office-slim-download" @click="download"><i class="bi bi-download"></i> {{ T('ui.office.download') }} {{ result.name }}</button>
      <NextSteps v-if="result && result.blob" from="/office" :files="[result]" />
    </div>
    <div class="panel a-params">
      <h3 class="sec-title"><i class="bi bi-image"></i> {{ T('shell.paramTitle') }}</h3>
      <p class="hint">{{ file ? file.name + ' · ' + formatSize(file.size) : T('shell.emptyPick') }}</p>
      <div class="field">
        <label>{{ T('ui.office.slimQuality', { n: Math.round(quality * 100) }) }}</label>
        <input type="range" min="0.6" max="0.9" step="0.05" v-model.number="quality" :disabled="busy" />
      </div>
      <p class="hint">{{ T('ui.office.slimTip') }}</p>
      <button class="btn a-submit" data-testid="office-slim-run" :disabled="busy || !file" @click="slim"><i class="bi bi-image"></i> {{ T('ui.office.slimBtn') }}</button>
    </div>
  </div>
  <div class="sticky-action">
    <button class="btn" :disabled="busy || !file" @click="slim"><i class="bi bi-image"></i> {{ T('ui.office.slimBtn') }}</button>
  </div>
  <div class="row wrap" style="margin:10px 0 0">
    <StatusPill v-if="busy" state="working" :label="T('ui.office.slimWorking')" />
    <StatusPill v-else-if="result && result.blob" state="done" :label="T('ui.office.donePill')" />
    <StatusPill v-else-if="message && message.type === 'err'" state="error" :label="message.text" />
  </div>
  <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
</template>

<style scoped>
.sec-title { font-size: 14px; margin: 0 0 12px; display: flex; align-items: center; gap: 7px; }
</style>
