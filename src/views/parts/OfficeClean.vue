<script setup>
import { ref } from 'vue'
import DropZone from '../../components/DropZone.vue'
import StatusPill from '../../components/StatusPill.vue'
import NextSteps from '../../components/NextSteps.vue'
import { inspectOffice, cleanOfficeZip, stripOfficeComments } from '../../lib/office.js'
import { formatSize, downloadBlob } from '../../utils.js'
import { T } from '../../lib/i18n.dev.js'
defineProps({ locked: { type: Boolean, default: false }, preset: { type: String, default: '' } })

const file = ref(null)
const info = ref(null)
const busy = ref(false)
const message = ref(null)
const result = ref(null)
const cmBusy = ref(false)
const cmMessage = ref(null)
const cmResult = ref(null)

function errText(e) {
  const code = e && e.code
  if (code === 'officeTooLarge') return T('ui.office.errTooLarge')
  if (code === 'officeBadZip') return T('ui.office.errBadZip')
  return (e && e.message) || String(e)
}
function kindLabel(kind) {
  if (kind === 'docx') return T('ui.office.kindDocx')
  if (kind === 'xlsx') return T('ui.office.kindXlsx')
  if (kind === 'pptx') return T('ui.office.kindPptx')
  return T('ui.office.kindUnknown')
}
const metaRows = (m) => [
  ['lblTitle', m.title], ['lblCreator', m.creator], ['lblLastBy', m.lastModifiedBy],
  ['lblCompany', m.company], ['lblManager', m.manager], ['lblTemplate', m.template],
  ['lblSubject', m.subject], ['lblKeywords', m.keywords], ['lblDescription', m.description],
  ['lblCustom', m.customCount ? String(m.customCount) : ''],
].filter(([, v]) => v)

async function onFiles(list) {
  file.value = list[0] || null
  info.value = null
  result.value = null
  message.value = null
  cmMessage.value = null
  cmResult.value = null
  if (!file.value) return
  try {
    info.value = inspectOffice(new Uint8Array(await file.value.arrayBuffer()))
  } catch (e) {
    message.value = { type: 'err', text: T('ui.office.failed', { msg: errText(e) }) }
  }
}

async function clean() {
  if (!file.value) return
  busy.value = true
  message.value = { type: 'info', text: T('ui.office.cleaning') }
  try {
    const { bytes } = cleanOfficeZip(new Uint8Array(await file.value.arrayBuffer()))
    const ext = (file.value.name.split('.').pop() || 'docx').toLowerCase()
    const base = file.value.name.replace(/\.[^.]+$/, '')
    const name = `${base}-clean.${ext}`
    result.value = { blob: new Blob([bytes], { type: 'application/octet-stream' }), name }
    message.value = { type: 'ok', text: T('ui.office.cleaned', { name, size: formatSize(bytes.length) }) }
  } catch (e) {
    message.value = { type: 'err', text: T('ui.office.cleanFailed', { msg: errText(e) }) }
  } finally {
    busy.value = false
  }
}
function download() {
  if (result.value) downloadBlob(result.value.blob, result.value.name)
}

async function stripComments() {
  if (!file.value) return
  cmBusy.value = true
  cmResult.value = null
  cmMessage.value = { type: 'info', text: T('ui.office.commentsWorking') }
  try {
    const res = stripOfficeComments(new Uint8Array(await file.value.arrayBuffer()))
    if (res.kind !== 'docx') {
      cmMessage.value = { type: 'info', text: T('ui.office.commentsUnsupported') }
    } else if (res.unchanged) {
      cmMessage.value = { type: 'ok', text: T('ui.office.commentsNone') }
    } else {
      const base = file.value.name.replace(/\.[^.]+$/, '')
      const name = `${base}-nocomment.docx`
      cmResult.value = { blob: new Blob([res.bytes], { type: 'application/octet-stream' }), name }
      cmMessage.value = { type: 'ok', text: T('ui.office.commentsRemoved', { n: res.removed.comments, m: res.removed.parts.length }) }
    }
  } catch (e) {
    cmMessage.value = { type: 'err', text: T('ui.office.commentsFailed', { msg: errText(e) }) }
  } finally {
    cmBusy.value = false
  }
}
function downloadCm() {
  if (cmResult.value) downloadBlob(cmResult.value.blob, cmResult.value.name)
}
</script>

<template>
  <h1 v-if="!locked" class="page-title">{{ T('ui.office.cleanTitle') }}</h1>
  <p v-if="!locked" class="page-sub">{{ T('ui.office.cleanSub') }}</p>

  <button type="button" class="param-summary">
    <i class="bi bi-sliders"></i><span>{{ T('ui.office.typeLabel') }}：</span><b>{{ info ? kindLabel(info.kind) : (file ? file.name : T('shell.emptyPick')) }}</b>
  </button>

  <div class="a-grid">
    <div class="panel">
      <DropZone :multiple="false" accept=".docx,.xlsx,.pptx" :single="T('ui.office.single')" :hint="T('ui.office.dropHint')" formats="DOCX / XLSX / PPTX"  :picked="file ? [file] : []" @clear="onFiles([])" @files="onFiles" />
      <div v-if="!file" class="empty-state"><i class="bi bi-file-earmark-word"></i>{{ T('shell.emptyPick') }}</div>
      <div v-if="info" data-testid="office-meta-list">
        <p class="hint">{{ T('ui.office.entriesCount', { n: info.entries }) }} · {{ kindLabel(info.kind) }}</p>
        <p class="hint">{{ T('ui.office.cleanMetaList') }}</p>
        <ul class="files">
          <li v-for="row in metaRows(info.meta)" :key="row[0]">
            <i class="bi bi-tag"></i><span class="name">{{ T('ui.office.' + row[0]) }}：{{ row[1] }}</span>
          </li>
        </ul>
        <p v-if="!metaRows(info.meta).length" class="hint">{{ T('ui.office.cleanNone') }}</p>
      </div>
      <div v-if="result" class="msg ok">{{ T('ui.office.cleaned', { name: result.name, size: formatSize(result.blob.size) }) }}</div>
      <button v-if="result" class="btn green" data-testid="office-download" @click="download"><i class="bi bi-download"></i> {{ T('ui.office.download') }} {{ result.name }}</button>
      <NextSteps v-if="result" from="/office-clean" :files="[result]" />
    </div>
    <div class="panel a-params">
      <h3 class="sec-title"><i class="bi bi-shield-slash"></i> {{ T('shell.paramTitle') }}</h3>
      <p class="hint">{{ file ? file.name + ' · ' + formatSize(file.size) : T('shell.emptyPick') }}</p>
      <p class="hint">{{ T('ui.office.cleanTip') }}</p>
      <button class="btn a-submit" data-testid="office-clean" :disabled="busy || !file" @click="clean"><i class="bi bi-shield-slash"></i> {{ T('ui.office.cleanBtn') }}</button>
      <div class="act-block" data-testid="office-comments-block">
        <h4 class="sec-sub"><i class="bi bi-chat-dots"></i> {{ T('ui.office.commentsTitle') }}</h4>
        <p class="hint">{{ T('ui.office.commentsTip') }}</p>
        <button class="btn" data-testid="office-comments-btn" :disabled="cmBusy || !file" @click="stripComments"><i class="bi bi-chat-dots"></i> {{ T('ui.office.commentsBtn') }}</button>
        <div v-if="cmMessage" class="msg" :class="cmMessage.type" data-testid="office-comments-msg">{{ cmMessage.text }}</div>
        <button v-if="cmResult" class="btn green" data-testid="office-comments-download" @click="downloadCm"><i class="bi bi-download"></i> {{ T('ui.office.download') }} {{ cmResult.name }}</button>
      </div>
    </div>
  </div>
  <div class="sticky-action">
    <button class="btn" :disabled="busy || !file" @click="clean"><i class="bi bi-shield-slash"></i> {{ T('ui.office.cleanBtn') }}</button>
  </div>
  <div class="row wrap" style="margin:10px 0 0">
    <StatusPill v-if="busy" state="working" :label="T('ui.office.cleaning')" />
    <StatusPill v-else-if="result" state="done" :label="T('ui.office.donePill')" />
    <StatusPill v-else-if="message && message.type === 'err'" state="error" :label="message.text" />
  </div>
  <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
</template>

<style scoped>
.sec-title { font-size: 14px; margin: 0 0 12px; display: flex; align-items: center; gap: 7px; }
.act-block { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--line); }
.sec-sub { font-size: 13.5px; margin: 0 0 8px; display: flex; align-items: center; gap: 7px; }
.act-block .btn { margin-right: 6px; }
.act-block .msg { margin-top: 8px; }
</style>
