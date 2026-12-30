<script setup>
import { ref, reactive, computed, nextTick } from 'vue'
import DropZone from '../components/DropZone.vue'
import StatusPill from '../components/StatusPill.vue'
import { placeSignature } from '../lib/pdfsign.js'
import { downloadBlob, basename } from '../utils.js'
import { T } from '../lib/i18n.dev.js'

const busy = ref(false)
const state = ref('idle')
const progress = ref(0)
const message = ref(null)
function setMsg(t, text) { message.value = { type: t, text } }

/* ---------------- M4/B3：PDF 签名（图片叠加） ---------------- */
const signFile = ref(null)
const sigFile = ref(null)
const sigPreviewUrl = ref('')
const sigAspect = ref(3)
const sigPageMode = ref('last')
const sigPageNo = ref(1)
const sigPageCount = ref(0)
const sigRect = reactive({ x: 0.62, y: 0.78, w: 0.26 })
const signDims = reactive({ w: 0, h: 0 })
const signCanvasEl = ref(null)
let signDoc = null

const sigRectPct = computed({
  get: () => Math.round(sigRect.w * 100),
  set: (v) => { sigRect.w = Math.min(0.7, Math.max(0.08, (Number(v) || 26) / 100)) },
})
const sigHeightNorm = computed(() => {
  const pageAspect = (signDims.w || 1) / (signDims.h || 1)
  return Math.min(0.9, (sigRect.w * pageAspect) / Math.max(0.05, sigAspect.value))
})
const sigStyle = computed(() => ({
  left: (sigRect.x * 100) + '%',
  top: (sigRect.y * 100) + '%',
  width: (sigRect.w * 100) + '%',
  height: (sigHeightNorm.value * 100) + '%',
}))

function onSigFiles(fs) {
  const f = (fs && fs[0]) || null
  if (sigPreviewUrl.value) URL.revokeObjectURL(sigPreviewUrl.value)
  sigFile.value = f
  sigPreviewUrl.value = f ? URL.createObjectURL(f) : ''
  if (!f) { sigAspect.value = 3; return }
  const img = new Image()
  img.onload = () => { sigAspect.value = img.naturalWidth / Math.max(1, img.naturalHeight) }
  img.src = sigPreviewUrl.value
}

async function openPdfForPreview(file) {
  const { pdfjs, ensurePdfWorker } = await import('../lib/pdfworker.js')
  await ensurePdfWorker()
  const data = new Uint8Array(await file.arrayBuffer())
  return pdfjs.getDocument({ data, isEvalSupported: false }).promise
}

function signTargetIndex(n) {
  if (sigPageMode.value === 'first' || sigPageMode.value === 'all') return 0
  if (sigPageMode.value === 'custom') {
    return Math.min(Math.max(1, Number(sigPageNo.value) || 1), n) - 1
  }
  return Math.max(0, n - 1)
}

async function onSignFile(fs) {
  const f = (fs && fs[0]) || null
  signFile.value = f
  message.value = null
  signDims.w = 0; signDims.h = 0
  if (!f) { signDoc = null; sigPageCount.value = 0; return }
  try {
    if (signDoc && signDoc.destroy) signDoc.destroy()
    signDoc = await openPdfForPreview(f)
    sigPageCount.value = signDoc.numPages
    sigPageNo.value = Math.min(Math.max(1, sigPageNo.value), signDoc.numPages)
    await nextTick()
    await renderSignPreview()
  } catch (e) {
    setMsg('err', T('ui.pdfpro.errRead', { msg: e.message }))
  }
}

async function renderSignPreview() {
  if (!signFile.value) return
  if (!signDoc) {
    signDoc = await openPdfForPreview(signFile.value)
    sigPageCount.value = signDoc.numPages
  }
  const n = signDoc.numPages
  const idx = signTargetIndex(n)
  const page = await signDoc.getPage(idx + 1)
  const vp1 = page.getViewport({ scale: 1 })
  const scale = Math.max(0.3, Math.min(2, 460 / vp1.width))
  const viewport = page.getViewport({ scale })
  await nextTick()
  const canvas = signCanvasEl.value
  if (!canvas) return
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'rgb(255,255,255)'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvasContext: ctx, viewport }).promise
  signDims.w = canvas.width
  signDims.h = canvas.height
}

function sigPointerDown(e) {
  if (!sigPreviewUrl.value) return
  const host = e.currentTarget && e.currentTarget.closest ? e.currentTarget.closest('.sig-stage') : null
  const box = host ? host.getBoundingClientRect() : null
  if (!box || !box.width || !box.height) return
  e.preventDefault()
  const sx = e.clientX, sy = e.clientY
  const ox = sigRect.x, oy = sigRect.y
  const move = (ev) => {
    const dx = (ev.clientX - sx) / box.width
    const dy = (ev.clientY - sy) / box.height
    sigRect.x = Math.min(Math.max(0, 1 - sigRect.w), Math.max(0, ox + dx))
    sigRect.y = Math.min(Math.max(0, 1 - sigHeightNorm.value), Math.max(0, oy + dy))
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

async function runSign() {
  if (!signFile.value) { setMsg('err', T('ui.pdfpro.errSelectPdf')); return }
  if (!sigFile.value) { setMsg('err', T('ui.pdfpro.errSelectSig')); return }
  busy.value = true; state.value = 'working'; progress.value = 0
  setMsg('info', T('ui.pdfpro.runSigning'))
  try {
    const pdfBytes = new Uint8Array(await signFile.value.arrayBuffer())
    const sigBytes = new Uint8Array(await sigFile.value.arrayBuffer())
    const kind = /\.jpe?g$/i.test(sigFile.value.name) || sigFile.value.type === 'image/jpeg' ? 'jpg' : 'png'
    let n = sigPageCount.value || (signDoc ? signDoc.numPages : 0) || 1
    let indices
    if (sigPageMode.value === 'all') indices = Array.from({ length: n }, (_, i) => i)
    else if (sigPageMode.value === 'first') indices = [0]
    else if (sigPageMode.value === 'custom') indices = [Math.min(Math.max(1, Number(sigPageNo.value) || 1), n) - 1]
    else indices = [n - 1]
    const out = await placeSignature(pdfBytes, sigBytes, {
      kind,
      pageIndices: indices,
      rect: { x: sigRect.x, y: sigRect.y, w: sigRect.w, h: sigHeightNorm.value },
    })
    downloadBlob(new Blob([out], { type: 'application/pdf' }), `${basename(signFile.value.name).replace(/\.pdf$/i, '')}-signed.pdf`)
    state.value = 'done'
    setMsg('ok', T('ui.pdfpro.okSigned', { n: indices.length }))
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.pdfpro.errSign', { msg: e.message }))
  } finally { busy.value = false }
}

</script>

<template>
  <h1 class="page-title">{{ T('ui.pdfpro.signTitle') }}</h1>
  <p class="page-sub">{{ T('ui.pdfpro.signSub') }}</p>

  <div class="panel">
    <DropZone :multiple="false" accept=".pdf" single="PDF" :hint="T('ui.pdfpro.dropPdfHint')" :picked="signFile ? [signFile] : []" @clear="onSignFile([])" @files="onSignFile" />
    <div v-if="signFile" class="sig-wrap" style="margin-top:12px">
      <div class="sig-stage" data-testid="sign-stage">
        <canvas ref="signCanvasEl"></canvas>
        <img v-if="sigPreviewUrl" :src="sigPreviewUrl" class="sig-layer" data-testid="sign-sig" :style="sigStyle" alt="signature" @pointerdown="sigPointerDown" />
        <div v-if="!sigPreviewUrl" class="sig-empty">{{ T('ui.pdfpro.signNeedSig') }}</div>
      </div>
      <p class="hint">{{ T('ui.pdfpro.signDragTip') }}</p>
    </div>
    <div class="row wrap" style="margin-top:12px">
      <div class="field sig-field">
        <label>{{ T('ui.pdfpro.labelSigImage') }}</label>
        <DropZone :multiple="false" accept="image/png,image/jpeg" single="PNG / JPG" :hint="T('ui.pdfpro.dropSigHint')" :formats="T('ui.pdfpro.dropSigFormats')" :picked="sigFile ? [sigFile] : []" @clear="onSigFiles([])" @files="onSigFiles" />
      </div>
      <div class="field">
        <label>{{ T('ui.pdfpro.labelSignPage') }}</label>
        <select v-model="sigPageMode" data-testid="sign-page-mode" @change="renderSignPreview">
          <option value="last">{{ T('ui.pdfpro.optSignLast') }}</option>
          <option value="first">{{ T('ui.pdfpro.optSignFirst') }}</option>
          <option value="all">{{ T('ui.pdfpro.optSignAll') }}</option>
          <option value="custom">{{ T('ui.pdfpro.optSignCustom') }}</option>
        </select>
      </div>
      <div v-if="sigPageMode === 'custom'" class="field">
        <label>{{ T('ui.pdfpro.labelSignPageNo') }}</label>
        <input type="number" min="1" :max="sigPageCount || 1" v-model.number="sigPageNo" data-testid="sign-page-no" style="width:90px" @change="renderSignPreview" />
      </div>
      <div class="field">
        <label>{{ T('ui.pdfpro.labelSignWidth', { p: sigRectPct }) }}</label>
        <input type="range" min="8" max="70" step="1" v-model.number="sigRectPct" style="width:150px" />
      </div>
      <div class="field">
        <label>&nbsp;</label>
        <button class="btn" data-testid="pdf-sign-run" :disabled="busy || !signFile || !sigFile" @click="runSign"><i class="bi bi-pen"></i> {{ T('ui.pdfpro.btnSign') }}</button>
      </div>
      <StatusPill :state="state" :label="state === 'working' ? T('ui.pdfpro.stWorking', { n: progress }) : state === 'done' ? T('ui.pdfpro.stDone') : T('ui.pdfpro.stIdle')" />
    </div>
  </div>

  <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
</template>

<style scoped>
.sig-wrap { max-width: 460px; }
.sig-field { flex: 0 1 260px; min-width: 220px; }
.sig-stage { position: relative; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--panel-2); touch-action: none; }
.sig-stage canvas { display: block; width: 100%; height: auto; }
.sig-layer { position: absolute; cursor: move; user-select: none; touch-action: none; outline: 1px dashed var(--accent); }
.sig-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: var(--muted); font-size: 13px; }
</style>
