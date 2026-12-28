<script setup>
// 选区工具条：复制 / 划线 / 想法 / 朗读。只处理同一段落内的选区，偏移基于纯文本。
import { ref, reactive, watch, onBeforeUnmount } from 'vue'
import { addHighlight } from '../../lib/reader-notes.js'
import { copyWithToast } from '../../lib/clipboard.js'
import { pushToast } from '../../lib/toast.js'
import { speakParagraphs, stopSpeech } from '../../lib/reader-tts.js'
import { T } from '../../lib/i18n.dev.js'

const props = defineProps({
  rootEl: { type: Object, default: null },
  routeKey: { type: String, required: true },
  itemId: { type: [String, Number], default: '' },
})

const bar = ref(null)
const sel = reactive({ visible: false, para: -1, start: 0, end: 0, text: '', top: 0, left: 0, placing: 'above' })
const noteOpen = ref(false)
const noteText = ref('')

function clearSelection() {
  try { window.getSelection()?.removeAllRanges() } catch { /* ignore */ }
}

function offsetInPara(paraEl, node, offset) {
  try {
    const r = document.createRange()
    r.selectNodeContents(paraEl)
    r.setEnd(node, offset)
    return r.toString().length
  } catch { return 0 }
}

function evaluate() {
  if (noteOpen.value) return
  const root = props.rootEl
  const s = window.getSelection()
  if (!root || !s || s.isCollapsed || s.rangeCount === 0) { sel.visible = false; return }
  const range = s.getRangeAt(0)
  const body = root.querySelector('.piece-body')
  if (!body || !body.contains(range.commonAncestorContainer)) { sel.visible = false; return }
  const startP = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement)?.closest?.('p[data-para]')
  const endP = (range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement)?.closest?.('p[data-para]')
  if (!startP || !endP || startP !== endP) { sel.visible = false; return }
  const text = String(range.toString() || '').trim()
  if (!text) { sel.visible = false; return }
  const start = offsetInPara(startP, range.startContainer, range.startOffset)
  const end = offsetInPara(startP, range.endContainer, range.endOffset)
  if (!(end > start)) { sel.visible = false; return }
  const rect = range.getBoundingClientRect()
  sel.para = Number(startP.getAttribute('data-para'))
  sel.start = start; sel.end = end; sel.text = text
  sel.left = Math.min(Math.max(8, rect.left + rect.width / 2), window.innerWidth - 8)
  sel.top = rect.top
  sel.placing = rect.top < 90 ? 'below' : 'above'
  sel.visible = true
}
let timer = null
function schedule() {
  clearTimeout(timer)
  timer = setTimeout(evaluate, 10)
}
function onScroll() { if (sel.visible) { sel.visible = false; noteOpen.value = false } }

async function doCopy() {
  await copyWithToast(sel.text, T('reader.selectionCopied'))
  sel.visible = false
  clearSelection()
}
function doHighlight(note = '') {
  if (props.itemId === '' || props.itemId == null) return
  const rec = addHighlight(props.routeKey, props.itemId, { para: sel.para, start: sel.start, end: sel.end, text: sel.text, note })
  if (rec) pushToast('ok', T('reader.selectionDone'))
  sel.visible = false; noteOpen.value = false; noteText.value = ''
  clearSelection()
}
function saveNote() {
  doHighlight(noteText.value.trim())
}
function doSpeak() {
  const res = speakParagraphs([sel.text])
  if (!res.ok) pushToast('info', res.reason === 'novoice' ? T('reader.ttsNoVoice') : T('reader.ttsUnsupported'))
  sel.visible = false
  clearSelection()
}
function cancel() {
  sel.visible = false; noteOpen.value = false; noteText.value = ''; stopSpeech(); clearSelection()
}

watch(() => sel.visible, (v) => {
  if (v) document.addEventListener('pointerdown', onDocDown, true)
  else document.removeEventListener('pointerdown', onDocDown, true)
})
function onDocDown(e) {
  if (bar.value && bar.value.contains(e.target)) return
  sel.visible = false; noteOpen.value = false
}
watch(() => props.itemId, () => { sel.visible = false; noteOpen.value = false })

document.addEventListener('selectionchange', schedule)
document.addEventListener('pointerup', schedule)
window.addEventListener('scroll', onScroll, { passive: true })
onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', schedule)
  document.removeEventListener('pointerup', schedule)
  document.removeEventListener('pointerdown', onDocDown, true)
  window.removeEventListener('scroll', onScroll)
  clearTimeout(timer)
})
</script>

<template>
  <div v-if="sel.visible" ref="bar" class="rs-bar" :class="sel.placing" data-testid="reader-selection-bar"
    :style="{ left: sel.left + 'px', top: sel.top + 'px' }" @mousedown.prevent>
    <template v-if="!noteOpen">
      <button type="button" class="rs-btn" @click="doCopy">{{ T('reader.selectionCopy') }}</button>
      <button type="button" class="rs-btn" @click="doHighlight()">{{ T('reader.selectionHighlight') }}</button>
      <button type="button" class="rs-btn" @click="noteOpen = true; evaluate()">{{ T('reader.selectionNote') }}</button>
      <button type="button" class="rs-btn" @click="doSpeak">{{ T('reader.selectionSpeak') }}</button>
      <button type="button" class="rs-btn" :aria-label="T('reader.selectionCancel')" @click="cancel">✕</button>
    </template>
    <div v-else class="rs-note">
      <textarea v-model="noteText" class="rs-input" rows="2" :placeholder="T('reader.selectionNotePlaceholder')" autofocus></textarea>
      <button type="button" class="rs-btn primary" @click="saveNote">{{ T('reader.selectionSave') }}</button>
      <button type="button" class="rs-btn" @click="noteOpen = false; sel.visible = false; clearSelection()">{{ T('reader.selectionCancel') }}</button>
    </div>
  </div>
</template>

<style scoped>
.rs-bar {
  position: fixed; z-index: 75; transform: translate(-50%, -100%); display: flex; align-items: center;
  gap: 2px; padding: 4px; border-radius: 10px; background: var(--panel-solid);
  border: 1px solid var(--line-strong); box-shadow: var(--shadow); white-space: nowrap;
}
.rs-bar.below { transform: translate(-50%, 0); }
.rs-btn {
  border: 0; background: transparent; color: var(--txt); font-size: 12.5px; padding: 6px 9px;
  border-radius: 7px; cursor: pointer; min-height: 30px;
}
.rs-btn:hover { background: var(--bg-2); color: var(--accent); }
.rs-btn.primary { color: var(--accent); font-weight: 600; }
.rs-note { display: flex; gap: 6px; align-items: flex-start; }
.rs-input { width: 200px; font-size: 12.5px; padding: 5px 7px; border-radius: 7px; border: 1px solid var(--line); background: var(--bg-2); color: var(--txt); }
@media (max-width: 599px) {
  .rs-btn { min-height: 40px; padding: 8px 10px; }
}
</style>
