<script setup>
import { onMounted as _onMountedStaged } from 'vue'
import { consumeStagedFiles } from '../../lib/drop-files.js'
import { ref } from 'vue'
import DropZone from '../../components/DropZone.vue'
import HelpTip from '../../components/HelpTip.vue'
import StatusPill from '../../components/StatusPill.vue'
import { extract, createZip } from '../../lib/archive.js'
import { carveZip, looksLikeZip } from '../../lib/ziprepair.js'
import { formatSize, downloadBlob, basename } from '../../utils.js'
import { T } from '../../lib/i18n.dev.js'
defineProps({ locked: { type: Boolean, default: false }, preset: { type: String, default: '' } })

const file = ref(null)
const entries = ref([])
const busy = ref(false)
const message = ref(null)
const recovered = ref(null)

function onFiles(list) {
  file.value = list[0] || null
  entries.value = []
  recovered.value = null
  message.value = null
}
async function packageEntries(list) {
  // 打包为修复后的 zip（统一入口：item 要么带 data 字节，要么是 zip.js entry 带 getBlob）
  const files = []
  for (const e of list) {
    const blob = e.data ? new Blob([e.data]) : await e.getBlob()
    files.push(new File([blob], basename(e.name)))
  }
  return createZip(files, {})
}
async function repair() {
  if (!file.value) return
  busy.value = true
  message.value = { type: 'info', text: T('views.repair.msgWorking') }
  try {
    let list = []
    // ZIP：先做文件头雕刻（绕过可能丢失/损坏的中央目录），CRC 校验通过才算可靠
    const bytes = new Uint8Array(await file.value.arrayBuffer())
    if (looksLikeZip(bytes)) {
      const carved = carveZip(bytes)
      if (carved.entries.length) {
        list = carved.entries
        const bad = carved.entries.filter((e) => !e.crcOk).length
        message.value = {
          type: 'ok',
          text: T('views.repair.msgCarved', { n: list.length, s: carved.skipped }) + (bad ? ' ' + T('views.repair.msgCrcBad', { b: bad }) : ''),
        }
      }
    }
    // 非 ZIP 或雕刻无结果：回退到 archive.js 的尽力解压
    if (!list.length) {
      list = await extract(file.value)
      if (list.length) message.value = { type: 'ok', text: T('views.repair.msgOk', { n: list.length }) }
    }
    entries.value = list
    if (list.length) {
      recovered.value = { blob: await packageEntries(list), name: 'repaired.zip' }
    } else if (!message.value || message.value.type === 'info') {
      message.value = { type: 'err', text: T('views.repair.msgEmpty') }
    }
  } catch (e) {
    message.value = { type: 'err', text: T('views.repair.msgFail', { msg: e.message || e }) }
  } finally {
    busy.value = false
  }
}
async function downloadOne(item) {
  const blob = item.data ? new Blob([item.data]) : await item.getBlob()
  downloadBlob(blob, basename(item.name))
}

// 首页智能拖放推荐落点：自动填入暂存文件（纯内存、60s 过期）
_onMountedStaged(() => {
  const staged = consumeStagedFiles()
  if (staged && staged.length) onFiles(staged)
})
</script>

<template>
  <h1 v-if="!locked" class="page-title">{{ T('views.repair.title') }}</h1>
  <p v-if="!locked" class="page-sub">{{ T('views.repair.sub') }}</p>

  <HelpTip :title="T('views.repair.helpTitle')" icon="bi-wrench" tone="warn">
    <div v-safe-html="T('views.repair.help')"></div>
  </HelpTip>

  <DropZone :multiple="false" :single="T('views.repair.dropSingle')" :hint="T('views.repair.dropHint')" :formats="T('views.repair.dropFormats')"  :picked="file ? [file] : []" @clear="onFiles([])" @files="onFiles" />

  <div v-if="file" class="panel">
    <div class="row wrap" style="margin-top:0">
      <StatusPill v-if="busy" state="working" :label="T('views.repair.statusWorking')" />
      <StatusPill v-else-if="recovered" state="done" :label="T('views.repair.statusDone')" />
      <StatusPill v-else-if="message && message.type === 'err'" state="error" :label="message.text" />
    </div>
    <button class="btn" :disabled="busy" @click="repair"><i class="bi bi-wrench"></i> {{ T('views.repair.btnRepair') }}</button>
    <ul v-if="entries.length" class="files">
      <li v-for="item in entries" :key="item.name + (item.offset || '')">
        <i class="bi bi-file-earmark"></i><span class="name">{{ item.name }}</span><span class="size">{{ formatSize(item.size) }}</span>
        <button class="btn ghost" style="padding:4px 9px" @click="downloadOne(item)"><i class="bi bi-download"></i></button>
      </li>
    </ul>
    <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
    <button v-if="recovered" class="btn green" @click="downloadBlob(recovered.blob, recovered.name)"><i class="bi bi-download"></i> {{ T('views.repair.btnDownloadRepaired') }}</button>
  </div>
</template>
