<script setup>
import { ref, reactive, computed, nextTick } from 'vue'
import DropZone from '../components/DropZone.vue'
import StatusPill from '../components/StatusPill.vue'
import { redactPdf } from '../lib/pdfredact.js'
import { downloadBlob, basename } from '../utils.js'
import { T } from '../lib/i18n.dev.js'

const busy = ref(false)
const state = ref('idle')
const progress = ref(0)
const message = ref(null)
function setMsg(t, text) { message.value = { type: t, text } }

async function openPdfForPreview(file) {
  const { pdfjs, ensurePdfWorker } = await import('../lib/pdfworker.js')
  await ensurePdfWorker()
  const data = new Uint8Array(await file.arrayBuffer())
  return pdfjs.getDocument({ data, isEvalSupported: false }).promise
}

/* ---------------- M4/B4：PDF 永久涂黑（页面级光栅重建） ---------------- */
const redactFile = ref(null)
const redactPage = ref(0)
const redactPageCount = ref(0)
const redactMarks = reactive({})
const redactCanvasEl = ref(null)
const rdDraft = ref(null)
let redactDoc = null

const currentMarks = computed(() => redactMarks[redactPage.value] || [])
const redactTotalMarks = computed(() => Object.values(redactMarks).reduce((n, l) => n + (l ? l.length : 0), 0))

function rectStyle(r) {
  return { left: (r.x * 100) + '%', top: (r.y * 100) + '%', width: (r.w * 100) + '%', height: (r.h * 100) + '%' }
}

function clearRedactMarks() {
  for (const k of Object.keys(redactMarks)) delete redactMarks[k]
}

async function onRedactFile(fs) {
  const f = (fs && fs[0]) || null
  redactFile.value = f
  clearRedactMarks()
  rdDraft.value = null
  redactPage.value = 0
  redactPageCount.value = 0
  message.value = null
  if (redactDoc && redactDoc.destroy) { redactDoc.destroy(); redactDoc = null }
  if (!f) return
  try {
    redactDoc = await openPdfForPreview(f)
    redactPageCount.value = redactDoc.numPages
    await nextTick()
    await renderRedactPage()
  } catch (e) {
    setMsg('err', T('ui.pdfpro.errRead', { msg: e.message }))
  }
}

async function renderRedactPage() {
  if (!redactDoc) return
  const page = await redactDoc.getPage(redactPage.value + 1)
  const vp1 = page.getViewport({ scale: 1 })
  const scale = Math.max(0.3, Math.min(2, 520 / vp1.width))
  const viewport = page.getViewport({ scale })
  await nextTick()
  const canvas = redactCanvasEl.value
  if (!canvas) return
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'rgb(255,255,255)'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvasContext: ctx, viewport }).promise
}

function goRedactPage(d) {
  const next = Math.min(redactPageCount.value - 1, Math.max(0, redactPage.value + d))
  if (next === redactPage.value) return
  redactPage.value = next
  renderRedactPage()
}

function removeRedactRect(i) {
  const list = (redactMarks[redactPage.value] || []).slice()
  list.splice(i, 1)
  redactMarks[redactPage.value] = list
}

function clearRedactPage() {
  redactMarks[redactPage.value] = []
  rdDraft.value = null
}

function rdPointerDown(e) {
  if (!redactFile.value) return
  const box = e.currentTarget.getBoundingClientRect()
  if (!box.width || !box.height) return
  e.preventDefault()
  const clamp = (v) => Math.min(1, Math.max(0, v))
  const sx = clamp((e.clientX - box.left) / box.width)
  const sy = clamp((e.clientY - box.top) / box.height)
  const move = (ev) => {
    const nx = clamp((ev.clientX - box.left) / box.width)
    const ny = clamp((ev.clientY - box.top) / box.height)
    rdDraft.value = { x: Math.min(sx, nx), y: Math.min(sy, ny), w: Math.abs(nx - sx), h: Math.abs(ny - sy) }
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    const d = rdDraft.value
    if (d && d.w > 0.004 && d.h > 0.004) {
      redactMarks[redactPage.value] = [...(redactMarks[redactPage.value] || []), d]
    }
    rdDraft.value = null
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

async function runRedact() {
  if (!redactFile.value) { setMsg('err', T('ui.pdfpro.errSelectPdf')); return }
  if (!redactTotalMarks.value) { setMsg('err', T('ui.pdfpro.redactNoMarks')); return }
  busy.value = true; state.value = 'working'; progress.value = 0
  setMsg('info', T('ui.pdfpro.runRedacting'))
  try {
    const marks = {}
    for (const [k, list] of Object.entries(redactMarks)) {
      if (list && list.length) marks[k] = list.map((r) => ({ ...r }))
    }
    const res = await redactPdf(redactFile.value, { marks, onprogress: (p) => (progress.value = p) })
    downloadBlob(new Blob([res.bytes], { type: 'application/pdf' }), `${basename(redactFile.value.name).replace(/\.pdf$/i, '')}-redacted.pdf`)
    state.value = 'done'
    setMsg('ok', T('ui.pdfpro.okRedacted', { n: res.redactedPages, m: res.pages }))
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.pdfpro.errRedact', { msg: e.message }))
  } finally { busy.value = false }
}

</script>

<template>
  <h1 class="page-title">{{ T('ui.pdfpro.redactTitle') }}</h1>
  <p class="page-sub">{{ T('ui.pdfpro.redactSub') }}</p>

  <div class="panel">
    <DropZone :multiple="false" accept=".pdf" single="PDF" :hint="T('ui.pdfpro.dropPdfHint')" :picked="redactFile ? [redactFile] : []" @clear="onRedactFile([])" @files="onRedactFile" />
    <p class="msg warn redact-warn" data-testid="redact-warn"><i class="bi bi-exclamation-triangle"></i> {{ T('ui.pdfpro.redactWarn') }}</p>
    <template v-if="redactFile">
      <div class="row wrap rd-bar">
        <button class="btn ghost" data-testid="redact-prev" :disabled="redactPage <= 0" @click="goRedactPage(-1)"><i class="bi bi-chevron-left"></i></button>
        <span class="rd-page" data-testid="redact-page">{{ T('ui.pdfpro.redactPageOf', { n: redactPage + 1, m: redactPageCount || 1 }) }}</span>
        <button class="btn ghost" data-testid="redact-next" :disabled="redactPage >= (redactPageCount || 1) - 1" @click="goRedactPage(1)"><i class="bi bi-chevron-right"></i></button>
        <button class="btn ghost" data-testid="redact-clear" :disabled="!currentMarks.length" @click="clearRedactPage"><i class="bi bi-eraser"></i> {{ T('ui.pdfpro.redactClearPage') }}</button>
        <span class="hint rd-count" data-testid="redact-count">{{ T('ui.pdfpro.redactMarksN', { n: currentMarks.length }) }}</span>
      </div>
      <div class="rd-stage" data-testid="redact-stage" @pointerdown="rdPointerDown">
        <canvas ref="redactCanvasEl"></canvas>
        <div v-for="(r, i) in currentMarks" :key="i" class="rd-rect" data-testid="redact-rect" :style="rectStyle(r)" :title="T('ui.pdfpro.redactRemoveTip')" @pointerdown.stop="removeRedactRect(i)"></div>
        <div v-if="rdDraft" class="rd-rect draft" :style="rectStyle(rdDraft)"></div>
      </div>
      <p class="hint">{{ T('ui.pdfpro.redactHint') }}</p>
      <div class="row wrap" style="margin-top:12px">
        <button class="btn" data-testid="pdf-redact-run" :disabled="busy || !redactTotalMarks" @click="runRedact"><i class="bi bi-eye-slash"></i> {{ T('ui.pdfpro.btnRedact') }}</button>
        <StatusPill :state="state" :label="state === 'working' ? T('ui.pdfpro.stWorking', { n: progress }) : state === 'done' ? T('ui.pdfpro.stDone') : T('ui.pdfpro.stIdle')" />
      </div>
      <div v-if="state === 'working'" class="progress"><span :style="{ width: progress + '%' }"></span></div>
    </template>
  </div>

  <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
</template>

<style scoped>
.redact-warn { margin-top: 10px; }
.rd-bar { align-items: center; gap: 8px; margin-top: 6px; }
.rd-page { font-size: 13px; color: var(--txt); }
.rd-count { margin-left: auto; }
.rd-stage { position: relative; display: inline-block; max-width: 100%; margin-top: 8px; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--panel-2); touch-action: none; cursor: crosshair; user-select: none; max-width: 520px; }
.rd-stage canvas { display: block; max-width: 100%; height: auto; }
.rd-rect { position: absolute; background: rgb(0, 0, 0); opacity: .85; cursor: pointer; }
.rd-rect.draft { opacity: .5; pointer-events: none; border: 1px dashed var(--accent); }
</style>
