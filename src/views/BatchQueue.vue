<script setup>
import { onMounted as _onMountedStaged } from 'vue'
import { consumeStagedFiles } from '../lib/drop-files.js'
// 批处理队列（B-1）：一次拖入多份文件，套用同一操作 + 预设，串行处理。
// 复用了图片/PDF/EXIF/压缩等既有引擎，无需为每个工具单独排队。
import { ref, computed, watch } from 'vue'
import DropZone from '../components/DropZone.vue'
import HelpTip from '../components/HelpTip.vue'
import PhaseProgress from '../components/PhaseProgress.vue'
import { OPS, OP_LIST, PRESETS, OUT_MIMES, runBatch, filterAcceptable } from '../lib/batch.js'
import { createProgress } from '../lib/progress.js'
import { formatSize, downloadBlob } from '../utils.js'
import { createZip } from '../lib/archive.js'
import { pushToast } from '../lib/toast.js'
import { T } from '../lib/i18n.dev.js'
import { decodeToImageData } from '../lib/image.js'
import { planCrop } from '../lib/crop.js'
import CropBox from '../components/CropBox.vue'
import NextSteps from '../components/NextSteps.vue'
import { enqueue } from '../lib/task-store.js'

const files = ref([])
const opId = ref('image-compress')
const presetId = ref('')
const quality = ref(0.8)
const outMime = ref('image/jpeg')
const ENGINE_MAP = {
  'image-compress': 'image', 'image-convert': 'image', 'image-resize': 'image',
  'image-watermark': 'image', 'image-crop': 'image', 'exif-clean': 'exif',
  'pdf-compress': 'pdf', 'pdf-to-images': 'pdf', 'zip-pack': 'zip',
  'pdf-clean': 'pdf', 'pdf-encrypt': 'pdf', 'image-compress-target': 'image',
}
const OUT_OPS = new Set(['image-compress', 'image-convert', 'image-resize', 'image-watermark', 'image-crop'])
// 目标 KB 压图：需要输出格式选择，但不走 OUT_OPS 的 quality 通道（core 用 targetKB 二分）
const TARGET_OP = 'image-compress-target'
const targetKB = ref(200)
const allowResize = ref(false)
// PDF 加密参数（至少填一个密码才允许开始）
const encUser = ref('')
const encOwner = ref('')
const encPrint = ref(true)
const encModify = ref(false)
const encExtract = ref(true)
const maxEdge = ref(1600)
const wmText = ref('LocalForge')
const wmPos = ref('bottom-right')

// 裁剪参数
const cropRatio = ref('1:1')
const cropLocation = ref('smart')        // smart | anchor | manual
const cropAnchor = ref('center')
const cropSafeArea = ref(0.08)
const cropTargetW = ref(0)
const cropTargetH = ref(0)
const thumbs = ref([])                   // 预览墙：[{ name, imageData, rect, issues, manual }]

const busy = ref(false)
const cancelled = ref(false)
const items = ref([])        // [{ name, status, progress, out, error }]
const results = ref([])      // 成功结果（供打包）
const op = computed(() => OPS[opId.value])
const isOutOp = computed(() => OUT_OPS.has(opId.value))
const showOutFmt = computed(() => isOutOp.value || opId.value === TARGET_OP)
const paramOk = computed(() => {
  if (opId.value === 'pdf-encrypt') return !!(encUser.value.trim() || encOwner.value.trim())
  if (opId.value === TARGET_OP) {
    const n = Number(targetKB.value)
    return Number.isFinite(n) && n >= 20 && n <= 5000
  }
  return true
})

const eligible = computed(() => filterAcceptable(files.value, opId.value))
const skipped = computed(() => files.value.length - eligible.value.length)

const phase = createProgress([
  { id: 'queue', label: T('ui.batch.phaseQueue'), weight: 1 },
])

function onClearPicked() {
  files.value = []
  items.value = []
  results.value = []
  thumbs.value = []
}
function onFiles(list) {
  files.value = [...list]
  items.value = list.map((f) => ({ name: f.name, size: f.size, status: 'idle', progress: 0, out: '', error: '' }))
  results.value = []
  thumbs.value = []
  // 裁剪预览墙：异步解码每张图并算出默认裁剪框（智能/锚点），失败则跳过该图缩略图
  if (opId.value === 'image-crop') prepareThumbs()
}

async function prepareThumbs() {
  const imgs = filterAcceptable(files.value, 'image-crop')
  const out = []
  for (const f of imgs) {
    try {
      const imageData = await decodeToImageData(f)
      const plan = planCrop(imageData, {
        ratio: cropRatio.value, location: cropLocation.value,
        anchor: cropAnchor.value, safeArea: cropSafeArea.value,
        targetW: cropTargetW.value, targetH: cropTargetH.value,
      })
      // plan.rect 是像素坐标，统一转成归一化（0..1）存储：CropBox 直接绑定，手动 rects 也用归一化
      out.push({
        name: f.name, imageData,
        rect: {
          x: plan.rect.x / imageData.width, y: plan.rect.y / imageData.height,
          w: plan.rect.w / imageData.width, h: plan.rect.h / imageData.height,
        },
        issues: plan.issues, manual: false,
      })
    } catch (e) {
      out.push({ name: f.name, imageData: null, rect: null, issues: [{ code: 'decode-failed', message: e.message }] })
    }
  }
  thumbs.value = out
}

// 供 CropBox 双向绑定：把某张图的框写回预览墙（归一化），标记为手动覆盖
function updateThumbRect(idx, r) {
  if (thumbs.value[idx]) {
    thumbs.value[idx].rect = r
    thumbs.value[idx].manual = true
  }
}

// 九宫格锚点批量套用：全批重算默认框
function applyAnchorToAll() {
  cropLocation.value = 'anchor'
  prepareThumbs()
  pushToast('ok', T('ui.batch.cropApplyAnchorAll'))
}

async function applyPreset() {
  const p = PRESETS.find((x) => x.id === presetId.value)
  if (!p) return
  opId.value = p.op
  if (p.params.quality != null) quality.value = p.params.quality
  if (p.params.maxEdge != null) maxEdge.value = p.params.maxEdge
  if (p.params.text != null) wmText.value = p.params.text
  if (p.params.position != null) wmPos.value = p.params.position
  if (p.params.ratio != null) cropRatio.value = p.params.ratio
  if (p.params.location != null) cropLocation.value = p.params.location
  if (p.params.outMime) outMime.value = p.params.outMime
  if (p.params.targetKB != null) targetKB.value = p.params.targetKB
  if (p.params.allowResize != null) allowResize.value = p.params.allowResize
  if (opId.value === 'image-crop' && files.value.length) prepareThumbs()
  pushToast('ok', T('ui.batch.toastPreset', { name: p.label }))
}

// 裁剪参数变化时重算预览框（防抖交给 watch 的调度，这里直接调用，帧数可控）
function onCropParamChange() {
  if (opId.value === 'image-crop' && files.value.length) prepareThumbs()
}

// 参数组装与任务中心共用（task-runner 直接消费 OPS，两处口径一致）
function buildParams() {
  const p = {}
  if (OUT_OPS.has(opId.value)) {
    p.outMime = outMime.value
    p.quality = Number(quality.value)
  }
  if (opId.value === 'image-resize') p.maxEdge = Number(maxEdge.value)
  if (opId.value === TARGET_OP) {
    p.outMime = outMime.value
    p.targetKB = Number(targetKB.value)
    p.allowResize = !!allowResize.value
  }
  if (opId.value === 'pdf-encrypt') {
    p.user = encUser.value
    p.owner = encOwner.value
    p.allowPrint = !!encPrint.value
    p.allowModify = !!encModify.value
    p.allowExtract = !!encExtract.value
  }
  if (opId.value === 'image-watermark') { p.text = wmText.value; p.position = wmPos.value }
  if (opId.value === 'image-crop') {
    p.ratio = cropRatio.value
    p.location = cropLocation.value
    p.anchor = cropAnchor.value
    p.safeArea = cropSafeArea.value
    p.targetW = Number(cropTargetW.value)
    p.targetH = Number(cropTargetH.value)
    // 只把「手动覆盖过」的图按文件名注入 rects；其余走智能/锚点默认定位
    p.rects = {}
    for (const th of thumbs.value) {
      if (th.manual && th.rect) p.rects[th.name] = th.rect
    }
  }
  return p
}

// 投递任务中心：把整批文件作为一条任务交给后台执行队列（离开页面也能继续，结果集中下载）
function enqueueBatch() {
  if (!eligible.value.length) return
  enqueue({
    tool: opId.value,
    engine: ENGINE_MAP[opId.value] || 'misc',
    label: T('ui.batch.pageTitle') + ' · ' + (OPS[opId.value] ? OPS[opId.value].label : opId.value),
    files: eligible.value,
    params: buildParams(),
  })
  pushToast('info', T('taskCenter.queuedToast'))
}

async function start() {
  if (busy.value || !files.value.length) return
  busy.value = true
  cancelled.value = false
  results.value = []
  items.value = eligible.value.map((f) => ({ name: f.name, size: f.size, status: 'queued', progress: 0, out: '', error: '' }))

  const params = buildParams()

  phase.reset()
  await runBatch(eligible.value, opId.value, params, {
    shouldCancel: () => cancelled.value,
    onItem: ({ index, total, status, progress, result, error }) => {
      const it = items.value[index]
      if (!it) return
      it.status = status
      it.progress = progress || 0
      if (result) { it.out = result.name; it.size = result.blob.size }
      if (error) it.error = error
      // 队列总进度：已完成数 + 当前项进度
      phase.set('queue', (index + (status === 'done' || status === 'error' ? 1 : progress || 0)) / total)
    },
    onIssue: ({ index, issue }) => {
      const it = items.value[index]
      if (it && issue.code === 'subject-out-of-bounds') it.warn = T('ui.batch.cropOutOfBounds')
      else if (it && issue.code === 'upscale-suppressed') it.warn = T('ui.batch.cropNoUpscale')
      else if (it && issue.code === 'size-not-met') it.warn = T('ui.batch.sizeNotMet', { n: issue.sizeKB })
    },
    onDone: ({ results: rs, cancelled: c }) => {
      results.value = rs.filter((r) => r.ok)
      cancelled.value = c
    },
  })
  phase.finish()
  busy.value = false
  pushToast(results.value.length ? 'ok' : 'err', cancelled.value ? T('ui.batch.toastCancelled') : T('ui.batch.toastDone', { n: results.value.length, m: items.value.length }))
}

function cancel() { cancelled.value = true }

function downloadOne(it, idx) {
  const r = results.value.find((x) => x.src === it.name)
  if (r) downloadBlob(r.blob, r.name)
}
async function downloadZip() {
  if (!results.value.length) return
  busy.value = true
  try {
    const zipFiles = results.value.map((r) => new File([r.blob], r.name, { type: r.blob.type }))
    const blob = await createZip(zipFiles, { level: 6 })
    downloadBlob(blob, 'batch-output.zip')
    pushToast('ok', T('ui.batch.toastZipped'))
  } finally { busy.value = false }
}
const statusText = (s) => ({ idle: T('ui.batch.stIdle'), queued: T('ui.batch.stQueued'), running: T('ui.batch.stRunning'), done: T('ui.batch.stDone'), error: T('ui.batch.stError') }[s] || s)

// 切到裁剪操作时，若已拖入文件则生成预览墙；切到图片类操作时给出对应默认输出格式
const DEFAULT_OUT = {
  'image-compress': 'image/jpeg', 'image-convert': 'image/webp', 'image-resize': 'image/jpeg',
  'image-watermark': 'image/png', 'image-crop': 'image/jpeg', 'image-compress-target': 'image/jpeg',
}
watch(opId, (v) => {
  if (v === 'image-crop' && files.value.length && !thumbs.value.length) prepareThumbs()
  if (DEFAULT_OUT[v]) outMime.value = DEFAULT_OUT[v]
})

// 首页智能拖放推荐落点：自动填入暂存文件（纯内存、60s 过期）
_onMountedStaged(() => {
  const staged = consumeStagedFiles()
  if (staged && staged.length) onFiles(staged)
})
</script>

<template>
  <h1 class="page-title">{{ T('ui.batch.pageTitle') }}</h1>
  <p class="page-sub">{{ T('ui.batch.sub') }}</p>

  <HelpTip :title="T('ui.batch.helpTitle')" icon="bi-list-task" tone="tip">
    <ol class="howto">
      <li>{{ T('ui.batch.help1') }}</li>
      <li>{{ T('ui.batch.help2') }}</li>
      <li>{{ T('ui.batch.help3') }}</li>
    </ol>
  </HelpTip>

  <DropZone :multiple="true" :single="T('ui.batch.single')" :hint="T('ui.batch.dropHint')" formats="PNG / JPG / WEBP / PDF / ZIP…"  :picked="files" @clear="onClearPicked" @files="onFiles" />

  <div v-if="files.length" class="panel">
    <div class="row wrap">
      <div class="field">
        <label>{{ T('ui.batch.operation') }}</label>
        <select v-model="opId" :disabled="busy">
          <option v-for="o in OP_LIST" :key="o.id" :value="o.id">{{ o.label }}</option>
        </select>
      </div>
      <div class="field">
        <label>{{ T('ui.batch.presetOptional') }}</label>
        <select v-model="presetId" :disabled="busy" @change="applyPreset">
          <option value="">{{ T('ui.batch.customPreset') }}</option>
          <option v-for="p in PRESETS" :key="p.id" :value="p.id">{{ p.label }}</option>
        </select>
      </div>
      <div class="field" v-if="showOutFmt">
        <label>{{ T('ui.batch.outFormat') }}</label>
        <select v-model="outMime" :disabled="busy">
          <option v-for="o in OUT_MIMES" :key="o.id" :value="o.id">{{ o.label }}</option>
        </select>
      </div>
      <div class="field" v-if="isOutOp && opId !== 'image-crop'">
        <label>{{ T('ui.batch.quality', { n: Math.round(quality * 100) }) }}</label>
        <input type="range" min="0.1" max="1" step="0.05" v-model.number="quality" :disabled="busy" />
      </div>
      <div class="field" v-if="opId === 'image-resize'">
        <label>{{ T('ui.batch.maxEdge') }}</label>
        <input type="number" min="64" max="8000" step="16" v-model.number="maxEdge" :disabled="busy" style="width:110px" />
      </div>
      <div class="field" v-if="opId === 'image-compress-target'">
        <label>{{ T('ui.batch.targetKB') }}</label>
        <input type="number" min="20" max="5000" step="10" v-model.number="targetKB" :disabled="busy" style="width:110px" />
      </div>
      <div class="field" v-if="opId === 'image-compress-target'">
        <label class="chk"><input type="checkbox" v-model="allowResize" :disabled="busy" /> {{ T('ui.batch.allowResize') }}</label>
      </div>
      <div class="field" v-if="opId === 'pdf-clean'">
        <span class="hint-inline">{{ T('ui.batch.pdfCleanNote') }}</span>
      </div>
      <div class="field" v-if="opId === 'pdf-encrypt'">
        <label>{{ T('ui.batch.pdfEncryptUser') }}</label>
        <input type="text" v-model="encUser" :disabled="busy" style="width:150px" autocomplete="off" />
      </div>
      <div class="field" v-if="opId === 'pdf-encrypt'">
        <label>{{ T('ui.batch.pdfEncryptOwner') }}</label>
        <input type="text" v-model="encOwner" :disabled="busy" style="width:150px" autocomplete="off" />
      </div>
      <div class="field" v-if="opId === 'pdf-encrypt'">
        <label class="chk"><input type="checkbox" v-model="encPrint" :disabled="busy" /> {{ T('ui.batch.pdfPrint') }}</label>
        <label class="chk"><input type="checkbox" v-model="encModify" :disabled="busy" /> {{ T('ui.batch.pdfModify') }}</label>
        <label class="chk"><input type="checkbox" v-model="encExtract" :disabled="busy" /> {{ T('ui.batch.pdfExtract') }}</label>
        <span v-if="!paramOk" class="hint-inline warn">{{ T('ui.batch.pdfEncryptNeedPwd') }}</span>
      </div>
      <div class="field" v-if="opId === 'image-watermark'">
        <label>{{ T('ui.batch.watermark') }}</label>
        <input type="text" v-model="wmText" :disabled="busy" style="width:150px" />
      </div>
      <div class="field" v-if="opId === 'image-watermark'">
        <label>{{ T('ui.batch.position') }}</label>
        <select v-model="wmPos" :disabled="busy">
          <option value="bottom-right">{{ T('ui.batch.posBottomRight') }}</option>
          <option value="bottom-left">{{ T('ui.batch.posBottomLeft') }}</option>
          <option value="top-right">{{ T('ui.batch.posTopRight') }}</option>
          <option value="center">{{ T('ui.batch.posCenter') }}</option>
          <option value="tile">{{ T('ui.batch.posTile') }}</option>
        </select>
      </div>
      <div class="field" v-if="opId === 'image-crop'">
        <label>{{ T('ui.batch.cropRatioLabel') }}</label>
        <select v-model="cropRatio" :disabled="busy" @change="onCropParamChange">
          <option value="1:1">1:1</option>
          <option value="4:3">4:3</option>
          <option value="16:9">16:9</option>
          <option value="9:16">9:16</option>
          <option value="3:2">3:2</option>
          <option value="2:3">2:3</option>
        </select>
      </div>
      <div class="field" v-if="opId === 'image-crop'">
        <label>{{ T('ui.batch.cropLocation') }}</label>
        <select v-model="cropLocation" :disabled="busy" @change="onCropParamChange">
          <option value="smart">{{ T('ui.batch.cropSmart') }}</option>
          <option value="anchor">{{ T('ui.batch.cropAnchor') }}</option>
          <option value="manual">{{ T('ui.batch.cropManual') }}</option>
        </select>
      </div>
      <div class="field" v-if="opId === 'image-crop' && cropLocation === 'anchor'">
        <label>{{ T('ui.batch.cropAnchorLabel') }}</label>
        <div class="anchor-grid">
          <button
            v-for="a in ['top-left','top-center','top-right','middle-left','middle-center','middle-right','bottom-left','bottom-center','bottom-right']"
            :key="a" type="button" class="anchor-cell" :class="{ on: cropAnchor === a }"
            :title="T('ui.batch.' + a)" :disabled="busy" @click="cropAnchor = a; onCropParamChange()"
          ></button>
        </div>
      </div>
      <div class="field" v-if="opId === 'image-crop'">
        <label>{{ T('ui.batch.cropSafeArea') }} {{ Math.round(cropSafeArea * 100) }}%</label>
        <input type="range" min="0" max="0.2" step="0.01" v-model.number="cropSafeArea" :disabled="busy" @change="onCropParamChange" />
      </div>
      <div class="field" v-if="opId === 'image-crop'">
        <label>{{ T('ui.batch.cropTarget') }}</label>
        <span class="target-size">
          <input type="number" min="0" max="8000" step="16" v-model.number="cropTargetW" :disabled="busy" style="width:78px" placeholder="W" />
          ×
          <input type="number" min="0" max="8000" step="16" v-model.number="cropTargetH" :disabled="busy" style="width:78px" placeholder="H" />
        </span>
      </div>
      <button class="btn" :disabled="busy || !eligible.length || !paramOk" @click="start">
        <i class="bi bi-play-fill"></i> {{ T('ui.batch.btnStart') }}
      </button>
      <button class="btn ghost" data-testid="batch-add-queue" :disabled="!eligible.length || !paramOk" @click="enqueueBatch">
        <i class="bi bi-clock-history"></i> {{ T('taskCenter.addToQueue') }}
      </button>
      <button v-if="busy" class="btn ghost" @click="cancel"><i class="bi bi-stop-fill"></i> {{ T('ui.batch.btnCancel') }}</button>
    </div>

    <div class="status">
      {{ T('ui.batch.total') }} <b style="color:var(--txt)">{{ files.length }}</b> {{ T('ui.batch.files') }}
      · {{ T('ui.batch.eligible') }} <b style="color:var(--accent)">{{ eligible.length }}</b>
      <span v-if="skipped"> · {{ T('ui.batch.skipped') }} <b>{{ skipped }}</b></span>
    </div>

    <!-- 裁剪预览墙：每张画出裁剪框，主体越界/降采样异常高亮 -->
    <div v-if="opId === 'image-crop' && thumbs.length" class="crop-wall">
      <div class="crop-wall-head">
        <span>{{ T('ui.batch.cropPreview') }}</span>
        <button v-if="cropLocation === 'anchor'" class="btn ghost sm" :disabled="busy" @click="applyAnchorToAll">
          <i class="bi bi-grid-3x3"></i> {{ T('ui.batch.cropApplyAnchorAll') }}
        </button>
      </div>
      <p class="crop-hint">{{ T('ui.batch.cropHintSmart') }}</p>
      <div class="crop-grid">
        <div v-for="(th, i) in thumbs" :key="th.name" class="crop-cell" :class="{ warn: th.issues && th.issues.length }">
          <div v-if="th.imageData" class="crop-thumb">
            <CropBox :imageData="th.imageData" :rect="th.rect" :ratio="cropRatio" :displayW="200" @update:rect="(r) => updateThumbRect(i, r)" />
          </div>
          <div v-else class="crop-thumb crop-fail"><i class="bi bi-exclamation-triangle"></i> {{ th.name }}</div>
          <div class="crop-cell-name" :title="th.name">{{ th.name }}</div>
          <div v-if="th.manual" class="crop-tag">{{ T('ui.batch.cropManual') }}</div>
          <div v-if="th.issues && th.issues.length" class="crop-warn" :title="th.issues.map(x => x.code).join(', ')">
            <i class="bi bi-exclamation-circle-fill"></i> {{ T('ui.batch.cropOutOfBounds') }}
          </div>
        </div>
      </div>
      <p class="crop-hint">{{ T('ui.batch.cropManualHint') }}</p>
    </div>

    <PhaseProgress v-if="busy" :progress="phase" />

    <div class="queue">
      <div v-for="(it, i) in items" :key="i" class="qitem" :class="it.status">
        <i class="bi" :class="{
          'bi-hourglass-split': it.status === 'idle' || it.status === 'queued',
          'bi-arrow-repeat': it.status === 'running',
          'bi-check-circle-fill': it.status === 'done',
          'bi-x-circle-fill': it.status === 'error',
        }"></i>
        <span class="qname">{{ it.name }}</span>
        <span class="qsize">{{ formatSize(it.size) }}</span>
        <span class="qstate">{{ it.error || statusText(it.status) }}</span>
        <span v-if="it.warn" class="qwarn" :title="it.warn"><i class="bi bi-exclamation-triangle-fill"></i></span>
        <span class="qbar" v-if="it.status === 'running'"><i :style="{ width: Math.round((it.progress || 0) * 100) + '%' }"></i></span>
        <button v-if="it.status === 'done'" class="btn ghost sm" @click="downloadOne(it, i)"><i class="bi bi-download"></i></button>
      </div>
    </div>

    <div v-if="results.length" class="actions">
      <button class="btn green" :disabled="busy" @click="downloadZip">
        <i class="bi bi-file-earmark-zip"></i> {{ T('ui.batch.btnZip', { n: results.length }) }}
      </button>
      <NextSteps from="/batch" :files="results" />
    </div>
  </div>
</template>

<style scoped>
.queue { display: flex; flex-direction: column; gap: 6px; margin-top: 12px; }
.qitem {
  display: flex; align-items: center; gap: 10px; padding: 9px 11px; border-radius: 10px;
  border: 1px solid var(--line); background: var(--panel-2);
  font-size: 13px; color: var(--txt);
}
.qitem > i { color: var(--muted); width: 16px; text-align: center; flex: none; }
.qitem.running > i { color: var(--accent); animation: spin 1s linear infinite; }
.qitem.done > i { color: var(--accent-2); }
.qitem.error > i { color: var(--danger); }
@keyframes spin { to { transform: rotate(360deg); } }
.qname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.qsize { color: var(--faint); font-size: 12px; flex: none; font-variant-numeric: tabular-nums; }
.qstate { color: var(--muted); font-size: 12px; flex: none; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.qitem.error .qstate { color: var(--danger); }
.qbar { width: 70px; height: 5px; border-radius: 999px; background: var(--line); overflow: hidden; flex: none; }
.qbar i { display: block; height: 100%; background: var(--grad); }
.qwarn { color: var(--warn); flex: none; font-size: 13px; }
.btn.sm { padding: 5px 9px; }
.actions { margin-top: 14px; }

/* 裁剪参数 */
.chk { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--muted); cursor: pointer; }
.hint-inline { font-size: 12px; color: var(--muted); }
.hint-inline.warn { color: var(--warn); }
.anchor-grid { display: grid; grid-template-columns: repeat(3, 20px); gap: 3px; }
.anchor-cell {
  width: 20px; height: 20px; padding: 0; border-radius: 4px; cursor: pointer;
  border: 1px solid var(--line);
  background: var(--panel-2);
}
.anchor-cell.on { border-color: var(--accent); background: var(--accent); }
.target-size { display: inline-flex; align-items: center; gap: 5px; color: var(--muted); }
/* 裁剪预览墙 */
.crop-wall { margin: 14px 0; padding: 12px; border-radius: 12px; border: 1px solid var(--line); background: var(--panel-2); }
.crop-wall-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 13px; color: var(--txt); }
.crop-hint { font-size: 12px; color: var(--muted); margin: 6px 0; }
.crop-grid { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 8px; }
.crop-cell { position: relative; padding: 6px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel); }
.crop-cell.warn { border-color: var(--warn); }
.crop-thumb { cursor: pointer; line-height: 0; border-radius: 8px; overflow: hidden; }
.crop-thumb:hover { outline: 2px solid var(--accent); outline-offset: 1px; }
.crop-fail { width: 200px; height: 150px; display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 12px; color: var(--muted); line-height: 1.4; text-align: center; padding: 8px; }
.crop-cell-name { font-size: 11px; color: var(--muted); max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 5px; }
.crop-tag { position: absolute; top: 10px; left: 10px; font-size: 10px; padding: 2px 6px; border-radius: 999px; background: var(--accent); color: var(--on-accent); }
.crop-warn { position: absolute; top: 10px; right: 10px; font-size: 10px; padding: 2px 6px; border-radius: 999px; background: var(--warn); color: var(--on-accent); display: flex; align-items: center; gap: 3px; }
</style>
