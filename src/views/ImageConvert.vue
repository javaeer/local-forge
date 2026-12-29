<script setup>
import { onMounted as _onMountedStaged } from 'vue'
import { consumeStagedFiles } from '../lib/drop-files.js'
// 图片工坊：把既有图片内核（image.js / crop.js / exif.js）全部集成到单一入口。
// 旧版只暴露「转换 / 压缩 / 查看」，改尺寸 / 水印 / 裁剪 / 去 EXIF 只能在批处理里用，
// 属于「引擎已拥有、入口没整合」。本页现在覆盖六种单文件工序，并可一键投递任务中心。
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { T } from '../lib/i18n.dev.js'
import { saveResume, getResume } from '../lib/resume.js'
import DropZone from '../components/DropZone.vue'
import HelpTip from '../components/HelpTip.vue'
import MobileSheet from '../components/MobileSheet.vue'
import StatusPill from '../components/StatusPill.vue'
import NextSteps from '../components/NextSteps.vue'
import CropBox from '../components/CropBox.vue'
import { compressImage, compressToTarget, resizeImage, watermarkImage, decodeToImageData, encodeBlob } from '../lib/image.js'
import { planCrop, cropImageData, ratioSlug } from '../lib/crop.js'
import { IDPHOTO_PRESETS, idPhotoRatio, getIdPhotoPreset } from '../lib/idphoto.js'
import { encodeIdPhoto } from '../lib/idphoto-render.js'
import { stripMetadata } from '../lib/exif.js'
import { formatSize, downloadBlob, basename } from '../utils.js'
import { consumePending } from '../lib/workflow.js'
import { pushToast } from '../lib/toast.js'
import { enqueue } from '../lib/task-store.js'

const route = useRoute()
const sheetOpen = ref(false)
const mode = ref(route.query.mode || 'convert') // convert | compress | view | resize | watermark | crop | exif | idphoto
const OUTS = [
  { id: 'image/png', label: 'PNG', ext: 'png' },
  { id: 'image/jpeg', label: 'JPG', ext: 'jpg' },
  { id: 'image/webp', label: 'WEBP', ext: 'webp' },
  { id: 'image/avif', label: 'AVIF', ext: 'avif' },
]
const EXT_OF = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/avif': 'avif' }
const file = ref(null)
const outMime = ref('image/png')
const quality = ref(0.8)
const losslessPng = ref(false)
const targetKB = ref(0) // C1：>0 时按目标 KB 二分压缩
const allowResize = ref(false)
const targetResult = ref(null) // { met, targetBytes, outSize, ... }
const busy = ref(false)
const message = ref(null)
const result = ref(null)
const resultUrl = ref(null)
const previewUrl = ref(null)

// 改尺寸
const maxEdge = ref(1600)
// 水印
const wmText = ref('LocalForge')
const wmPos = ref('bottom-right')
const wmOpacity = ref(0.35)
// 裁剪（单图交互，归一化 rect）
const cropRatio = ref('1:1')
const cropLoc = ref('smart')
const cropSrc = ref(null)
const cropRect = ref(null)
const cropDirty = ref(false)
const cropIssues = ref([])
// 证件照（C2）：尺寸预设 + 手动框选（复用 CropBox / crop.js），不做人脸检测与自动居中
const idPhotoId = ref('one')
const idPhotoPreset = computed(() => getIdPhotoPreset(idPhotoId.value))
const idPhotoRatioStr = computed(() => idPhotoRatio(idPhotoPreset.value))

const savingPct = computed(() => {
  if (!result.value || !file.value) return null
  const r = 1 - result.value.blob.size / file.value.size
  return Math.round(r * 100)
})
const showOutFormat = computed(() => ['convert', 'compress', 'resize', 'watermark', 'crop'].includes(mode.value))

onMounted(() => {
  const snap = getResume('/image-convert')
  if (snap && snap.settings) {
    const s = snap.settings
    if (typeof s.quality === 'number') quality.value = s.quality
    if (typeof s.losslessPng === 'boolean') losslessPng.value = s.losslessPng
    if (typeof s.outMime === 'string' && !route.query.mode) outMime.value = s.outMime
  }
  if (route.query.mode === 'compress') {
    quality.value = 0.6
    outMime.value = 'image/png'
  }
  const pending = consumePending()
  if (pending && pending.files.length) {
    onFiles([pending.files[0]])
    pushToast('info', T('ui.imageconvert.loadedFrom', { from: pending.from }))
  }
})

watch([outMime, quality, losslessPng], () => {
  saveResume({
    toolId: '/image-convert', route: '/image-convert',
    settings: { outMime: outMime.value, quality: quality.value, losslessPng: losslessPng.value },
  })
})
watch(mode, (m) => {
  if (m === 'resize' && outMime.value === 'image/png') outMime.value = 'image/jpeg'
  if (m === 'crop' && file.value && !cropSrc.value) prepareCrop()
  if (m === 'idphoto' && file.value) prepareIdPhoto()
})

function onFiles(list) {
  file.value = list[0] || null
  result.value = null
  message.value = null
  cropSrc.value = null
  cropRect.value = null
  cropDirty.value = false
  targetResult.value = null
  if (resultUrl.value) { URL.revokeObjectURL(resultUrl.value); resultUrl.value = null }
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
  previewUrl.value = file.value ? URL.createObjectURL(file.value) : null
  if (mode.value === 'crop' && file.value) prepareCrop()
  if (mode.value === 'idphoto' && file.value) prepareIdPhoto()
}

// 裁剪：按当前比例/定位生成默认框（智能显著性 / 九宫格锚点），归一化后交给 CropBox
async function prepareCrop() {
  if (!file.value) return
  try {
    const imageData = cropSrc.value || await decodeToImageData(file.value)
    cropSrc.value = imageData
    const plan = planCrop(imageData, { ratio: cropRatio.value, location: cropLoc.value, anchor: 'center', safeArea: 0.08 })
    cropRect.value = {
      x: plan.rect.x / imageData.width, y: plan.rect.y / imageData.height,
      w: plan.rect.w / imageData.width, h: plan.rect.h / imageData.height,
    }
    cropIssues.value = plan.issues || []
    cropDirty.value = false
  } catch (e) {
    message.value = { type: 'err', text: T('ui.imageconvert.failed', { msg: e.message || e }) }
  }
}
function onCropRect(r) {
  cropRect.value = r
  cropDirty.value = true
}

// 证件照：按预设比例生成默认框（智能显著性 / 居中），交给同一 CropBox 手动微调
async function prepareIdPhoto() {
  if (!file.value) return
  try {
    const imageData = cropSrc.value || await decodeToImageData(file.value)
    cropSrc.value = imageData
    const plan = planCrop(imageData, { ratio: idPhotoRatioStr.value, location: cropLoc.value, anchor: 'center', safeArea: 0.08 })
    cropRect.value = {
      x: plan.rect.x / imageData.width, y: plan.rect.y / imageData.height,
      w: plan.rect.w / imageData.width, h: plan.rect.h / imageData.height,
    }
    cropIssues.value = plan.issues || []
    cropDirty.value = false
  } catch (e) {
    message.value = { type: 'err', text: T('ui.imageconvert.failed', { msg: e.message || e }) }
  }
}

async function run() {
  if (!file.value) return
  busy.value = true
  message.value = { type: 'info', text: T('ui.imageconvert.processing') }
  try {
    const base = basename(file.value.name) || 'image'
    let blob
    let ext = EXT_OF[outMime.value] || 'png'
    let baseOut = base
    let idPhotoOut = null
    if (mode.value === 'compress' && Number(targetKB.value) > 0) {
      // C1 目标 KB：二分逼近（JPG/WEBP/AVIF）或色数阶梯（PNG）；未达标如实报告最小可达
      await new Promise((r) => requestAnimationFrame(() => r()))
      const out = await compressToTarget(file.value, {
        targetKB: Number(targetKB.value),
        allowResize: allowResize.value,
        outMime: outMime.value,
      })
      blob = out.blob
      ext = (out.name.split('.').pop() || ext)
      baseOut = basename(out.name)
      if (resultUrl.value) URL.revokeObjectURL(resultUrl.value)
      resultUrl.value = URL.createObjectURL(blob)
      result.value = { blob, name: out.name }
      targetResult.value = { met: out.met, targetBytes: out.targetBytes, outSize: out.outSize, maxEdge: out.best.maxEdge }
      message.value = {
        type: out.met ? 'ok' : 'warn',
        text: out.met
          ? T('ui.imageconvert.targetMet', { size: formatSize(out.outSize), target: formatSize(out.targetBytes) })
          : T('ui.imageconvert.targetMiss', { size: formatSize(out.outSize), target: formatSize(out.targetBytes) }),
      }
      return
    }
    if (mode.value === 'resize') {
      blob = await resizeImage(file.value, {
        maxEdge: Number(maxEdge.value) || 1600,
        outMime: outMime.value,
        quality: quality.value,
      })
    } else if (mode.value === 'watermark') {
      blob = await watermarkImage(file.value, {
        text: wmText.value || 'LocalForge',
        position: wmPos.value,
        opacity: Number(wmOpacity.value),
        outMime: outMime.value,
        quality: quality.value,
      })
      baseOut += '-wm'
    } else if (mode.value === 'idphoto') {
      const src = cropSrc.value || await decodeToImageData(file.value)
      let rect = null
      if (cropDirty.value && cropRect.value) {
        const r = cropRect.value
        rect = {
          x: Math.round(r.x * src.width), y: Math.round(r.y * src.height),
          w: Math.round(r.w * src.width), h: Math.round(r.h * src.height),
        }
      }
      const plan = planCrop(src, { ratio: idPhotoRatioStr.value, location: cropDirty.value ? 'manual' : cropLoc.value, anchor: 'center', rect, safeArea: 0.08 })
      cropIssues.value = plan.issues || []
      idPhotoOut = await encodeIdPhoto(src, plan.rect, idPhotoPreset.value, { outMime: 'image/jpeg', quality: 0.92 })
      blob = idPhotoOut.blob
      ext = 'jpg'
      baseOut = base.replace(/\.[^.]+$/, '') + '-idphoto-' + idPhotoId.value
    } else if (mode.value === 'crop') {
      const src = cropSrc.value || await decodeToImageData(file.value)
      let rect = null
      if (cropDirty.value && cropRect.value) {
        const r = cropRect.value
        rect = {
          x: Math.round(r.x * src.width), y: Math.round(r.y * src.height),
          w: Math.round(r.w * src.width), h: Math.round(r.h * src.height),
        }
      }
      const plan = planCrop(src, { ratio: cropRatio.value, location: cropLoc.value, anchor: 'center', rect, safeArea: 0.08 })
      cropIssues.value = plan.issues || []
      const out = cropImageData(src, plan.rect, plan.target)
      blob = await encodeBlob(out, outMime.value, quality.value)
      baseOut += '-crop-' + ratioSlug(cropRatio.value)
    } else if (mode.value === 'exif') {
      const res = await stripMetadata(file.value)
      blob = res.blob
      ext = res.kind === 'png' ? 'png' : 'jpg'
      baseOut += '-clean'
    } else {
      blob = await compressImage(file.value, {
        outMime: outMime.value,
        quality: quality.value,
        losslessPng: losslessPng.value,
      })
    }
    if (resultUrl.value) URL.revokeObjectURL(resultUrl.value)
    resultUrl.value = URL.createObjectURL(blob)
    result.value = { blob, name: baseOut + '.' + ext }
    const pct = Math.round((1 - blob.size / file.value.size) * 100)
    message.value = idPhotoOut
      ? { type: 'ok', text: T('ui.imageconvert.idPhotoDone', { w: idPhotoOut.width, h: idPhotoOut.height, size: formatSize(blob.size) }) }
      : { type: 'ok', text: T('ui.imageconvert.doneMsg', { size: formatSize(blob.size), orig: formatSize(file.value.size), pct }) }
  } catch (e) {
    message.value = { type: 'err', text: T('ui.imageconvert.failed', { msg: e.message || e }) }
  } finally {
    busy.value = false
  }
}
function download() {
  if (result.value) downloadBlob(result.value.blob, result.value.name)
}

// 后台队列：与批处理共用同一 OPS 参数口径（task-runner 直接消费），view 模式不处理。
function queueSpec() {
  const base = { outMime: outMime.value, quality: quality.value }
  if (mode.value === 'resize') return { tool: 'image-resize', engine: 'image', params: { maxEdge: Number(maxEdge.value) || 1600, ...base } }
  if (mode.value === 'watermark') return { tool: 'image-watermark', engine: 'image', params: { text: wmText.value || 'LocalForge', position: wmPos.value, opacity: Number(wmOpacity.value), ...base } }
  if (mode.value === 'crop') {
    const params = {
      ratio: cropRatio.value, location: cropDirty.value ? 'manual' : cropLoc.value,
      anchor: 'center', safeArea: 0.08, ...base, rects: {},
    }
    if (cropDirty.value && cropRect.value) params.rects[file.value.name] = cropRect.value
    return { tool: 'image-crop', engine: 'image', params }
  }
  if (mode.value === 'exif') return { tool: 'exif-clean', engine: 'exif', params: {} }
  return { tool: 'image-convert', engine: 'image', params: { ...base, losslessPng: losslessPng.value } }
}
function enqueueTask() {
  if (!file.value || mode.value === 'view') return
  const spec = queueSpec()
  enqueue({
    tool: spec.tool, engine: spec.engine, label: T('ui.imageconvert.title'),
    files: [file.value], params: spec.params,
  })
  pushToast('info', T('taskCenter.queuedToast'))
}

// 首页智能拖放推荐落点：自动填入暂存文件（纯内存、60s 过期）
_onMountedStaged(() => {
  const staged = consumeStagedFiles()
  if (staged && staged.length) onFiles(staged)
})
</script>

<template>
  <h1 class="page-title">{{ T('ui.imageconvert.title') }}</h1>
  <p class="page-sub">{{ T('ui.imageconvert.sub') }}</p>

  <HelpTip :title="T('ui.common.helpTitle')" icon="bi-steps">
    <div v-safe-html="T('ui.imageconvert.help')"></div>
  </HelpTip>

  <DropZone :multiple="false" accept="image/*" :single="T('ui.imageconvert.dropSingle')" :hint="T('ui.imageconvert.dropHint')" formats="PNG / JPG / WEBP / AVIF"  :picked="file ? [file] : []" @clear="onFiles([])" @files="onFiles" />

  <button type="button" class="param-summary" @click="sheetOpen = true">
    <i class="bi bi-sliders"></i><span>{{ T('shell.paramTitle') }}：</span><b>{{ mode === 'view' ? T('ui.imageconvert.title') : T('ui.imageconvert.mode' + mode[0].toUpperCase() + mode.slice(1)) }}</b><i class="bi bi-chevron-down" style="margin-left:auto"></i>
  </button>

  <div class="a-grid">
    <div class="panel">
      <div class="row wrap" style="margin-top:0">
        <StatusPill v-if="busy" state="working" :label="T('ui.imageconvert.processing')" />
        <StatusPill v-else-if="result" state="done" :label="savingPct != null ? T('ui.imageconvert.savedPill', { pct: savingPct }) : T('ui.imageconvert.donePill')" />
        <StatusPill v-else-if="message && message.type === 'err'" state="error" :label="message.text" />
      </div>
      <div v-if="!file" class="empty-state"><i class="bi bi-image"></i>{{ T('shell.emptyPick') }}</div>
      <div v-if="file && mode === 'view'" class="img-preview"><img :src="previewUrl" :alt="file.name" /></div>
      <template v-if="file">
        <div v-if="(mode === 'crop' || mode === 'idphoto') && cropSrc && cropRect" class="crop-single">
          <CropBox :imageData="cropSrc" :rect="cropRect" :ratio="mode === 'idphoto' ? idPhotoRatioStr : cropRatio" :displayW="320" @update:rect="onCropRect" />
          <p class="hint">{{ mode === 'idphoto' ? T('ui.imageconvert.idPhotoCropHint') : T('ui.imageconvert.cropHint') }}</p>
          <p v-if="cropIssues.length" class="msg warn">{{ T('ui.batch.cropOutOfBounds') }}</p>
        </div>
        <p v-if="mode === 'exif'" class="hint">{{ T('ui.imageconvert.exifHint') }}</p>
        <p v-if="mode === 'convert' && outMime === 'image/png' && !losslessPng" class="hint">
          {{ T('ui.imageconvert.losslessHint') }}
        </p>
        <p v-if="targetResult" class="hint" data-testid="img-target-result">
          {{ targetResult.met
            ? T('ui.imageconvert.targetMet', { size: formatSize(targetResult.outSize), target: formatSize(targetResult.targetBytes) })
            : T('ui.imageconvert.targetMiss', { size: formatSize(targetResult.outSize), target: formatSize(targetResult.targetBytes) }) }}
          <template v-if="targetResult.maxEdge < 4096"> · {{ targetResult.maxEdge }}px</template>
        </p>
        <div v-if="result" class="img-preview"><img :src="resultUrl" :alt="result.name" /></div>
      </template>
      <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
      <button v-if="result" class="btn green" @click="download"><i class="bi bi-download"></i> {{ T('ui.common.download') }} {{ result.name }} ({{ formatSize(result.blob.size) }})</button>
      <NextSteps v-if="result" from="/image-convert" :files="[result]" />
    </div>

    <div class="panel a-params">
      <h3 class="sec-title"><i class="bi bi-sliders"></i> {{ T('shell.paramTitle') }}</h3>
      <div class="field">
        <label>{{ T('ui.imageconvert.modeLabel') }}</label>
        <select v-model="mode">
          <option value="convert">{{ T('ui.imageconvert.modeConvert') }}</option>
          <option value="compress">{{ T('ui.imageconvert.modeCompress') }}</option>
          <option value="resize">{{ T('ui.imageconvert.modeResize') }}</option>
          <option value="watermark">{{ T('ui.imageconvert.modeWatermark') }}</option>
          <option value="crop">{{ T('ui.imageconvert.modeCrop') }}</option>
          <option value="exif">{{ T('ui.imageconvert.modeExif') }}</option>
          <option value="idphoto">{{ T('ui.imageconvert.modeIdphoto') }}</option>
        </select>
      </div>
      <div class="field" v-if="mode === 'idphoto'">
        <label>{{ T('ui.imageconvert.idPhotoPreset') }}</label>
        <select v-model="idPhotoId" data-testid="idphoto-preset" @change="prepareIdPhoto">
          <option v-for="p in IDPHOTO_PRESETS" :key="p.id" :value="p.id">{{ T('ui.imageconvert.' + p.key) }} · {{ p.px[0] }}×{{ p.px[1] }}px</option>
        </select>
        <p class="hint">{{ T('ui.imageconvert.idPhotoHint') }}</p>
      </div>
      <div class="field" v-if="showOutFormat">
        <label>{{ T('ui.imageconvert.outFormat') }}</label>
        <select v-model="outMime"><option v-for="o in OUTS" :key="o.id" :value="o.id">{{ o.label }}</option></select>
      </div>
      <div class="field" v-if="mode === 'compress'">
        <label>{{ T('ui.imageconvert.quality', { p: Math.round(quality * 100) }) }}</label>
        <input type="range" min="0.1" max="1" step="0.05" v-model="quality" />
      </div>
      <div class="field" v-if="mode === 'compress'">
        <label>{{ T('ui.imageconvert.targetKB') }}</label>
        <input type="number" min="0" max="51200" step="10" v-model.number="targetKB" data-testid="img-target-kb" />
        <p class="hint">{{ T('ui.imageconvert.targetHint') }}</p>
      </div>
      <div class="field" v-if="mode === 'compress' && Number(targetKB) > 0">
        <label class="chk"><input type="checkbox" v-model="allowResize" data-testid="img-allow-resize" /> {{ T('ui.imageconvert.allowResize') }}</label>
      </div>
      <div class="field" v-if="mode === 'compress'">
        <label>{{ T('ui.imageconvert.targetKB') }}</label>
        <input type="number" min="0" max="51200" step="10" v-model.number="targetKB" data-testid="img-target-kb" />
        <p class="hint">{{ T('ui.imageconvert.targetHint') }}</p>
      </div>
      <div class="field" v-if="mode === 'compress' && Number(targetKB) > 0">
        <label class="chk"><input type="checkbox" v-model="allowResize" data-testid="img-allow-resize" /> {{ T('ui.imageconvert.allowResize') }}</label>
      </div>
      <div class="field" v-if="mode === 'resize'">
        <label>{{ T('ui.imageconvert.maxEdge') }}</label>
        <input type="number" min="64" max="8000" step="16" v-model.number="maxEdge" />
      </div>
      <div class="field" v-if="mode === 'watermark'">
        <label>{{ T('ui.imageconvert.wmText') }}</label>
        <input type="text" v-model="wmText" />
      </div>
      <div class="field" v-if="mode === 'watermark'">
        <label>{{ T('ui.imageconvert.wmPos') }}</label>
        <select v-model="wmPos">
          <option value="bottom-right">{{ T('ui.batch.posBottomRight') }}</option>
          <option value="bottom-left">{{ T('ui.batch.posBottomLeft') }}</option>
          <option value="top-right">{{ T('ui.batch.posTopRight') }}</option>
          <option value="center">{{ T('ui.batch.posCenter') }}</option>
          <option value="tile">{{ T('ui.batch.posTile') }}</option>
        </select>
      </div>
      <div class="field" v-if="mode === 'watermark'">
        <label>{{ T('ui.imageconvert.wmOpacity', { p: Math.round(wmOpacity * 100) }) }}</label>
        <input type="range" min="0.05" max="0.8" step="0.05" v-model.number="wmOpacity" />
      </div>
      <div class="field" v-if="mode === 'crop'">
        <label>{{ T('ui.batch.cropRatioLabel') }}</label>
        <select v-model="cropRatio" @change="prepareCrop">
          <option value="1:1">1:1</option><option value="4:3">4:3</option><option value="16:9">16:9</option>
          <option value="9:16">9:16</option><option value="3:2">3:2</option><option value="2:3">2:3</option>
        </select>
      </div>
      <div class="field" v-if="mode === 'crop'">
        <label>{{ T('ui.batch.cropLocation') }}</label>
        <select v-model="cropLoc" @change="prepareCrop">
          <option value="smart">{{ T('ui.batch.cropSmart') }}</option>
          <option value="anchor">{{ T('ui.batch.cropAnchor') }}</option>
        </select>
      </div>
      <div class="field" v-if="mode === 'convert' && outMime === 'image/png'">
        <label class="chk"><input type="checkbox" v-model="losslessPng" /> {{ T('ui.imageconvert.lossless') }}</label>
      </div>
      <p v-if="!file" class="hint">{{ T('shell.emptyPick') }}</p>
      <button class="btn a-submit" :disabled="busy || !file" @click="run"><i class="bi bi-image"></i> {{ T('ui.imageconvert.start') }}</button>
      <button v-if="mode !== 'view' && mode !== 'idphoto'" class="btn btn-queue" data-testid="image-add-queue" :disabled="busy || !file" @click="enqueueTask"><i class="bi bi-clock-history"></i> {{ T('taskCenter.addToQueue') }}</button>
    </div>
  </div>

    <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
    <button v-if="result" class="btn green" @click="download"><i class="bi bi-download"></i> {{ T('ui.common.download') }} {{ result.name }} ({{ formatSize(result.blob.size) }})</button>
    <NextSteps v-if="result" from="/image-convert" :files="[result]" />


  <div class="sticky-action">
    <button class="btn" :disabled="busy || !file" @click="run"><i class="bi bi-image"></i> {{ T('ui.imageconvert.start') }}</button>
  </div>

  <MobileSheet v-model:open="sheetOpen" :title="T('shell.paramTitle')">
    <div class="field">
      <label>{{ T('ui.imageconvert.modeLabel') }}</label>
      <select v-model="mode">
        <option value="convert">{{ T('ui.imageconvert.modeConvert') }}</option>
        <option value="compress">{{ T('ui.imageconvert.modeCompress') }}</option>
        <option value="resize">{{ T('ui.imageconvert.modeResize') }}</option>
        <option value="watermark">{{ T('ui.imageconvert.modeWatermark') }}</option>
        <option value="crop">{{ T('ui.imageconvert.modeCrop') }}</option>
        <option value="exif">{{ T('ui.imageconvert.modeExif') }}</option>
        <option value="idphoto">{{ T('ui.imageconvert.modeIdphoto') }}</option>
      </select>
    </div>
    <div class="field" v-if="mode === 'idphoto'">
      <label>{{ T('ui.imageconvert.idPhotoPreset') }}</label>
      <select v-model="idPhotoId" @change="prepareIdPhoto">
        <option v-for="p in IDPHOTO_PRESETS" :key="p.id" :value="p.id">{{ T('ui.imageconvert.' + p.key) }} · {{ p.px[0] }}×{{ p.px[1] }}px</option>
      </select>
    </div>
    <div class="field" v-if="showOutFormat">
      <label>{{ T('ui.imageconvert.outFormat') }}</label>
      <select v-model="outMime"><option v-for="o in OUTS" :key="o.id" :value="o.id">{{ o.label }}</option></select>
    </div>
    <div class="field" v-if="mode === 'compress'">
      <label>{{ T('ui.imageconvert.quality', { p: Math.round(quality * 100) }) }}</label>
      <input type="range" min="0.1" max="1" step="0.05" v-model="quality" />
    </div>
    <div class="field" v-if="mode === 'resize'">
      <label>{{ T('ui.imageconvert.maxEdge') }}</label>
      <input type="number" min="64" max="8000" step="16" v-model.number="maxEdge" />
    </div>
    <div class="field" v-if="mode === 'watermark'">
      <label>{{ T('ui.imageconvert.wmText') }}</label>
      <input type="text" v-model="wmText" />
    </div>
    <div class="field" v-if="mode === 'crop'">
      <label>{{ T('ui.batch.cropRatioLabel') }}</label>
      <select v-model="cropRatio" @change="prepareCrop">
        <option value="1:1">1:1</option><option value="4:3">4:3</option><option value="16:9">16:9</option>
        <option value="9:16">9:16</option><option value="3:2">3:2</option><option value="2:3">2:3</option>
      </select>
    </div>
    <button v-if="mode !== 'idphoto'" class="btn" :disabled="busy || !file" @click="sheetOpen = false; enqueueTask()">{{ T('taskCenter.addToQueue') }}</button>
  </MobileSheet>
</template>

<style scoped>
.crop-single { margin: 12px 0; padding: 12px; border-radius: 12px; border: 1px solid var(--line); background: var(--panel-2); display: inline-block; }
.crop-single .hint { margin: 8px 0 0; }
.msg.warn { margin-top: 8px; }
.sec-title { font-size: 14px; margin: 0 0 12px; display: flex; align-items: center; gap: 7px; }
.a-params .btn-queue { width: 100%; margin-top: 8px; }
</style>
