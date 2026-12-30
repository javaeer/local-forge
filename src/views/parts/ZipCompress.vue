<script setup>
import { onMounted as _onMountedStaged } from 'vue'
import { consumeStagedFiles } from '../../lib/drop-files.js'
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { saveResume, getResume } from '../../lib/resume.js'
import DropZone from '../../components/DropZone.vue'
import HelpTip from '../../components/HelpTip.vue'
import MobileSheet from '../../components/MobileSheet.vue'
import StatusPill from '../../components/StatusPill.vue'
import NextSteps from '../../components/NextSteps.vue'
import { createZipVolumes } from '../../lib/archive.js'
import { formatSize, downloadBlob } from '../../utils.js'
import { consumePending } from '../../lib/workflow.js'
import { pushToast } from '../../lib/toast.js'
import { T } from '../../lib/i18n.dev.js'
import { enqueue } from '../../lib/task-store.js'

const route = useRoute()
const props = defineProps({ locked: { type: Boolean, default: false }, preset: { type: String, default: '' } })
const files = ref([])
const password = ref('')
const level = ref(6)
const splitSize = ref(0) // MB，0 = 不拆分
const outputName = ref('') // 空 = archive.zip
const progress = ref(0)
const busy = ref(false)
const result = ref(null)
const volumes = ref([])
const resultName = ref('archive.zip')
const message = ref(null)
const sheetOpen = ref(false)
const paramSummary = computed(() => [T('views.zipCompress.level' + ['Store','Fast','Standard','Best'][level.value]), splitSize.value ? splitSize.value + ' MB' : '', password.value ? T('views.zipCompress.encNote') : ''].filter(Boolean).join(' · '))

// 输出文件名：去路径、补 .zip 后缀、防呆空值
function resolvedName() {
  let n = (outputName.value || '').trim().replace(/[\\/:*?"<>|]/g, '')
  if (!n) return 'archive.zip'
  return /\.zip$/i.test(n) ? n : n + '.zip'
}

onMounted(() => {
  // 可恢复任务：query 显式指定优先；否则恢复上次设置（仅选项，不含文件）。
  const snap = getResume('/zip-compress')
  if (snap && snap.settings) {
    const s = snap.settings
    if (typeof s.level === 'number') level.value = s.level
    if (typeof s.splitSize === 'number') splitSize.value = s.splitSize
  }
  if (route.query.split) splitSize.value = 100
  if (route.query.password) password.value = '' // 聚焦密码
  if (props.preset === 'split') splitSize.value = 100
  if (props.preset === 'password') password.value = ''
  // 跨工具工作流：接收上一步传来的文件
  const pending = consumePending()
  if (pending && pending.files.length) {
    onFiles(pending.files)
    pushToast('info', T('views.zipCompress.toastLoaded', { from: pending.from, n: pending.files.length }))
  }
})

// 设置快照：仅可序列化选项；不监听 files（绝不存文件字节/文件名以外的东西）。
watch([level, splitSize], () => {
  saveResume({
    toolId: '/zip-compress', route: '/zip-compress',
    settings: { level: level.value, splitSize: splitSize.value },
  })
})

// 累积去重：按 相对路径 + 大小 + 修改时间 作为身份，重复拖入不再追加
function onClearPicked() {
  files.value = []
  result.value = null
  volumes.value = []
  message.value = null
}
function onFiles(list) {
  const seen = new Set(files.value.map(fileKey))
  let added = 0
  for (const f of list) {
    const k = fileKey(f)
    if (seen.has(k)) continue
    seen.add(k)
    files.value.push(f)
    added++
  }
  result.value = null
  volumes.value = []
  message.value = added
    ? { type: 'info', text: T('views.zipCompress.toastAdded', { n: added }) }
    : null
}
function fileKey(f) {
  return `${f.webkitRelativePath || f.name}|${f.size}|${f.lastModified || 0}`
}
function removeAt(i) { files.value.splice(i, 1); result.value = null; volumes.value = [] }
function clearAll() { files.value = []; result.value = null; volumes.value = []; message.value = null }

async function compress() {
  if (!files.value.length) return
  busy.value = true
  progress.value = 0
  message.value = { type: 'info', text: T('views.zipCompress.msgCompressing') }
  try {
    const vols = await createZipVolumes(files.value, {
      password: password.value,
      level: level.value,
      volumeSize: splitSize.value ? splitSize.value * 1024 * 1024 : 0,
      outputName: resolvedName(),
      onprogress: (p) => (progress.value = p),
    })
    volumes.value = vols
    result.value = vols.length === 1 ? vols[0].blob : null
    resultName.value = vols[0].name
    const totalSize = vols.reduce((n, v) => n + v.blob.size, 0)
    const pwPart = password.value ? T('views.zipCompress.encNote') : ''
    const splitPart = splitSize.value ? T('views.zipCompress.splitNote', { n: vols.length }) : ''
    const oversize = vols[0]?.oversize || []
    message.value = {
      type: 'ok',
      text: T('views.zipCompress.msgDone', { size: formatSize(totalSize), pw: pwPart, split: splitPart }) +
        (oversize.length ? ' ' + T('views.zipCompress.oversizeNote', { n: oversize.length }) : ''),
    }
  } catch (e) {
    message.value = { type: 'err', text: T('views.zipCompress.msgFail', { msg: e.message || e }) }
  } finally {
    busy.value = false
  }
}
function download() {
  if (result.value) downloadBlob(result.value, resultName.value)
}
function downloadVolume(v) { downloadBlob(v.blob, v.name) }
// 后台队列：把当前文件与参数投递到全局任务中心，任务脱离本页继续跑。
function enqueueTask() {
  if (!files.value.length) return
  enqueue({
    tool: 'zip-pack', engine: 'zip', label: T('views.zipCompress.title'),
    files: files.value.slice(),
    params: {
      password: password.value, level: level.value,
      splitSize: splitSize.value, outputName: resolvedName(),
    },
  })
  pushToast('info', T('taskCenter.queuedToast'))
}

_onMountedStaged(() => {
  const staged = consumeStagedFiles()
  if (staged && staged.length) onFiles(staged)
})
</script>

<template>
  <h1 v-if="!locked" class="page-title">{{ T('views.zipCompress.title') }}</h1>
  <p v-if="!locked" class="page-sub">{{ T('views.zipCompress.sub') }}</p>

  <HelpTip :title="T('views.zipCompress.helpTitle')" icon="bi-steps">
    <div v-safe-html="T('views.zipCompress.help')"></div>
  </HelpTip>

  <DropZone expandDirs :single="T('views.zipCompress.dropSingle')" :hint="T('views.zipCompress.dropHint')" :formats="T('views.zipCompress.dropFormats')"  :picked="files" @clear="onClearPicked" @files="onFiles" />

  <button type="button" class="param-summary" @click="sheetOpen = true">
    <i class="bi bi-sliders"></i><span>{{ T('shell.paramTitle') }}：</span><b>{{ paramSummary }}</b><i class="bi bi-chevron-down" style="margin-left:auto"></i>
  </button>

  <div class="a-grid">
    <div class="panel">
      <div v-if="files.length" class="row wrap" style="margin-top:0">
        <StatusPill v-if="busy" state="working" :label="T('views.zipCompress.statusWorking')" />
        <StatusPill v-else-if="volumes.length" state="done" :label="T('views.zipCompress.statusDone')" />
        <StatusPill v-else-if="message && message.type === 'err'" state="error" :label="message.text" />
        <span class="file-count">{{ T('views.zipCompress.fileCount', { n: files.length }) }}</span>
        <button type="button" class="btn btn-sm" :disabled="busy" @click="clearAll">{{ T('views.zipCompress.clearAll') }}</button>
      </div>
      <div v-else class="empty-state"><i class="bi bi-folder-plus"></i>{{ T('shell.emptyPick') }}</div>

      <ul v-if="files.length" class="files">
        <li v-for="(f, i) in files" :key="fileKey(f)">
          <i class="bi bi-file-earmark"></i>
          <span class="name">{{ f.webkitRelativePath || f.name }}</span>
          <span class="size">{{ formatSize(f.size) }}</span>
          <button type="button" class="btn btn-sm" :disabled="busy" @click="removeAt(i)" :aria-label="T('views.zipCompress.remove')">×</button>
        </li>
      </ul>

      <div v-if="busy || progress" class="progress"><span :style="{ width: progress + '%' }"></span></div>
      <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>

      <button v-if="result" class="btn green" @click="download">
        <i class="bi bi-download"></i> {{ T('views.zipCompress.btnDownload') }} ({{ formatSize(result.size) }})
      </button>
      <div v-else-if="volumes.length > 1" class="vol-list">
        <button v-for="v in volumes" :key="v.name" class="btn green" @click="downloadVolume(v)">
          <i class="bi bi-download"></i> {{ v.name }} ({{ formatSize(v.blob.size) }})
        </button>
      </div>
      <NextSteps v-if="volumes.length" from="/zip-compress" :files="volumes.map((v) => ({ blob: v.blob, name: v.name }))" :title="T('views.zipCompress.nextTitle')" />
    </div>

    <div class="panel a-params">
      <h3 class="sec-title"><i class="bi bi-sliders"></i> {{ T('shell.paramTitle') }}</h3>
      <div class="field">
        <label>{{ T('views.zipCompress.levelLabel') }}</label>
        <select v-model="level">
          <option :value="0">{{ T('views.zipCompress.levelStore') }}</option>
          <option :value="1">{{ T('views.zipCompress.levelFast') }}</option>
          <option :value="6">{{ T('views.zipCompress.levelStandard') }}</option>
          <option :value="9">{{ T('views.zipCompress.levelBest') }}</option>
        </select>
      </div>
      <div class="field">
        <label>{{ T('views.zipCompress.pwdLabel') }}</label>
        <input type="password" v-model="password" :placeholder="T('views.zipCompress.pwdPh')" />
      </div>
      <div class="field">
        <label>{{ T('views.zipCompress.splitLabel') }}</label>
        <input type="number" min="0" v-model="splitSize" />
      </div>
      <div class="field">
        <label>{{ T('views.zipCompress.nameLabel') }}</label>
        <input type="text" v-model="outputName" :placeholder="T('views.zipCompress.namePh')" />
      </div>
      <p v-if="!files.length" class="hint">{{ T('shell.emptyPick') }}</p>
      <button class="btn a-submit" :disabled="busy || !files.length" @click="compress"><i class="bi bi-file-earmark-zip"></i> {{ T('views.zipCompress.btnCompress') }}</button>
      <button class="btn btn-queue" data-testid="zip-add-queue" :disabled="busy || !files.length" @click="enqueueTask"><i class="bi bi-clock-history"></i> {{ T('taskCenter.addToQueue') }}</button>
    </div>
  </div>

  <div class="sticky-action">
    <button class="btn" :disabled="busy || !files.length" @click="compress"><i class="bi bi-file-earmark-zip"></i> {{ T('views.zipCompress.btnCompress') }}</button>
  </div>

  <MobileSheet v-model:open="sheetOpen" :title="T('shell.paramTitle')">
    <div class="field">
      <label>{{ T('views.zipCompress.levelLabel') }}</label>
      <select v-model="level">
        <option :value="0">{{ T('views.zipCompress.levelStore') }}</option>
        <option :value="1">{{ T('views.zipCompress.levelFast') }}</option>
        <option :value="6">{{ T('views.zipCompress.levelStandard') }}</option>
        <option :value="9">{{ T('views.zipCompress.levelBest') }}</option>
      </select>
    </div>
    <div class="field">
      <label>{{ T('views.zipCompress.pwdLabel') }}</label>
      <input type="password" v-model="password" :placeholder="T('views.zipCompress.pwdPh')" />
    </div>
    <div class="field">
      <label>{{ T('views.zipCompress.splitLabel') }}</label>
      <input type="number" min="0" v-model="splitSize" />
    </div>
    <div class="field">
      <label>{{ T('views.zipCompress.nameLabel') }}</label>
      <input type="text" v-model="outputName" :placeholder="T('views.zipCompress.namePh')" />
    </div>
    <button class="btn" :disabled="busy || !files.length" @click="sheetOpen = false; enqueueTask()">{{ T('taskCenter.addToQueue') }}</button>
  </MobileSheet>
</template>

<style scoped>
.file-count { font-size: 13px; color: var(--muted); align-self: center; }
.files .btn { margin-left: auto; }
.vol-list { display: flex; flex-wrap: wrap; gap: 8px; }
.sec-title { font-size: 14px; margin: 0 0 12px; display: flex; align-items: center; gap: 7px; }
.a-params .btn-queue { width: 100%; margin-top: 8px; }
</style>
