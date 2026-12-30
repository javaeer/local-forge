<script setup>
import { onMounted as _onMountedStaged } from 'vue'
import { consumeStagedFiles } from '../../lib/drop-files.js'
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import DropZone from '../../components/DropZone.vue'
import HelpTip from '../../components/HelpTip.vue'
import StatusPill from '../../components/StatusPill.vue'
import NextSteps from '../../components/NextSteps.vue'
import MobileSheet from '../../components/MobileSheet.vue'
import { compressPdf, mergePdf, splitPdf, extractPdfPages } from '../../lib/pdf.js'
import { cleanPdfMeta, summarizePdfMeta } from '../../lib/pdfprivacy.js'
import { qpdfEncrypt } from '../../lib/recover/qpdf.js'
import { formatSize, downloadBlob } from '../../utils.js'
import { consumePending } from '../../lib/workflow.js'
import { pushToast } from '../../lib/toast.js'
import { T } from '../../lib/i18n.dev.js'
import { enqueue } from '../../lib/task-store.js'

const route = useRoute()
const props = defineProps({ locked: { type: Boolean, default: false }, preset: { type: String, default: '' } })
const mode = ref(props.preset || route.query.mode || 'compress') // compress | preview | merge | split
const file = ref(null) // 单文件（压缩/预览/拆分）
const files = ref([]) // 多文件（合并）
const busy = ref(false)
const progress = ref(0)
const message = ref(null)
const result = ref(null) // 压缩/合并结果
const splitParts = ref([]) // 拆分输出
const pages = ref([]) // 预览：[{ url, w, h, label }]
const metaInfo = ref(null) // 隐私清理：当前 PDF 的元数据摘要
const metaLoading = ref(false)
const encryptUser = ref('')
const encryptOwner = ref('')
const allowPrint = ref(true)
const allowExtract = ref(true)
const allowModify = ref(false)
const pageRange = ref('') // 提取模式：页码范围，如 1-3,5,8-10
const sheetOpen = ref(false)
const fileLabel = computed(() => file.value ? file.value.name + ' · ' + formatSize(file.value.size) : T('shell.emptyPick'))
const paramSummary = computed(() => {
  if (mode.value === 'merge') return files.value.length + ' PDF · ' + (files.value[0]?.name || T('shell.emptyPick'))
  if (mode.value === 'extract') return pageRange.value || fileLabel.value
  if (mode.value === 'encrypt') return (encryptUser.value ? '🔒 ' : '') + (encryptOwner.value || encryptUser.value || fileLabel.value)
  return fileLabel.value
})

function onFiles(list) {
  file.value = list[0] || null
  files.value = list
  result.value = null
  splitParts.value = []
  pages.value = []
  message.value = null
  progress.value = 0
  metaInfo.value = null
  if (mode.value === 'privacy' && file.value) inspectMeta()
}

// 隐私清理：读出当前 PDF 的元数据摘要（用于「将清除的项目」对照）
async function inspectMeta() {
  if (!file.value) return
  metaLoading.value = true
  try {
    const bytes = new Uint8Array(await file.value.arrayBuffer())
    metaInfo.value = await summarizePdfMeta(bytes)
  } catch (e) {
    metaInfo.value = null
    const code = e && e.code
    message.value = { type: 'err', text: code === 'pdfEncrypted' ? T('ui.pdftools.errEncrypted') : T('ui.pdftools.errClean') + (e.message || e) }
  } finally {
    metaLoading.value = false
  }
}

// 跨工具工作流：接收上一步传来的文件（图片/PDF）
onMounted(() => {
  const pending = consumePending()
  if (pending && pending.files.length) {
    onFiles(pending.files)
    pushToast('info', T('ui.pdftools.msgLoaded', { name: pending.from, n: pending.files.length }))
  }
})

// 切换模式到隐私清理且已有文件时补读元数据；切换模式清掉旧结果与提示
watch(mode, (m) => {
  message.value = null
  result.value = null
  splitParts.value = []
  pages.value = []
  if (m === 'privacy' && file.value && !metaInfo.value) inspectMeta()
})

async function compress() {
  if (!file.value) return
  busy.value = true
  message.value = { type: 'info', text: T('ui.pdftools.compressing') }
  try {
    const { blob, name, inSize, outSize } = await compressPdf(file.value)
    result.value = { blob, name }
    const warn = outSize >= inSize ? T('ui.pdftools.limited') : ''
    message.value = {
      type: 'ok',
      text: T('ui.pdftools.msgCompressed', { out: formatSize(outSize), orig: formatSize(inSize), warn }),
    }
  } catch (e) {
    message.value = { type: 'err', text: T('ui.pdftools.errCompress') + (e.message || e) }
  } finally {
    busy.value = false
  }
}

// PDF 预览：pdf.js 逐页渲染为图像（本地，不出户）
async function preview() {
  if (!file.value) return
  busy.value = true
  message.value = { type: 'info', text: T('ui.pdftools.parsing') }
  try {
    const pdfjs = await import('pdfjs-dist')
    const { ensurePdfWorker } = await import('../../lib/pdfworker.js')
    await ensurePdfWorker()
    const data = new Uint8Array(await file.value.arrayBuffer())
    const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise
    const out = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const viewport = page.getViewport({ scale: 1.2 })
      const canvas = document.createElement('canvas')
      canvas.width = viewport.width
      canvas.height = viewport.height
      const ctx = canvas.getContext('2d')
      await page.render({ canvasContext: ctx, viewport }).promise
      out.push({ url: canvas.toDataURL('image/png'), w: Math.round(viewport.width), h: Math.round(viewport.height), label: T('ui.pdftools.pageLabel', { n: i }) })
    }
    pages.value = out
    message.value = { type: 'ok', text: T('ui.pdftools.msgPages', { n: doc.numPages }) }
  } catch (e) {
    message.value = { type: 'err', text: T('ui.pdftools.errPreview') + (e.message || e) }
  } finally {
    busy.value = false
  }
}

async function merge() {
  if (files.value.length < 2) {
    message.value = { type: 'err', text: T('ui.pdftools.errMergeMin') }
    return
  }
  busy.value = true
  progress.value = 0
  message.value = { type: 'info', text: T('ui.pdftools.merging') }
  try {
    const { blob, name, count, size } = await mergePdf(files.value, { onprogress: (p) => (progress.value = p) })
    result.value = { blob, name }
    message.value = { type: 'ok', text: T('ui.pdftools.msgMerged', { n: count, size: formatSize(size) }) }
  } catch (e) {
    message.value = { type: 'err', text: T('ui.pdftools.errMerge') + (e.message || e) }
  } finally {
    busy.value = false
  }
}

async function split() {
  if (!file.value) return
  busy.value = true
  progress.value = 0
  message.value = { type: 'info', text: T('ui.pdftools.splitting') }
  try {
    splitParts.value = await splitPdf(file.value, { onprogress: (p) => (progress.value = p) })
    message.value = { type: 'ok', text: T('ui.pdftools.msgSplit', { n: splitParts.value.length }) }
  } catch (e) {
    message.value = { type: 'err', text: T('ui.pdftools.errSplit') + (e.message || e) }
  } finally {
    busy.value = false
  }
}

async function extract() {
  if (!file.value) return
  if (!pageRange.value.trim()) {
    message.value = { type: 'err', text: T('ui.pdftools.errExtract') + T('ui.pdftools.rangeLabel') }
    return
  }
  busy.value = true
  progress.value = 0
  message.value = { type: 'info', text: T('ui.pdftools.parsing') }
  try {
    const r = await extractPdfPages(file.value, pageRange.value, { onprogress: (p) => (progress.value = p) })
    result.value = { blob: r.blob, name: r.name }
    message.value = { type: 'ok', text: T('ui.pdftools.msgExtracted', { n: r.pages.length, total: r.total }) }
  } catch (e) {
    message.value = { type: 'err', text: T('ui.pdftools.errExtract') + (e.message || e) }
  } finally {
    busy.value = false
  }
}

// B1 清元数据：Info + XMP 全清，页面内容/书签/表单保持原样
async function cleanMeta() {
  if (!file.value) return
  busy.value = true
  message.value = { type: 'info', text: T('ui.pdftools.cleaning') }
  try {
    const bytes = new Uint8Array(await file.value.arrayBuffer())
    const out = await cleanPdfMeta(bytes)
    result.value = { blob: new Blob([out], { type: 'application/pdf' }), name: file.value.name.replace(/\.pdf$/i, '') + '-clean.pdf' }
    message.value = { type: 'ok', text: T('ui.pdftools.msgCleaned', { name: result.value.name, size: formatSize(out.length) }) }
  } catch (e) {
    message.value = { type: 'err', text: e && e.code === 'pdfEncrypted' ? T('ui.pdftools.errEncrypted') : T('ui.pdftools.errClean') + (e.message || e) }
  } finally {
    busy.value = false
  }
}

// B2 加密：qpdf WASM（AES-256 默认），空密码即仅锁权限位
async function encryptPdf() {
  if (!file.value) return
  busy.value = true
  message.value = { type: 'info', text: T('ui.pdftools.encrypting') }
  try {
    const bytes = new Uint8Array(await file.value.arrayBuffer())
    const out = await qpdfEncrypt(bytes, {
      user: encryptUser.value,
      owner: encryptOwner.value,
      bits: 256,
      allowPrint: allowPrint.value,
      allowExtract: allowExtract.value,
      allowModify: allowModify.value,
    })
    result.value = { blob: new Blob([out], { type: 'application/pdf' }), name: file.value.name.replace(/\.pdf$/i, '') + '-locked.pdf' }
    const note = encryptUser.value ? T('ui.pdftools.encryptPwdNote') : T('ui.pdftools.encryptNoPwdNote')
    message.value = { type: 'ok', text: T('ui.pdftools.msgEncrypted', { name: result.value.name, size: formatSize(out.length), note }) }
  } catch (e) {
    message.value = { type: 'err', text: T('ui.pdftools.errEncrypt') + (e && e.code === 'pdfEncryptFailed' ? T('ui.pdftools.errEncryptHint') : (e.message || e)) }
  } finally {
    busy.value = false
  }
}

function download() {
  if (result.value) downloadBlob(result.value.blob, result.value.name)
}
function downloadPart(p) {
  downloadBlob(p.blob, p.name)
}
// 后台队列：把当前 PDF 投递到全局任务中心（仅压缩模式提供入口）。
function enqueueTask() {
  if (!file.value) return
  enqueue({
    tool: 'pdf-compress', engine: 'pdf', label: T('ui.pdftools.pageTitle'),
    files: [file.value],
    params: {},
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
  <h1 v-if="!locked" class="page-title">{{ T('ui.pdftools.pageTitle') }}</h1>
  <p v-if="!locked" class="page-sub">{{ T('ui.pdftools.sub') }}</p>

  <HelpTip :title="T('ui.pdftools.helpTitle')" icon="bi-file-earmark-pdf">
    <ul>
      <li><b>{{ T('ui.pdftools.tabCompress') }}</b>：{{ T('ui.pdftools.helpCompress') }}</li>
      <li><b>{{ T('ui.pdftools.tabPreview') }}</b>：{{ T('ui.pdftools.helpPreview') }}</li>
      <li><b>{{ T('ui.pdftools.tabMerge') }}</b>：{{ T('ui.pdftools.helpMerge') }}</li>
      <li><b>{{ T('ui.pdftools.tabSplit') }}</b>：{{ T('ui.pdftools.helpSplit') }}</li>
      <li><b>{{ T('ui.pdftools.tabExtract') }}</b>：{{ T('ui.pdftools.helpExtract') }}</li>
      <li><b>{{ T('ui.pdftools.tabPrivacy') }}</b>：{{ T('ui.pdftools.helpPrivacy') }}</li>
      <li><b>{{ T('ui.pdftools.tabEncrypt') }}</b>：{{ T('ui.pdftools.helpEncrypt') }}</li>
    </ul>
  </HelpTip>

  <div v-if="!locked" class="tabs">
    <button :class="{ active: mode === 'compress' }" @click="mode = 'compress'">{{ T('ui.pdftools.tabCompress') }}</button>
    <button :class="{ active: mode === 'preview' }" @click="mode = 'preview'">{{ T('ui.pdftools.tabPreview') }}</button>
    <button :class="{ active: mode === 'merge' }" @click="mode = 'merge'">{{ T('ui.pdftools.tabMerge') }}</button>
    <button :class="{ active: mode === 'split' }" @click="mode = 'split'">{{ T('ui.pdftools.tabSplit') }}</button>
    <button :class="{ active: mode === 'extract' }" @click="mode = 'extract'">{{ T('ui.pdftools.tabExtract') }}</button>
    <button :class="{ active: mode === 'privacy' }" @click="mode = 'privacy'" data-testid="pdf-tab-privacy">{{ T('ui.pdftools.tabPrivacy') }}</button>
    <button :class="{ active: mode === 'encrypt' }" @click="mode = 'encrypt'" data-testid="pdf-tab-encrypt">{{ T('ui.pdftools.tabEncrypt') }}</button>
  </div>

  <!-- 压缩 / 预览 / 合并 / 提取 / 拆分：统一骨架 A（左文件，右参数与固定主操作） -->
  <template v-if="mode === 'compress'">
    <button type="button" class="param-summary" @click="sheetOpen = true">
      <i class="bi bi-sliders"></i><span>{{ T('shell.paramTitle') }}：</span><b>{{ paramSummary }}</b><i class="bi bi-chevron-down" style="margin-left:auto"></i>
    </button>
    <div class="a-grid">
      <div class="panel">
        <DropZone :multiple="false" accept=".pdf" single="PDF" :hint="T('ui.pdftools.dropHint')" formats=".PDF"  :picked="mode === 'merge' ? files : (file ? [file] : [])" @clear="onFiles([])" @files="onFiles" />
        <div v-if="!file" class="empty-state"><i class="bi bi-file-earmark-pdf"></i>{{ T('shell.emptyPick') }}</div>
        <div v-if="result" class="msg ok">{{ T('ui.pdftools.generated', { name: result.name }) }}</div>
        <button v-if="result" class="btn green" @click="download"><i class="bi bi-download"></i> {{ T('ui.pdftools.btnDownload', { name: result.name }) }}</button>
        <NextSteps v-if="result" from="/pdf-compress" :files="[result]" />
      </div>
      <div class="panel a-params">
        <h3 class="sec-title"><i class="bi bi-sliders"></i> {{ T('shell.paramTitle') }}</h3>
        <p class="hint">{{ fileLabel }}</p>
        <p v-if="!file" class="hint">{{ T('shell.emptyPick') }}</p>
        <button class="btn a-submit" :disabled="busy || !file" @click="compress"><i class="bi bi-file-earmark-pdf"></i> {{ T('ui.pdftools.btnCompress') }}</button>
        <button class="btn btn-queue" data-testid="pdf-add-queue" :disabled="busy || !file" @click="enqueueTask"><i class="bi bi-clock-history"></i> {{ T('taskCenter.addToQueue') }}</button>
      </div>
    </div>
    <div class="sticky-action">
      <button class="btn" :disabled="busy || !file" @click="compress"><i class="bi bi-file-earmark-pdf"></i> {{ T('ui.pdftools.btnCompress') }}</button>
    </div>
  </template>

  <!-- 预览 -->
  <template v-else-if="mode === 'preview'">
    <button type="button" class="param-summary" @click="sheetOpen = true">
      <i class="bi bi-sliders"></i><span>{{ T('shell.paramTitle') }}：</span><b>{{ paramSummary }}</b><i class="bi bi-chevron-down" style="margin-left:auto"></i>
    </button>
    <div class="a-grid">
      <div class="panel">
        <DropZone :multiple="false" accept=".pdf" single="PDF" :hint="T('ui.pdftools.dropHint')" formats=".PDF"  :picked="mode === 'merge' ? files : (file ? [file] : [])" @clear="onFiles([])" @files="onFiles" />
        <div v-if="!file" class="empty-state"><i class="bi bi-file-earmark-pdf"></i>{{ T('shell.emptyPick') }}</div>
        <div v-if="pages.length" class="pdf-pages">
          <figure v-for="p in pages" :key="p.label">
            <img :src="p.url" :alt="p.label" :style="{ width: Math.min(p.w, 520) + 'px' }" />
            <figcaption>{{ p.label }} · {{ p.w }}×{{ p.h }}</figcaption>
          </figure>
        </div>
      </div>
      <div class="panel a-params">
        <h3 class="sec-title"><i class="bi bi-sliders"></i> {{ T('shell.paramTitle') }}</h3>
        <p class="hint">{{ fileLabel }}</p>
        <button class="btn a-submit" :disabled="busy || !file" @click="preview"><i class="bi bi-eye"></i> {{ T('ui.pdftools.btnPreview') }}</button>
      </div>
    </div>
    <div class="sticky-action">
      <button class="btn" :disabled="busy || !file" @click="preview"><i class="bi bi-eye"></i> {{ T('ui.pdftools.btnPreview') }}</button>
    </div>
  </template>

  <!-- 合并 -->
  <template v-else-if="mode === 'merge'">
    <button type="button" class="param-summary" @click="sheetOpen = true">
      <i class="bi bi-sliders"></i><span>{{ T('shell.paramTitle') }}：</span><b>{{ paramSummary }}</b><i class="bi bi-chevron-down" style="margin-left:auto"></i>
    </button>
    <div class="a-grid">
      <div class="panel">
        <DropZone multiple accept=".pdf" single="PDF" :hint="T('ui.pdftools.mergeDropHint')" formats=".PDF"  :picked="mode === 'merge' ? files : (file ? [file] : [])" @clear="onFiles([])" @files="onFiles" />
        <ul v-if="files.length" class="files">
          <li v-for="f in files" :key="f.name + f.size"><i class="bi bi-file-earmark-pdf"></i><span class="name">{{ f.name }}</span><span class="size">{{ formatSize(f.size) }}</span></li>
        </ul>
        <div v-if="result" class="msg ok">{{ T('ui.pdftools.generated', { name: result.name }) }}</div>
        <button v-if="result" class="btn green" @click="download"><i class="bi bi-download"></i> {{ T('ui.pdftools.btnDownload', { name: result.name }) }}</button>
        <NextSteps v-if="result" from="/pdf-compress" :files="[result]" />
      </div>
      <div class="panel a-params">
        <h3 class="sec-title"><i class="bi bi-sliders"></i> {{ T('shell.paramTitle') }}</h3>
        <p class="hint">{{ T('ui.pdftools.mergeDropHint') }}</p>
        <button class="btn a-submit" :disabled="busy || files.length < 2" @click="merge"><i class="bi bi-intersect"></i> {{ T('ui.pdftools.btnMerge', { n: files.length }) }}</button>
      </div>
    </div>
    <div class="sticky-action">
      <button class="btn" :disabled="busy || files.length < 2" @click="merge"><i class="bi bi-intersect"></i> {{ T('ui.pdftools.btnMerge', { n: files.length }) }}</button>
    </div>
  </template>

  <!-- 按页提取 -->
  <template v-else-if="mode === 'extract'">
    <button type="button" class="param-summary" @click="sheetOpen = true">
      <i class="bi bi-sliders"></i><span>{{ T('shell.paramTitle') }}：</span><b>{{ paramSummary }}</b><i class="bi bi-chevron-down" style="margin-left:auto"></i>
    </button>
    <div class="a-grid">
      <div class="panel">
        <DropZone :multiple="false" accept=".pdf" single="PDF" :hint="T('ui.pdftools.dropHint')" formats=".PDF"  :picked="mode === 'merge' ? files : (file ? [file] : [])" @clear="onFiles([])" @files="onFiles" />
        <div v-if="!file" class="empty-state"><i class="bi bi-file-earmark-pdf"></i>{{ T('shell.emptyPick') }}</div>
        <div v-if="result" class="msg ok">{{ T('ui.pdftools.generated', { name: result.name }) }}</div>
        <button v-if="result" class="btn green" @click="download"><i class="bi bi-download"></i> {{ T('ui.pdftools.btnDownload', { name: result.name }) }}</button>
        <NextSteps v-if="result" from="/pdf-compress" :files="[result]" />
      </div>
      <div class="panel a-params">
        <h3 class="sec-title"><i class="bi bi-sliders"></i> {{ T('shell.paramTitle') }}</h3>
        <p class="hint">{{ fileLabel }}</p>
        <div class="field">
          <label>{{ T('ui.pdftools.rangeLabel') }}</label>
          <input v-model="pageRange" :placeholder="T('ui.pdftools.rangePh')" style="width:100%" data-testid="pdf-range" />
        </div>
        <button class="btn a-submit" :disabled="busy || !pageRange.trim()" @click="extract"><i class="bi bi-file-earmark-plus"></i> {{ T('ui.pdftools.btnExtract') }}</button>
      </div>
    </div>
    <div class="sticky-action">
      <button class="btn" :disabled="busy || !pageRange.trim()" @click="extract"><i class="bi bi-file-earmark-plus"></i> {{ T('ui.pdftools.btnExtract') }}</button>
    </div>
  </template>

  <!-- 清元数据（B1） -->
  <template v-else-if="mode === 'privacy'">
    <button type="button" class="param-summary" @click="sheetOpen = true">
      <i class="bi bi-sliders"></i><span>{{ T('shell.paramTitle') }}：</span><b>{{ paramSummary }}</b><i class="bi bi-chevron-down" style="margin-left:auto"></i>
    </button>
    <div class="a-grid">
      <div class="panel">
        <DropZone :multiple="false" accept=".pdf" single="PDF" :hint="T('ui.pdftools.dropHint')" formats=".PDF"  :picked="mode === 'merge' ? files : (file ? [file] : [])" @clear="onFiles([])" @files="onFiles" />
        <div v-if="!file" class="empty-state"><i class="bi bi-file-earmark-pdf"></i>{{ T('shell.emptyPick') }}</div>
        <div v-if="metaInfo" class="meta-list" data-testid="pdf-meta-list">
          <p class="hint">{{ T('ui.pdftools.privacyFound') }}</p>
          <ul class="files">
            <li v-for="row in [
              { on: metaInfo.title, k: 'metaTitle', v: metaInfo.title },
              { on: metaInfo.author, k: 'metaAuthor', v: metaInfo.author },
              { on: metaInfo.subject, k: 'metaSubject', v: metaInfo.subject },
              { on: metaInfo.keywords, k: 'metaKeywords', v: metaInfo.keywords },
              { on: metaInfo.creator, k: 'metaCreator', v: metaInfo.creator },
              { on: metaInfo.producer, k: 'metaProducer', v: metaInfo.producer },
              { on: metaInfo.custom.length, k: 'metaCustom', v: metaInfo.custom.map((c) => c.key).join(', ') },
            ].filter((r) => r.on)" :key="row.k">
              <i class="bi bi-tag"></i><span class="name">{{ T('ui.pdftools.' + row.k) }}：{{ row.v }}</span>
            </li>
            <li v-if="metaInfo.hasXmp"><i class="bi bi-file-earmark-binary"></i><span class="name">{{ T('ui.pdftools.privacyXmp') }}</span></li>
          </ul>
          <p v-if="!metaInfo.title && !metaInfo.author && !metaInfo.subject && !metaInfo.keywords && !metaInfo.creator && !metaInfo.custom.length && !metaInfo.hasXmp" class="hint">{{ T('ui.pdftools.privacyNone') }}</p>
        </div>
        <div v-if="result" class="msg ok">{{ T('ui.pdftools.generated', { name: result.name }) }}</div>
        <button v-if="result" class="btn green" @click="download"><i class="bi bi-download"></i> {{ T('ui.pdftools.btnDownload', { name: result.name }) }}</button>
        <NextSteps v-if="result" from="/pdf-compress" :files="[result]" />
      </div>
      <div class="panel a-params">
        <h3 class="sec-title"><i class="bi bi-shield-slash"></i> {{ T('shell.paramTitle') }}</h3>
        <p class="hint">{{ fileLabel }}</p>
        <p class="hint">{{ T('ui.pdftools.privacyTip') }}</p>
        <button class="btn a-submit" :disabled="busy || !file || metaLoading" data-testid="pdf-clean-meta" @click="cleanMeta"><i class="bi bi-shield-slash"></i> {{ T('ui.pdftools.btnClean') }}</button>
      </div>
    </div>
    <div class="sticky-action">
      <button class="btn" :disabled="busy || !file || metaLoading" @click="cleanMeta"><i class="bi bi-shield-slash"></i> {{ T('ui.pdftools.btnClean') }}</button>
    </div>
  </template>

  <!-- 加密（B2） -->
  <template v-else-if="mode === 'encrypt'">
    <button type="button" class="param-summary" @click="sheetOpen = true">
      <i class="bi bi-sliders"></i><span>{{ T('shell.paramTitle') }}：</span><b>{{ paramSummary }}</b><i class="bi bi-chevron-down" style="margin-left:auto"></i>
    </button>
    <div class="a-grid">
      <div class="panel">
        <DropZone :multiple="false" accept=".pdf" single="PDF" :hint="T('ui.pdftools.dropHint')" formats=".PDF"  :picked="mode === 'merge' ? files : (file ? [file] : [])" @clear="onFiles([])" @files="onFiles" />
        <div v-if="!file" class="empty-state"><i class="bi bi-file-earmark-pdf"></i>{{ T('shell.emptyPick') }}</div>
        <div v-if="result" class="msg ok">{{ T('ui.pdftools.generated', { name: result.name }) }}</div>
        <button v-if="result" class="btn green" @click="download"><i class="bi bi-download"></i> {{ T('ui.pdftools.btnDownload', { name: result.name }) }}</button>
        <NextSteps v-if="result" from="/pdf-compress" :files="[result]" />
      </div>
      <div class="panel a-params">
        <h3 class="sec-title"><i class="bi bi-lock"></i> {{ T('shell.paramTitle') }}</h3>
        <p class="hint">{{ fileLabel }}</p>
        <div class="field">
          <label>{{ T('ui.pdftools.userPassword') }}</label>
          <input v-model="encryptUser" type="password" autocomplete="new-password" :placeholder="T('ui.pdftools.userPasswordPh')" style="width:100%" data-testid="pdf-enc-user" />
        </div>
        <div class="field">
          <label>{{ T('ui.pdftools.ownerPassword') }}</label>
          <input v-model="encryptOwner" type="password" autocomplete="new-password" :placeholder="T('ui.pdftools.ownerPasswordPh')" style="width:100%" data-testid="pdf-enc-owner" />
        </div>
        <label class="check-row"><input type="checkbox" v-model="allowPrint" /> <span>{{ T('ui.pdftools.allowPrint') }}</span></label>
        <label class="check-row"><input type="checkbox" v-model="allowExtract" /> <span>{{ T('ui.pdftools.allowExtract') }}</span></label>
        <label class="check-row"><input type="checkbox" v-model="allowModify" /> <span>{{ T('ui.pdftools.allowModify') }}</span></label>
        <p class="hint">{{ T('ui.pdftools.encryptTip') }}</p>
        <button class="btn a-submit" :disabled="busy || !file" data-testid="pdf-encrypt" @click="encryptPdf"><i class="bi bi-lock"></i> {{ T('ui.pdftools.btnEncrypt') }}</button>
      </div>
    </div>
    <div class="sticky-action">
      <button class="btn" :disabled="busy || !file" @click="encryptPdf"><i class="bi bi-lock"></i> {{ T('ui.pdftools.btnEncrypt') }}</button>
    </div>
  </template>

  <!-- 拆分 -->
  <template v-else>
    <button type="button" class="param-summary" @click="sheetOpen = true">
      <i class="bi bi-sliders"></i><span>{{ T('shell.paramTitle') }}：</span><b>{{ paramSummary }}</b><i class="bi bi-chevron-down" style="margin-left:auto"></i>
    </button>
    <div class="a-grid">
      <div class="panel">
        <DropZone :multiple="false" accept=".pdf" single="PDF" :hint="T('ui.pdftools.dropHint')" formats=".PDF"  :picked="mode === 'merge' ? files : (file ? [file] : [])" @clear="onFiles([])" @files="onFiles" />
        <div v-if="!file" class="empty-state"><i class="bi bi-file-earmark-pdf"></i>{{ T('shell.emptyPick') }}</div>
        <ul v-if="splitParts.length" class="files">
          <li v-for="p in splitParts" :key="p.name"><i class="bi bi-file-earmark-pdf"></i><span class="name">{{ p.name }}</span><button class="btn ghost" style="padding:4px 9px" @click="downloadPart(p)"><i class="bi bi-download"></i></button></li>
        </ul>
      </div>
      <div class="panel a-params">
        <h3 class="sec-title"><i class="bi bi-sliders"></i> {{ T('shell.paramTitle') }}</h3>
        <p class="hint">{{ fileLabel }}</p>
        <button class="btn a-submit" :disabled="busy || !file" @click="split"><i class="bi bi-scissors"></i> {{ T('ui.pdftools.btnSplit') }}</button>
      </div>
    </div>
    <div class="sticky-action">
      <button class="btn" :disabled="busy || !file" @click="split"><i class="bi bi-scissors"></i> {{ T('ui.pdftools.btnSplit') }}</button>
    </div>
  </template>

  <!-- 移动端参数抽屉：与当前模式一一对应，避免出现点开是空白的抽屉 -->
  <MobileSheet v-model:open="sheetOpen" :title="T('shell.paramTitle')">
    <p class="hint">{{ paramSummary }}</p>
    <div v-if="mode === 'extract'" class="field">
      <label>{{ T('ui.pdftools.rangeLabel') }}</label>
      <input v-model="pageRange" :placeholder="T('ui.pdftools.rangePh')" style="width:100%" />
    </div>
    <template v-if="mode === 'encrypt'">
      <div class="field">
        <label>{{ T('ui.pdftools.userPassword') }}</label>
        <input v-model="encryptUser" type="password" autocomplete="new-password" :placeholder="T('ui.pdftools.userPasswordPh')" style="width:100%" />
      </div>
      <div class="field">
        <label>{{ T('ui.pdftools.ownerPassword') }}</label>
        <input v-model="encryptOwner" type="password" autocomplete="new-password" :placeholder="T('ui.pdftools.ownerPasswordPh')" style="width:100%" />
      </div>
      <label class="check-row"><input type="checkbox" v-model="allowPrint" /> <span>{{ T('ui.pdftools.allowPrint') }}</span></label>
      <label class="check-row"><input type="checkbox" v-model="allowExtract" /> <span>{{ T('ui.pdftools.allowExtract') }}</span></label>
      <label class="check-row"><input type="checkbox" v-model="allowModify" /> <span>{{ T('ui.pdftools.allowModify') }}</span></label>
    </template>
    <button v-if="mode === 'privacy'" class="btn" :disabled="busy || !file || metaLoading" @click="sheetOpen = false; cleanMeta()">{{ T('ui.pdftools.btnClean') }}</button>
    <button v-if="mode === 'encrypt'" class="btn" :disabled="busy || !file" @click="sheetOpen = false; encryptPdf()">{{ T('ui.pdftools.btnEncrypt') }}</button>
    <button v-if="mode === 'compress'" class="btn" :disabled="busy || !file" @click="sheetOpen = false; enqueueTask()">{{ T('taskCenter.addToQueue') }}</button>
  </MobileSheet>

  <div v-if="busy || progress" class="progress"><span :style="{ width: progress + '%' }"></span></div>
  <div class="row wrap" style="margin:10px 0 0">
    <StatusPill v-if="busy" state="working" :label="progress ? T('ui.pdftools.stWorking', { n: progress }) : T('ui.pdftools.stBusy')" />
    <StatusPill v-else-if="result" state="done" :label="T('ui.pdftools.resultReady')" />
    <StatusPill v-else-if="message && message.type === 'err'" state="error" :label="message.text" />
  </div>
  <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
</template>

<style scoped>
.meta-list { margin-top: 12px; }
.check-row { display: flex; align-items: center; gap: 8px; font-size: 13px; margin: 8px 0; cursor: pointer; }
.pdf-pages {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  margin-top: 14px;
}
.pdf-pages figure {
  margin: 0;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 8px;
  background: #fff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.06);
}
.sec-title { font-size: 14px; margin: 0 0 12px; display: flex; align-items: center; gap: 7px; }
.a-params .btn-queue { width: 100%; margin-top: 8px; }
.pdf-pages figcaption {
  font-size: 12px;
  color: var(--muted);
  text-align: center;
  margin-top: 6px;
}
</style>
