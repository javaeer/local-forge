<script setup>
import { ref, reactive, computed, watch, nextTick } from 'vue'
import { useRoute } from 'vue-router'
import DropZone from '../../components/DropZone.vue'
import HelpTip from '../../components/HelpTip.vue'
import StatusPill from '../../components/StatusPill.vue'
import {
  imagesToPdf, pdfToImages, watermarkPdf, addPageNumbers, organizePdf, extractPdfText, readPdfMeta, writePdfMeta, toEmbeddableBytes,
} from '../../lib/pdfpro.js'
import { placeSignature } from '../../lib/pdfsign.js'
import { redactPdf } from '../../lib/pdfredact.js'
import { imposeImages, getImposePreset } from '../../lib/impose.js'
import { createZip } from '../../lib/archive.js'
import { formatSize, downloadBlob, basename } from '../../utils.js'
import { T } from '../../lib/i18n.dev.js'

const route = useRoute()
const PDFPRO_TABS = ['img2pdf', 'pdf2img', 'stamp', 'organize', 'sign', 'redact', 'impose']
const tab = ref(PDFPRO_TABS.includes(route.query.tab) ? route.query.tab : 'img2pdf')
watch(() => route.query.tab, (v) => { if (PDFPRO_TABS.includes(v)) tab.value = v })

const busy = ref(false)
const state = ref('idle')
const progress = ref(0)
const message = ref(null)
function setMsg(t, text) { message.value = { type: t, text } }
function run(promise, label) {
  busy.value = true
  state.value = 'working'
  progress.value = 0
  setMsg('info', label)
}

/* 图片 → PDF */
const imgFiles = ref([])
async function runImg2Pdf() {
  if (!imgFiles.value.length) { setMsg('err', T('ui.pdfpro.errSelectImage')); return }
  run(null, T('ui.pdfpro.runComposing', { n: imgFiles.value.length }))
  try {
    const r = await imagesToPdf(imgFiles.value, { pageSize: imgPage.value, onprogress: (p) => (progress.value = p) })
    downloadBlob(r.blob, r.name)
    state.value = 'done'
    setMsg('ok', T('ui.pdfpro.okCreated', { n: r.count, size: formatSize(r.blob.size) }))
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.pdfpro.errGenerate', { msg: e.message }))
  } finally { busy.value = false }
}
const imgPage = ref('fit')

/* PDF → 图片 */
const pdfFile = ref(null)
const imgScale = ref(2)
const imgFmt = ref('image/png')
async function runPdf2Img() {
  if (!pdfFile.value) { setMsg('err', T('ui.pdfpro.errSelectPdf')); return }
  run(null, T('ui.pdfpro.runRendering'))
  try {
    const r = await pdfToImages(pdfFile.value, { scale: imgScale.value, format: imgFmt.value, onprogress: (p) => (progress.value = p) })
    const files = r.parts.map((p) => new File([p.blob], p.name, { type: p.blob.type }))
    const zip = await createZip(files, { level: 6 })
    downloadBlob(zip, `${basename(pdfFile.value.name).replace(/\.pdf$/i, '')}-${r.pages}pages.zip`)
    state.value = 'done'
    setMsg('ok', T('ui.pdfpro.okRendered', { n: r.pages, size: formatSize(zip.size) }))
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.pdfpro.errConvert', { msg: e.message }))
  } finally { busy.value = false }
}

/* 水印 / 页码 */
const stampFile = ref(null)
const wm = reactive({ text: '机密', opacity: 0.16, rotate: 30, fontSize: 48, mode: 'center' })
const pn = reactive({ position: 'bottom-center', start: 1, fontSize: 10, prefix: '', suffix: T('ui.pdfpro.pageSuffix') })
async function runWatermark() {
  if (!stampFile.value) { setMsg('err', T('ui.pdfpro.errSelectPdf')); return }
  run(null, T('ui.pdfpro.runWatermarking'))
  try {
    const r = await watermarkPdf(stampFile.value, { ...wm })
    downloadBlob(r.blob, r.name)
    state.value = 'done'
    setMsg('ok', T('ui.pdfpro.okWatermarked', { n: r.pages }))
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.pdfpro.errWatermark', { msg: e.message }))
  } finally { busy.value = false }
}
async function runPageNumber() {
  if (!stampFile.value) { setMsg('err', T('ui.pdfpro.errSelectPdf')); return }
  run(null, T('ui.pdfpro.runNumbering'))
  try {
    const r = await addPageNumbers(stampFile.value, { ...pn })
    downloadBlob(r.blob, r.name)
    state.value = 'done'
    setMsg('ok', T('ui.pdfpro.okNumbered', { n: r.pages }))
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.pdfpro.errNumbering', { msg: e.message }))
  } finally { busy.value = false }
}

/* 整理 / 文本 / 元数据 */
const orgFile = ref(null)
const org = reactive({ remove: '', rotateAll: 0 })
const orgMeta = ref(null)
const orgText = ref(null)
function onClearImgs() { imgFiles.value = [] }
function onClearPdfFile() { pdfFile.value = null }
function onClearStampFile() { stampFile.value = null }
async function onOrgFile(fs) {
  orgFile.value = (fs && fs[0]) || null
  orgMeta.value = null
  orgText.value = null
  if (!orgFile.value) return
  try {
    orgMeta.value = await readPdfMeta(orgFile.value)
    setMsg('info', T('ui.pdfpro.okMetaRead', { n: orgMeta.value.pages }))
  } catch (e) {
    setMsg('err', T('ui.pdfpro.errRead', { msg: e.message }))
  }
}
async function runOrganize() {
  if (!orgFile.value) { setMsg('err', T('ui.pdfpro.errSelectPdf')); return }
  const remove = org.remove.split(/[,，\s]+/).filter(Boolean).map((n) => Number(n) - 1).filter((n) => n >= 0)
  const rotations = {}
  if (org.rotateAll && orgMeta.value) {
    for (let i = 0; i < orgMeta.value.pages; i++) rotations[i] = Number(org.rotateAll)
  }
  run(null, T('ui.pdfpro.runOrganizing'))
  try {
    const r = await organizePdf(orgFile.value, { remove, rotations })
    downloadBlob(r.blob, r.name)
    state.value = 'done'
    setMsg('ok', T('ui.pdfpro.okOrganized', {
      from: r.from,
      to: r.pages,
      rotated: org.rotateAll ? T('ui.pdfpro.organizedRotated', { deg: org.rotateAll }) : '',
    }))
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.pdfpro.errOrganize', { msg: e.message }))
  } finally { busy.value = false }
}
async function runExtract() {
  if (!orgFile.value) { setMsg('err', T('ui.pdfpro.errSelectPdf')); return }
  run(null, T('ui.pdfpro.runExtracting'))
  try {
    const r = await extractPdfText(orgFile.value, { onprogress: (p) => (progress.value = p) })
    orgText.value = r.text
    state.value = 'done'
    setMsg('ok', orgText.value.trim() ? T('ui.pdfpro.okExtracted') : T('ui.pdfpro.okExtractedScanned'))
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.pdfpro.errExtract', { msg: e.message }))
  } finally { busy.value = false }
}
const metaForm = reactive({ title: '', author: '', subject: '', keywords: '' })
async function runWriteMeta() {
  if (!orgFile.value) { setMsg('err', T('ui.pdfpro.errSelectPdf')); return }
  try {
    const r = await writePdfMeta(orgFile.value, { ...metaForm })
    downloadBlob(r.blob, r.name)
    setMsg('ok', T('ui.pdfpro.okMetaWritten'))
  } catch (e) {
    setMsg('err', T('ui.pdfpro.errWrite', { msg: e.message }))
  }
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); setMsg('ok', T('ui.pdfpro.okCopied')) }
  catch { setMsg('err', T('ui.pdfpro.errClipboard')) }
}
function downloadText(t, name) {
  downloadBlob(new Blob([t], { type: 'text/plain;charset=utf-8' }), name)
}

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
  const { pdfjs, ensurePdfWorker } = await import('../../lib/pdfworker.js')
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

/* ---------------- M4/C3：A4 / 4×6 拼版打印 ---------------- */
const imposeFiles = ref([])
const imposePreset = ref('a4-8')
const imposeMargin = ref(6)
const imposeGap = ref(4)
const cutLines = ref(true)
watch(imposePreset, (id) => {
  try {
    const p = getImposePreset(id)
    imposeMargin.value = p.defaultMarginMm
    imposeGap.value = p.defaultGapMm
  } catch { /* 未知预设保留当前值 */ }
})

async function runImpose() {
  if (!imposeFiles.value.length) { setMsg('err', T('ui.pdfpro.errSelectImage')); return }
  busy.value = true; state.value = 'working'; progress.value = 0
  setMsg('info', T('ui.pdfpro.runImposing'))
  try {
    const items = []
    for (const f of imposeFiles.value) {
      const e = await toEmbeddableBytes(f)
      items.push({ bytes: e.bytes, kind: e.kind })
    }
    const res = await imposeImages(items, {
      preset: imposePreset.value,
      marginMm: Number(imposeMargin.value),
      gapMm: Number(imposeGap.value),
      cutLines: cutLines.value,
      onprogress: (p) => (progress.value = p),
    })
    downloadBlob(new Blob([res.bytes], { type: 'application/pdf' }), `imposed-${res.count}-${res.pages}p.pdf`)
    state.value = 'done'
    setMsg('ok', T('ui.pdfpro.okImposed', { n: res.count, p: res.pages, size: formatSize(res.bytes.length) }))
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.pdfpro.errImpose', { msg: e.message }))
  } finally { busy.value = false }
}
</script>

<template>
  <h1 class="page-title">{{ T('ui.pdfpro.pageTitle') }}</h1>
  <p class="page-sub">
    {{ T('ui.pdfpro.sub1') }} <b>pdf-lib</b> {{ T('ui.pdfpro.sub2') }} <b>pdf.js</b> {{ T('ui.pdfpro.sub3') }}<b>{{ T('ui.pdfpro.subNoUpload') }}</b>{{ T('ui.pdfpro.subEnd') }}
  </p>

  <HelpTip :title="T('ui.pdfpro.helpTitle')" icon="bi-info-circle">
    <ol class="howto">
      <li><b>{{ T('ui.pdfpro.helpImgTitle') }}</b>{{ T('ui.pdfpro.helpImgDesc') }}</li>
      <li><b>{{ T('ui.pdfpro.helpPdfTitle') }}</b>{{ T('ui.pdfpro.helpPdfDesc') }}</li>
      <li><b>{{ T('ui.pdfpro.helpStampTitle') }}</b>{{ T('ui.pdfpro.helpStampDesc') }}</li>
      <li><b>{{ T('ui.pdfpro.helpOrgTitle') }}</b>{{ T('ui.pdfpro.helpOrgDesc') }}</li>
    </ol>
  </HelpTip>

  <div class="tabs">
    <button :class="{ active: tab === 'img2pdf' }" @click="tab = 'img2pdf'"><i class="bi bi-images"></i> {{ T('ui.pdfpro.tabImg2Pdf') }}</button>
    <button :class="{ active: tab === 'pdf2img' }" @click="tab = 'pdf2img'"><i class="bi bi-file-earmark-image"></i> {{ T('ui.pdfpro.tabPdf2Img') }}</button>
    <button :class="{ active: tab === 'stamp' }" @click="tab = 'stamp'"><i class="bi bi-droplet"></i> {{ T('ui.pdfpro.tabStamp') }}</button>
    <button :class="{ active: tab === 'organize' }" @click="tab = 'organize'"><i class="bi bi-sort-numeric-down"></i> {{ T('ui.pdfpro.tabOrg') }}</button>
    <button :class="{ active: tab === 'sign' }" data-testid="pdfpro-tab-sign" @click="tab = 'sign'"><i class="bi bi-pen"></i> {{ T('ui.pdfpro.tabSign') }}</button>
    <button :class="{ active: tab === 'redact' }" data-testid="pdfpro-tab-redact" @click="tab = 'redact'"><i class="bi bi-eye-slash"></i> {{ T('ui.pdfpro.tabRedact') }}</button>
    <button :class="{ active: tab === 'impose' }" data-testid="pdfpro-tab-impose" @click="tab = 'impose'"><i class="bi bi-grid-3x3"></i> {{ T('ui.pdfpro.tabImpose') }}</button>
  </div>

  <!-- 图片 → PDF -->
  <div v-if="tab === 'img2pdf'" class="panel">
    <DropZone multiple accept="image/*" :single="T('ui.pdfpro.dropImageSingle')" :hint="T('ui.pdfpro.dropImageHint')" :formats="T('ui.pdfpro.dropImageFormats')"  :picked="imgFiles" @clear="onClearImgs" @files="(fs) => (imgFiles = fs)" />
    <div class="row wrap" style="margin-top:12px">
      <div class="field">
        <label>{{ T('ui.pdfpro.labelPageSize') }}</label>
        <select v-model="imgPage">
          <option value="fit">{{ T('ui.pdfpro.optFit') }}</option>
          <option value="a4">{{ T('ui.pdfpro.optA4') }}</option>
        </select>
      </div>
      <div class="field">
        <label>&nbsp;</label>
        <button class="btn" :disabled="busy || !imgFiles.length" @click="runImg2Pdf"><i class="bi bi-file-earmark-pdf"></i> {{ T('ui.pdfpro.btnMerge') }}</button>
      </div>
      <StatusPill :state="state" :label="state === 'working' ? T('ui.pdfpro.stWorking', { n: progress }) : state === 'done' ? T('ui.pdfpro.stDone') : T('ui.pdfpro.stIdle')" />
    </div>
    <div v-if="imgFiles.length" class="status">{{ T('ui.pdfpro.selectedImages', { n: imgFiles.length }) }}</div>
  </div>

  <!-- PDF → 图片 -->
  <div v-else-if="tab === 'pdf2img'" class="panel">
    <DropZone :multiple="false" accept=".pdf" single="PDF" :hint="T('ui.pdfpro.dropPdfHint')"  :picked="pdfFile ? [pdfFile] : []" @clear="onClearPdfFile" @files="(fs) => (pdfFile = fs && fs[0])" />
    <div class="row wrap" style="margin-top:12px">
      <div class="field">
        <label>{{ T('ui.pdfpro.labelScale', { n: imgScale }) }}</label>
        <input type="range" min="1" max="4" step="0.5" v-model.number="imgScale" style="width:150px" />
      </div>
      <div class="field">
        <label>{{ T('ui.pdfpro.labelOutputFormat') }}</label>
        <select v-model="imgFmt">
          <option value="image/png">{{ T('ui.pdfpro.optPng') }}</option>
          <option value="image/jpeg">{{ T('ui.pdfpro.optJpg') }}</option>
        </select>
      </div>
      <div class="field">
        <label>&nbsp;</label>
        <button class="btn" :disabled="busy || !pdfFile" @click="runPdf2Img"><i class="bi bi-images"></i> {{ T('ui.pdfpro.btnConvertZip') }}</button>
      </div>
      <StatusPill :state="state" :label="state === 'working' ? T('ui.pdfpro.stWorking', { n: progress }) : state === 'done' ? T('ui.pdfpro.stDone') : T('ui.pdfpro.stIdle')" />
    </div>
    <div v-if="state === 'working'" class="progress"><span :style="{ width: progress + '%' }"></span></div>
    <p class="hint">{{ T('ui.pdfpro.hintScale') }}</p>
  </div>

  <!-- 水印 / 页码 -->
  <div v-else-if="tab === 'stamp'" class="panel">
    <DropZone :multiple="false" accept=".pdf" single="PDF" :hint="T('ui.pdfpro.dropPdfHint')"  :picked="stampFile ? [stampFile] : []" @clear="onClearStampFile" @files="(fs) => (stampFile = fs && fs[0])" />
    <h3 class="sec-title"><i class="bi bi-droplet"></i> {{ T('ui.pdfpro.secWatermark') }}</h3>
    <div class="row wrap">
      <div class="field"><label>{{ T('ui.pdfpro.labelWatermarkText') }}</label><input v-model="wm.text" :placeholder="T('ui.pdfpro.phWatermarkText')" /></div>
      <div class="field"><label>{{ T('ui.pdfpro.labelOpacity', { n: wm.opacity }) }}</label><input type="range" min="0.05" max="0.6" step="0.01" v-model.number="wm.opacity" style="width:130px" /></div>
      <div class="field"><label>{{ T('ui.pdfpro.labelRotate', { n: wm.rotate }) }}</label><input type="range" min="-90" max="90" step="5" v-model.number="wm.rotate" style="width:130px" /></div>
      <div class="field"><label>{{ T('ui.pdfpro.labelFontSize', { n: wm.fontSize }) }}</label><input type="range" min="16" max="96" step="4" v-model.number="wm.fontSize" style="width:130px" /></div>
      <div class="field">
        <label>{{ T('ui.pdfpro.labelLayout') }}</label>
        <select v-model="wm.mode">
          <option value="center">{{ T('ui.pdfpro.optCenter') }}</option>
          <option value="tile">{{ T('ui.pdfpro.optTile') }}</option>
        </select>
      </div>
    </div>
    <button class="btn" :disabled="busy || !stampFile" @click="runWatermark"><i class="bi bi-droplet"></i> {{ T('ui.pdfpro.btnWatermark') }}</button>

    <hr class="split" />
    <h3 class="sec-title"><i class="bi bi-123"></i> {{ T('ui.pdfpro.secPageNumber') }}</h3>
    <div class="row wrap">
      <div class="field">
        <label>{{ T('ui.pdfpro.labelPosition') }}</label>
        <select v-model="pn.position">
          <option value="bottom-center">{{ T('ui.pdfpro.optBottomCenter') }}</option>
          <option value="bottom-left">{{ T('ui.pdfpro.optBottomLeft') }}</option>
          <option value="bottom-right">{{ T('ui.pdfpro.optBottomRight') }}</option>
          <option value="top-center">{{ T('ui.pdfpro.optTopCenter') }}</option>
        </select>
      </div>
      <div class="field"><label>{{ T('ui.pdfpro.labelStartPage') }}</label><input type="number" min="1" v-model.number="pn.start" style="width:90px" /></div>
      <div class="field"><label>{{ T('ui.pdfpro.labelFont') }}</label><input type="number" min="6" max="24" v-model.number="pn.fontSize" style="width:90px" /></div>
      <div class="field"><label>{{ T('ui.pdfpro.labelSuffix') }}</label><input v-model="pn.suffix" style="width:120px" /></div>
    </div>
    <button class="btn" :disabled="busy || !stampFile" @click="runPageNumber"><i class="bi bi-123"></i> {{ T('ui.pdfpro.btnNumber') }}</button>
    <p class="hint">{{ T('ui.pdfpro.hintStamp1') }}<b>{{ T('ui.pdfpro.hintStampBold') }}</b>{{ T('ui.pdfpro.hintStamp2') }}</p>
  </div>

  <!-- 整理 / 文本 -->
  <div v-else-if="tab === 'organize'" class="panel">
    <DropZone :multiple="false" accept=".pdf" single="PDF" :hint="T('ui.pdfpro.dropPdfHint')"  :picked="orgFile ? [orgFile] : []" @clear="onOrgFile([])" @files="onOrgFile" />
    <div v-if="orgMeta" class="status">
      {{ T('ui.pdfpro.metaTotal') }} <b style="color:var(--txt)">{{ orgMeta.pages }}</b> {{ T('ui.pdfpro.unitPage') }}<template v-if="orgMeta.title">{{ T('ui.pdfpro.metaTitle', { title: orgMeta.title }) }}</template><template v-if="orgMeta.author">{{ T('ui.pdfpro.metaAuthor', { author: orgMeta.author }) }}</template>
    </div>

    <h3 class="sec-title"><i class="bi bi-arrow-repeat"></i> {{ T('ui.pdfpro.secOrganize') }}</h3>
    <div class="row wrap">
      <div class="field">
        <label>{{ T('ui.pdfpro.labelRotateAll') }}</label>
        <select v-model.number="org.rotateAll">
          <option :value="0">{{ T('ui.pdfpro.optNoRotate') }}</option>
          <option :value="90">{{ T('ui.pdfpro.optCw90') }}</option>
          <option :value="180">180°</option>
          <option :value="270">{{ T('ui.pdfpro.optCcw90') }}</option>
        </select>
      </div>
      <div class="field">
        <label>{{ T('ui.pdfpro.labelRemovePages') }}</label>
        <input v-model="org.remove" :placeholder="T('ui.pdfpro.phRemovePages')" style="width:180px" />
      </div>
      <div class="field">
        <label>&nbsp;</label>
        <button class="btn" :disabled="busy || !orgFile" @click="runOrganize"><i class="bi bi-sort-numeric-down"></i> {{ T('ui.pdfpro.btnApply') }}</button>
      </div>
    </div>

    <hr class="split" />
    <h3 class="sec-title"><i class="bi bi-fonts"></i> {{ T('ui.pdfpro.secExtract') }}</h3>
    <div class="row wrap">
      <button class="btn" :disabled="busy || !orgFile" @click="runExtract"><i class="bi bi-text-left"></i> {{ T('ui.pdfpro.btnExtractAll') }}</button>
      <button class="btn ghost" :disabled="!orgText" @click="copyText(orgText)"><i class="bi bi-clipboard"></i> {{ T('ui.pdfpro.btnCopy') }}</button>
      <button class="btn ghost" :disabled="!orgText" @click="downloadText(orgText, 'pdf-text.txt')"><i class="bi bi-download"></i> {{ T('ui.pdfpro.btnDownloadTxt') }}</button>
      <StatusPill :state="state" :label="state === 'working' ? T('ui.pdfpro.stExtracting', { n: progress }) : state === 'done' ? T('ui.pdfpro.stExtractDone') : T('ui.pdfpro.stIdle')" />
    </div>
    <div v-if="state === 'working'" class="progress"><span :style="{ width: progress + '%' }"></span></div>
    <textarea v-if="orgText" rows="10" readonly :value="orgText"></textarea>
    <p v-if="orgText && !orgText.trim()" class="msg err">
      {{ T('ui.pdfpro.hintNoText1') }}<b>{{ T('ui.pdfpro.hintNoTextBold') }}</b>{{ T('ui.pdfpro.hintNoText2') }}
    </p>

    <hr class="split" />
    <h3 class="sec-title"><i class="bi bi-card-heading"></i> {{ T('ui.pdfpro.secMeta') }}</h3>
    <div class="row wrap">
      <div class="field"><label>{{ T('ui.pdfpro.labelTitle') }}</label><input v-model="metaForm.title" /></div>
      <div class="field"><label>{{ T('ui.pdfpro.labelAuthor') }}</label><input v-model="metaForm.author" /></div>
      <div class="field"><label>{{ T('ui.pdfpro.labelSubject') }}</label><input v-model="metaForm.subject" /></div>
      <div class="field"><label>{{ T('ui.pdfpro.labelKeywords') }}</label><input v-model="metaForm.keywords" /></div>
    </div>
    <button class="btn" :disabled="!orgFile" @click="runWriteMeta"><i class="bi bi-save"></i> {{ T('ui.pdfpro.btnWriteMeta') }}</button>
  </div>

  <!-- 签名 -->
  <div v-else-if="tab === 'sign'" class="panel">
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

  <!-- 永久涂黑 -->
  <div v-else-if="tab === 'redact'" class="panel">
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

  <!-- 拼版打印 -->
  <div v-else-if="tab === 'impose'" class="panel">
    <DropZone multiple accept="image/*" :single="T('ui.pdfpro.dropImposeSingle')" :hint="T('ui.pdfpro.dropImposeHint')" :formats="T('ui.pdfpro.dropImposeFormats')" :picked="imposeFiles" @clear="imposeFiles = []" @files="(fs) => (imposeFiles = fs)" />
    <div class="row wrap" style="margin-top:12px">
      <div class="field">
        <label>{{ T('ui.pdfpro.labelImposePreset') }}</label>
        <select v-model="imposePreset" data-testid="impose-preset">
          <option value="a4-8">{{ T('ui.pdfpro.optImposeA4') }}</option>
          <option value="4x6-6">{{ T('ui.pdfpro.optImpose4x6') }}</option>
        </select>
      </div>
      <div class="field"><label>{{ T('ui.pdfpro.labelMargin', { n: imposeMargin }) }}</label><input type="number" min="0" max="20" step="0.5" v-model.number="imposeMargin" style="width:90px" /></div>
      <div class="field"><label>{{ T('ui.pdfpro.labelGap', { n: imposeGap }) }}</label><input type="number" min="0" max="20" step="0.5" v-model.number="imposeGap" style="width:90px" /></div>
      <div class="field"><label class="chk"><input type="checkbox" v-model="cutLines" data-testid="impose-cutlines" /> {{ T('ui.pdfpro.labelCutLines') }}</label></div>
      <div class="field">
        <label>&nbsp;</label>
        <button class="btn" data-testid="pdf-impose-run" :disabled="busy || !imposeFiles.length" @click="runImpose"><i class="bi bi-grid-3x3"></i> {{ T('ui.pdfpro.btnImpose') }}</button>
      </div>
      <StatusPill :state="state" :label="state === 'working' ? T('ui.pdfpro.stWorking', { n: progress }) : state === 'done' ? T('ui.pdfpro.stDone') : T('ui.pdfpro.stIdle')" />
    </div>
    <p class="hint">{{ T('ui.pdfpro.hintImpose') }}</p>
    <div v-if="state === 'working'" class="progress"><span :style="{ width: progress + '%' }"></span></div>
  </div>

  <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
</template>

<style scoped>
.sec-title { margin: 16px 0 8px; font-size: 14px; color: var(--txt); display: flex; align-items: center; gap: 7px; }
.sec-title i { color: var(--accent); }
.split { border: none; border-top: 1px solid var(--line); margin: 18px 0; }
textarea { width: 100%; box-sizing: border-box; font-family: var(--mono); font-size: 13px; margin-top: 10px; }
.chk { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--txt); }
.sig-wrap { max-width: 460px; }
.sig-field { flex: 0 1 260px; min-width: 220px; }
.sig-stage { position: relative; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--panel-2); touch-action: none; }
.sig-stage canvas { display: block; width: 100%; height: auto; }
.sig-layer { position: absolute; cursor: move; user-select: none; touch-action: none; outline: 1px dashed var(--accent); }
.sig-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: var(--muted); font-size: 13px; }
.redact-warn { margin-top: 10px; }
.rd-bar { align-items: center; gap: 8px; margin-top: 6px; }
.rd-page { font-size: 13px; color: var(--txt); }
.rd-count { margin-left: auto; }
.rd-stage { position: relative; display: inline-block; max-width: 100%; margin-top: 8px; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--panel-2); touch-action: none; cursor: crosshair; user-select: none; }
.rd-stage canvas { display: block; max-width: 100%; height: auto; }
.rd-rect { position: absolute; background: rgb(0, 0, 0); opacity: .85; cursor: pointer; }
.rd-rect.draft { opacity: .5; pointer-events: none; border: 1px dashed var(--accent); }
.rd-stage { max-width: 520px; }
</style>
