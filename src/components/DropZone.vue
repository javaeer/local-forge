<script setup>
import { ref, computed, onMounted } from 'vue'
import { T } from '../lib/i18n.dev.js'
import { pushToast } from '../lib/toast.js'
import { formatSize } from '../utils.js'
import { filterByAccept } from '../lib/dropzone-accept.js'
import FileCard from './FileCard.vue'

const props = defineProps({
  multiple: { type: Boolean, default: true },
  accept: { type: String, default: '' },
  directory: { type: Boolean, default: false },
  hint: { type: String, default: '' },
  formats: { type: String, default: '' },
  single: { type: String, default: '' },
  expandDirs: { type: Boolean, default: false },
  picked: { type: Array, default: null }, // 受控已选文件；不传则内部记住最近一次选择
})
const emit = defineEmits(['files', 'clear', 'reject'])

const dragging = ref(false)
const autoPicked = ref([])
const hasDirPicker = typeof document !== 'undefined' && 'webkitdirectory' in document.createElement('input')
onMounted(() => {
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches &&
      (props.accept || '').includes('image') && inputRef.value) {
    inputRef.value.setAttribute('capture', 'environment')
  }
})
const inputRef = ref(null)
const dirInputRef = ref(null)

const formatsText = computed(() => props.formats || (props.accept ? props.accept.split(',').filter(Boolean).join(' / ').replace(/\./g, '').toUpperCase() : ''))
const current = computed(() => (props.picked !== null ? props.picked : autoPicked.value))
const totalSize = computed(() => current.value.reduce((s, f) => s + (f.size || 0), 0))

async function entryToFile(entry, path) {
  return new Promise((resolve) => {
    entry.file((f) => {
      try { Object.defineProperty(f, 'webkitRelativePath', { value: path, configurable: true }) } catch { /* ignore */ }
      resolve(f)
    }, () => resolve(null))
  })
}
function readEntry(entry, base, out) {
  return new Promise((resolve) => {
    if (entry.isFile) {
      entryToFile(entry, base + entry.name).then((f) => { if (f) out.push(f); resolve() })
    } else if (entry.isDirectory) {
      const reader = entry.createReader()
      const walk = () => reader.readEntries(async (batch) => {
        if (!batch.length) return resolve()
        for (const child of batch) await readEntry(child, base + entry.name + '/', out)
        walk()
      }, () => resolve())
      walk()
    } else resolve()
  })
}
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

function handleFiles(raw) {
  const list = Array.from(raw || [])
  if (!list.length) return
  const { accepted, rejected } = filterByAccept(list, props.accept)
  if (rejected.length) {
    pushToast('err', T('ui.dropzone.rejectType', { name: rejected[0].name }))
    emit('reject', rejected)
  }
  if (!accepted.length) return
  let chosen = accepted
  if (!props.multiple && !props.expandDirs && accepted.length > 1) {
    pushToast('info', T('ui.dropzone.rejectSingle', { name: accepted[1].name }))
    chosen = accepted.slice(0, 1)
  }
  if (props.picked === null) autoPicked.value = chosen
  emit('files', chosen)
}

async function onDrop(e) {
  dragging.value = false
  const files = await expandDrop(e)
  handleFiles(files)
}
async function onSelect(e) {
  handleFiles(e.target.files)
  e.target.value = ''
}
function clearPicked() {
  autoPicked.value = []
  emit('clear')
}
function pick() { inputRef.value && inputRef.value.click() }
function pickDir() { dirInputRef.value && dirInputRef.value.click() }
</script>

<template>
  <div
    class="dropzone"
    :class="{ drag: dragging, picked: current.length > 0 }"
    @dragover.prevent="dragging = true"
    @dragenter.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="onDrop"
    @click="pick"
    role="button"
    tabindex="0"
    @keydown.enter.prevent="pick"
  >
    <div v-if="current.length" class="dz-selected" data-testid="dz-selected" @click.stop>
      <div class="dz-selected-head">
        <i class="bi bi-check2-circle"></i>
        <b>{{ current.length > 1 ? T('ui.dropzone.selectedN', { n: current.length, size: formatSize(totalSize) }) : T('ui.dropzone.selected') }}</b>
      </div>
      <FileCard v-for="f in current.slice(0, current.length > 1 ? 2 : 1)" :key="(f.name || '') + f.size + (f.lastModified || 0)" :name="f.name" :size="f.size" />
      <div v-if="current.length > 2" class="dz-more">+{{ current.length - 2 }}</div>
      <div class="dz-actions">
        <button type="button" class="btn btn-sm" @click.stop="pick"><i class="bi bi-arrow-repeat"></i> {{ T('ui.dropzone.change') }}</button>
        <button type="button" class="btn ghost btn-sm" @click.stop="clearPicked"><i class="bi bi-x-lg"></i> {{ T('ui.dropzone.remove') }}</button>
      </div>
    </div>
    <template v-else>
      <i class="bi bi-cloud-arrow-up"></i>
      <p class="dz-main">{{ dragging ? T('ui.dropzone.dropHint') : (hint || T('ui.dropzone.defaultHint')) }}</p>
      <p class="dz-sub">
        {{ T('ui.dropzone.or') }} <span class="link" @click.stop="pick">{{ T('ui.dropzone.pick', { name: single || T('ui.dropzone.file') }) }}</span>
        <span v-if="directory">{{ T('ui.dropzone.keepTree') }}</span>
      </p>
      <div class="dz-actions" @click.stop>
        <button type="button" class="btn btn-sm" @click.stop="pick"><i class="bi bi-files"></i> {{ T('ui.dropzone.pickFile') }}</button>
        <button v-if="expandDirs && hasDirPicker" type="button" class="btn btn-sm" @click.stop="pickDir"><i class="bi bi-folder2-open"></i> {{ T('ui.dropzone.addFolder') }}</button>
      </div>
    </template>
    <div v-if="formatsText" class="dz-formats">{{ T('ui.dropzone.formats', { list: formatsText }) }}</div>
    <slot />
    <input ref="inputRef" type="file" :multiple="multiple || expandDirs" :accept="accept" hidden @change="onSelect" />
    <input v-if="expandDirs" ref="dirInputRef" type="file" multiple webkitdirectory directory hidden @change="onSelect" />
  </div>
</template>

<style scoped>
.dropzone { cursor: pointer; user-select: none; }
.dropzone:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.dz-main { margin: 0; font-size: 15px; color: var(--txt); }
.dz-sub { margin: 4px 0 0; font-size: 13px; color: var(--muted); }
.dz-sub .link { color: var(--accent); font-weight: 600; }
.dropzone.drag .dz-main { color: var(--accent); }
.dz-actions { display: flex; gap: 8px; justify-content: center; margin-top: 10px; flex-wrap: wrap; }
.dz-actions .btn { pointer-events: auto; }
.dz-selected { display: flex; flex-direction: column; gap: 6px; width: 100%; max-width: 420px; margin: 0 auto; cursor: default; }
.dz-selected-head { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--accent-2); text-align: left; }
.dz-more { font-size: 12px; color: var(--muted); text-align: left; padding-left: 4px; }
</style>

<style>
@media (pointer: coarse) {
    .dropzone:not(.picked) .dz-main, .dropzone:not(.picked) .dz-sub { display: none; }
    .dropzone .dz-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin-top: 4px; }
    .dropzone .dz-actions .btn { min-height: 44px; }
    .dropzone .dz-selected .dz-actions { margin-top: 2px; }
}
</style>
