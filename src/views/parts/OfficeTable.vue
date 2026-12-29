<script setup>
import { ref, computed } from 'vue'
import DropZone from '../../components/DropZone.vue'
import StatusPill from '../../components/StatusPill.vue'
import NextSteps from '../../components/NextSteps.vue'
import { parseXlsx, parseDelimited, toDelimited, rowsToJson, jsonToRows } from '../../lib/table.js'
import { formatSize, downloadBlob } from '../../utils.js'
import { copyText } from '../../lib/clipboard.js'
import { T } from '../../lib/i18n.dev.js'

const file = ref(null)
const sheets = ref([])       // [{ name, rows, truncated }]
const sheetIdx = ref(0)
const target = ref('json')   // csv | tsv | json
const busy = ref(false)
const message = ref(null)
const result = ref(null)
const sourceKind = ref('')   // xlsx | csv | tsv | json

const sheet = computed(() => sheets.value[sheetIdx.value] || { name: '', rows: [] })
const preview = computed(() => (sheet.value.rows || []).slice(0, 8))
const rowCount = computed(() => (sheet.value.rows || []).length)

function errText(e) {
  const code = e && e.code
  if (code === 'tableTooLarge') return T('ui.office.tableErrTooBig')
  if (code === 'tableUnsupported') return T('ui.office.tableErrUnsupported')
  return (e && e.message) || String(e)
}

async function onFiles(list) {
  file.value = list[0] || null
  sheets.value = []
  sheetIdx.value = 0
  result.value = null
  message.value = null
  sourceKind.value = ''
  if (!file.value) return
  busy.value = true
  message.value = { type: 'info', text: T('ui.office.tableWorking') }
  try {
    const name = file.value.name.toLowerCase()
    const ext = name.split('.').pop()
    if (ext === 'xlsx') {
      const out = parseXlsx(new Uint8Array(await file.value.arrayBuffer()))
      sheets.value = out.sheets
      sourceKind.value = 'xlsx'
      target.value = 'json'
    } else if (ext === 'csv' || ext === 'tsv') {
      const text = await file.value.text()
      sheets.value = [{ name: file.value.name.replace(/\.[^.]+$/, ''), rows: parseDelimited(text), truncated: false }]
      sourceKind.value = ext
      target.value = 'json'
    } else if (ext === 'json') {
      const text = await file.value.text()
      sheets.value = [{ name: file.value.name.replace(/\.[^.]+$/, ''), rows: jsonToRows(text), truncated: false }]
      sourceKind.value = 'json'
      target.value = 'csv'
    } else {
      // .xls 二进制与其他格式：明确拒绝，不尝试猜测
      const e = new Error('unsupported')
      e.code = 'tableUnsupported'
      throw e
    }
    const truncated = sheets.value.some((s) => s.truncated)
    const total = sheets.value.reduce((n, s) => n + s.rows.length, 0)
    message.value = truncated
      ? { type: 'warn', text: T('ui.office.tableTruncated', { n: total }) }
      : { type: 'ok', text: T('ui.office.tableParsed', { n: total }) }
  } catch (e) {
    sheets.value = []
    result.value = null
    message.value = { type: 'err', text: errText(e) }
  } finally {
    busy.value = false
  }
}

function outputPayload() {
  const base = file.value ? file.value.name.replace(/\.[^.]+$/, '') : 'table'
  if (target.value === 'json') {
    const text = rowsToJson(sheet.value.rows || [])
    return { blob: new Blob([text], { type: 'application/json;charset=utf-8' }), name: `${base}.json`, text }
  }
  const delim = target.value === 'tsv' ? '\t' : ','
  const text = toDelimited(sheet.value.rows || [], delim)
  const mime = target.value === 'tsv' ? 'text/tab-separated-values;charset=utf-8' : 'text/csv;charset=utf-8'
  return { blob: new Blob([text], { type: mime }), name: `${base}.${target.value}`, text }
}

function download() {
  if (!sheets.value.length) return
  const p = outputPayload()
  result.value = { blob: p.blob, name: p.name }
  downloadBlob(p.blob, p.name)
}

async function copyResult() {
  if (!sheets.value.length) return
  const p = outputPayload()
  await copyText(p.text, { toast: false })
  message.value = { type: 'ok', text: T('ui.office.tableCopied') }
  result.value = { blob: p.blob, name: p.name }
}
</script>

<template>
  <h1 class="page-title">{{ T('ui.office.tableTitle') }}</h1>
  <p class="page-sub">{{ T('ui.office.tableSub') }}</p>

  <button type="button" class="param-summary">
    <i class="bi bi-sliders"></i><span>{{ T('ui.office.typeLabel') }}：</span><b>{{ file ? file.name : T('shell.emptyPick') }}</b>
  </button>

  <div class="a-grid">
    <div class="panel">
      <DropZone :multiple="false" accept=".xlsx,.csv,.tsv,.json" :single="T('ui.office.single')" :hint="T('ui.office.dropHint')" formats="XLSX / CSV / TSV / JSON" :picked="file ? [file] : []" @clear="onFiles([])" @files="onFiles" />
      <div v-if="!file" class="empty-state"><i class="bi bi-table"></i>{{ T('shell.emptyPick') }}</div>

      <div v-if="sheets.length" data-testid="office-table-meta">
        <p class="hint">{{ T('ui.office.tableRows', { n: rowCount }) }} · {{ formatSize(file ? file.size : 0) }}</p>
        <div v-if="sheets.length > 1" class="field">
          <label>{{ T('ui.office.tableSheet') }}</label>
          <select v-model.number="sheetIdx" :disabled="busy">
            <option v-for="(s, i) in sheets" :key="s.name + i" :value="i">{{ s.name }}</option>
          </select>
        </div>
        <p class="hint">{{ T('ui.office.tablePreview') }}</p>
        <div class="tbl-wrap" data-testid="office-table-preview">
          <table class="tbl">
            <tbody>
              <tr v-for="(r, ri) in preview" :key="ri">
                <td v-for="(c, ci) in r" :key="ci" :class="{ 'row-head': ri === 0 }">{{ c }}</td>
                <td v-if="!r.length" class="muted-cell">—</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="row wrap" style="margin-top:10px; gap:8px">
          <button class="btn green" data-testid="office-table-download" :disabled="busy || !rowCount" @click="download"><i class="bi bi-download"></i> {{ T('ui.office.tableDownload') }}</button>
          <button class="btn ghost" data-testid="office-table-copy" :disabled="busy || !rowCount" @click="copyResult"><i class="bi bi-clipboard"></i> {{ T('ui.office.tableCopyJson') }}</button>
        </div>
      </div>
      <p v-if="sheets.length && !preview.length" class="hint">{{ T('ui.office.tableEmpty') }}</p>
      <NextSteps v-if="result" from="/office" :files="[result]" />
    </div>
    <div class="panel a-params">
      <h3 class="sec-title"><i class="bi bi-table"></i> {{ T('shell.paramTitle') }}</h3>
      <p class="hint">{{ file ? file.name + ' · ' + formatSize(file.size) : T('shell.emptyPick') }}</p>
      <div class="field">
        <label>{{ T('ui.office.tableTarget') }}</label>
        <select v-model="target" data-testid="office-table-target" :disabled="busy || !sheets.length">
          <option value="json">{{ T('ui.office.tableToJson') }}</option>
          <option value="csv">{{ T('ui.office.tableToCsv') }}</option>
          <option value="tsv">{{ T('ui.office.tableToTsv') }}</option>
        </select>
      </div>
      <p class="hint">{{ T('ui.office.tableTip') }}</p>
      <button class="btn a-submit" data-testid="office-table-run" :disabled="busy || !sheets.length || !rowCount" @click="download"><i class="bi bi-download"></i> {{ T('ui.office.tableDownload') }}</button>
    </div>
  </div>
  <div class="sticky-action">
    <button class="btn" :disabled="busy || !sheets.length || !rowCount" @click="download"><i class="bi bi-download"></i> {{ T('ui.office.tableDownload') }}</button>
  </div>
  <div class="row wrap" style="margin:10px 0 0">
    <StatusPill v-if="busy" state="working" :label="T('ui.office.tableWorking')" />
    <StatusPill v-else-if="result" state="done" :label="T('ui.office.donePill')" />
    <StatusPill v-else-if="message && message.type === 'err'" state="error" :label="message.text" />
  </div>
  <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
</template>

<style scoped>
.sec-title { font-size: 14px; margin: 0 0 12px; display: flex; align-items: center; gap: 7px; }
.tbl-wrap { overflow-x: auto; margin-top: 8px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel-solid); }
.tbl { border-collapse: collapse; width: 100%; font-size: 12.5px; }
.tbl td { padding: 6px 10px; border-bottom: 1px solid var(--line); text-align: left; white-space: nowrap; max-width: 240px; overflow: hidden; text-overflow: ellipsis; }
.tbl tr:last-child td { border-bottom: 0; }
.tbl td.row-head { color: var(--muted); font-weight: 600; background: var(--panel-2); }
.tbl td.muted-cell { color: var(--faint); }
</style>
