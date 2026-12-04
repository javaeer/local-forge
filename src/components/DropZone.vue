<script setup>
import { ref, computed } from 'vue'
import { T } from '../lib/i18n.dev.js'

const props = defineProps({
  multiple: { type: Boolean, default: true },
  accept: { type: String, default: '' },
  directory: { type: Boolean, default: false },
  hint: { type: String, default: '' },
  formats: { type: String, default: '' }, // 例如 "ZIP / RAR / 7Z / TAR…"
  single: { type: String, default: '' }, // 用于占位文案，如 "图片"
  // 展开目录：拖入文件夹时递归读取内部文件并保留相对路径；点选允许文件+文件夹混选、多次累积。
  // 默认 false——其他 20+ 使用点行为完全不变，仅压缩页开启。
  expandDirs: { type: Boolean, default: false },
})
const emit = defineEmits(['files'])

const dragging = ref(false)
const inputRef = ref(null)
const dirInputRef = ref(null)

const formatsText = computed(() => props.formats || (props.accept ? props.accept.split(',').filter(Boolean).join(' / ').replace(/\./g, '').toUpperCase() : ''))

// file → File 的探针：确认条目是否可读（目录为 false）
async function entryToFile(entry, path) {
  return new Promise((resolve) => {
    entry.file((f) => {
      // File 对象的 webkitRelativePath 只读；用 defineProperty 补上带目录的相对路径
      try { Object.defineProperty(f, 'webkitRelativePath', { value: path, configurable: true }) } catch { /* ignore */ }
      resolve(f)
    }, () => resolve(null))
  })
}

// 递归读取 FileSystemDirectoryEntry，扁平化为带相对路径的 File 列表
function readEntry(entry, base, out) {
  return new Promise((resolve) => {
    if (entry.isFile) {
      entryToFile(entry, base + entry.name).then((f) => { if (f) out.push(f); resolve() })
    } else if (entry.isDirectory) {
      const reader = entry.createReader()
      const walk = () => reader.readEntries(async (batch) => {
        if (!batch.length) return resolve()
        for (const child of batch) await readEntry(child, base + entry.name + '/', out)
        walk() // readEntries 每次最多返回 100 条，需反复读至空批次
      }, () => resolve())
      walk()
    } else resolve()
  })
}

// 拖放：优先用 items + webkitGetAsEntry 展开目录；不支持时回退 dataTransfer.files。
async function expandDrop(e) {
  const items = e.dataTransfer && e.dataTransfer.items
  if (!props.expandDirs || !items || !items.length) return Array.from(e.dataTransfer.files)
  const roots = []
  for (const it of items) {
    const entry = typeof it.webkitGetAsEntry === 'function' ? it.webkitGetAsEntry() : null
    if (entry) roots.push(entry)
  }
  if (!roots.length) return Array.from(e.dataTransfer.files)
  const out = []
  for (const entry of roots) await readEntry(entry, '', out)
  return out
}

async function onDrop(e) {
  dragging.value = false
  const files = await expandDrop(e)
  if (files.length) emit('files', files)
}

async function onSelect(e) {
  // 点选：普通文件 input 直接读取；累积由父组件 onFiles 负责
  const files = Array.from(e.target.files)
  if (files.length) emit('files', files)
  e.target.value = '' // 允许重复选择同一文件
}

function pick() {
  if (!props.expandDirs) { inputRef.value && inputRef.value.click(); return }
  // 展开模式：提供「选择文件」与「选择文件夹」两个入口，点选由各自 input 累积
  inputRef.value && inputRef.value.click()
}
function pickDir() { dirInputRef.value && dirInputRef.value.click() }
</script>

<template>
  <div
    class="dropzone"
    :class="{ drag: dragging }"
    @dragover.prevent="dragging = true"
    @dragenter.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="onDrop"
    @click="pick"
    role="button"
    tabindex="0"
    @keydown.enter.prevent="pick"
  >
    <i class="bi bi-cloud-arrow-up"></i>
    <p class="dz-main">
      {{ hint || T('ui.dropzone.defaultHint') }}
    </p>
    <p class="dz-sub">
      {{ T('ui.dropzone.or') }} <span class="link" @click.stop="pick">{{ T('ui.dropzone.pick', { name: single || T('ui.dropzone.file') }) }}</span>
      <span v-if="directory">{{ T('ui.dropzone.keepTree') }}</span>
    </p>
    <div v-if="expandDirs" class="dz-actions" @click.stop>
      <button type="button" class="btn btn-sm" @click.stop="pick"><i class="bi bi-files"></i> {{ T('ui.dropzone.addFiles') }}</button>
      <button type="button" class="btn btn-sm" @click.stop="pickDir"><i class="bi bi-folder2-open"></i> {{ T('ui.dropzone.addFolder') }}</button>
    </div>
    <div v-if="formatsText" class="dz-formats">{{ T('ui.dropzone.formats', { list: formatsText }) }}</div>
    <slot />
    <input
      ref="inputRef"
      type="file"
      :multiple="multiple || expandDirs"
      :accept="accept"
      hidden
      @change="onSelect"
    />
    <input
      v-if="expandDirs"
      ref="dirInputRef"
      type="file"
      multiple
      webkitdirectory
      directory
      hidden
      @change="onSelect"
    />
  </div>
</template>

<style scoped>
.dropzone { cursor: pointer; user-select: none; }
.dropzone:focus-visible { outline: 2px solid var(--accent, #38bdf8); outline-offset: 3px; }
.dz-main { margin: 0; font-size: 14.5px; color: var(--txt, #e8edf7); }
.dz-sub { margin: 4px 0 0; font-size: 13px; color: var(--muted, #93a2bd); }
.dz-sub .link { color: var(--accent, #38bdf8); font-weight: 600; }
.dropzone.drag .dz-main { color: var(--accent, #38bdf8); }
.dz-actions { display: flex; gap: 8px; justify-content: center; margin-top: 10px; }
.dz-actions .btn { pointer-events: auto; }
</style>
