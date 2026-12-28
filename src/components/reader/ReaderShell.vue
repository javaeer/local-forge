<script setup>
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { T } from '../../lib/i18n.dev.js'
import { pushToast } from '../../lib/toast.js'
import { updatePrefs } from '../../lib/reader-prefs.js'
import { getReading, saveReading, computeScrollRatio, restoreTarget } from '../../lib/reader-memory.js'
import { countRouteNotes, hasBookmark, toggleBookmark, notesTick } from '../../lib/reader-notes.js'
import { focusPieceStart } from '../../lib/reader-scroll.js'
import ReaderToolbar from './ReaderToolbar.vue'
import ReaderNotes from './ReaderNotes.vue'
import ReaderNavCards from './ReaderNavCards.vue'
import ReaderSelectionBar from './ReaderSelectionBar.vue'
import MobileSheet from '../MobileSheet.vue'

const props = defineProps({
  routeKey: { type: String, required: true },
  bookKey: { type: String, default: 'default' },
  currentId: { type: [String, Number], default: null },
  currentTitle: { type: String, default: '' },
  prevTitle: { type: String, default: '' },
  nextTitle: { type: String, default: '' },
  pos: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  canPrev: Boolean, canNext: Boolean,
  ready: { type: Boolean, default: true },
  hasToc: { type: Boolean, default: true },
  query: { type: String, default: '' },
  paragraphs: { type: Array, default: () => [] },
  verse: { type: Boolean, default: false },
  titleOf: { type: Function, default: null },
  restoreOnEnter: { type: Boolean, default: true },
  hideTocSearch: { type: Boolean, default: false },
  tocLabel: { type: String, default: '' },
  searchPlaceholder: { type: String, default: '' },
})
const emit = defineEmits(['update:query', 'prev', 'next', 'jump-note'])

const bar = ref(null)
const stage = ref(null)
const tocOpen = ref(false)
const tocVisible = ref(true)
const tocTab = ref('toc')
const pct = ref(0)
const restoredChip = ref(false)
const liveMsg = ref('')
let isMobile = false
const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(max-width: 599px)') : null
function syncMq() { isMobile = !!(mq && mq.matches) }
syncMq()

const q = computed({
  get: () => props.query,
  set: (v) => emit('update:query', v),
})
const notesN = computed(() => {
  // eslint-disable-next-line no-unused-expressions
  notesTick.n
  return countRouteNotes(props.routeKey)
})
const bookmarked = computed(() => {
  // eslint-disable-next-line no-unused-expressions
  notesTick.n
  if (props.currentId == null) return false
  return hasBookmark(props.routeKey, props.currentId)
})

function toggleToc() {
  if (isMobile) tocOpen.value = !tocOpen.value
  else tocVisible.value = !tocVisible.value
}
function onTocOpenState() { return isMobile ? tocOpen.value : tocVisible.value }
function focusSearch() {
  const root = isMobile ? document.querySelector('[data-testid="reader-toc-sheet-panel"]') : document.querySelector('.reader-toc')
  const input = root?.querySelector('input.r-toc-search')
  input?.focus?.()
}
function onSheetTocClick(e) { if (e.target && e.target.closest && e.target.closest('.toc-item')) tocOpen.value = false }
function openSearch() {
  if (isMobile) tocOpen.value = true
  else tocVisible.value = true
  tocTab.value = 'toc'
  nextTick(() => setTimeout(focusSearch, 30))
}
function scrollActiveIntoToc() {
  nextTick(() => {
    const els = document.querySelectorAll('.toc-item.active')
    for (const el of els) {
      if (el.offsetParent !== null) {
        try { el.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ }
        break
      }
    }
  })
}
watch(() => [props.currentId, tocTab.value], () => scrollActiveIntoToc())
watch(tocOpen, (v) => { if (v) scrollActiveIntoToc() })

/* ---------- 进度 / 续读 ---------- */
let initialized = false
let prevId = null
let lastRatio = 0
let saveTimer = null
let raf = 0
let pctRaf = 0

function saveNow() {
  if (!initialized || props.currentId == null) return
  saveReading(props.routeKey, props.bookKey, { itemId: props.currentId, scrollRatio: lastRatio })
}
function measureProgress() {
  const piece = stage.value?.querySelector('.reader-content .piece') || stage.value?.querySelector('.piece')
  if (!piece) return
  const r = piece.getBoundingClientRect()
  const ctx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctxbar-h')) || 52
  const sticky = ctx + (isMobile ? 44 : 48)
  const start = r.top + window.scrollY - sticky
  const end = r.bottom + window.scrollY - window.innerHeight
  let p
  if (end <= start) p = window.scrollY >= start ? 100 : 0
  else p = Math.min(100, Math.max(0, ((window.scrollY - start) / (end - start)) * 100))
  if (Math.round(p) !== Math.round(pct.value)) pct.value = p
}
function onScroll() {
  if (pctRaf) return
  pctRaf = requestAnimationFrame(() => {
    pctRaf = 0
    measureProgress()
    lastRatio = computeScrollRatio(window.scrollY, document.documentElement.scrollHeight, window.innerHeight)
    if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; saveNow() }, 400)
  })
}
function onVis() { if (document.visibilityState === 'hidden') saveNow() }
function onBeforeUnload() { saveNow() }

function tryRestore() {
  if (!props.restoreOnEnter) return
  const mem = getReading(props.routeKey, props.bookKey)
  if (!mem || String(mem.itemId) !== String(props.currentId) || mem.scrollRatio <= 0.05) return
  setTimeout(() => {
    const target = restoreTarget(mem.scrollRatio, document.documentElement.scrollHeight, window.innerHeight)
    window.scrollTo({ top: target, behavior: 'auto' })
    measureProgress()
    restoredChip.value = true
    setTimeout(() => { restoredChip.value = false }, 8000)
  }, 80)
}
function backToStart() {
  const piece = stage.value?.querySelector('.reader-content .piece') || stage.value?.querySelector('.piece')
  if (piece) {
    const ctx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctxbar-h')) || 52
    window.scrollTo({ top: Math.max(0, piece.getBoundingClientRect().top + window.scrollY - ctx - (isMobile ? 44 : 48) - 8), behavior: 'auto' })
  }
  pct.value = 0
  restoredChip.value = false
  lastRatio = 0
  saveNow()
}

watch(() => [props.ready, props.currentId], ([ready, id]) => {
  if (!ready || id == null) return
  if (!initialized) {
    initialized = true
    prevId = id
    measureProgress()
    tryRestore()
    return
  }
  if (String(id) !== String(prevId)) {
    if (prevId != null) saveReading(props.routeKey, props.bookKey, { itemId: prevId, scrollRatio: lastRatio })
    prevId = id
    liveMsg.value = props.currentTitle
    scrollActiveIntoToc()
    nextTick(() => { focusPieceStart(stage.value || document); measureProgress() })
  }
})
watch(() => props.currentTitle, (t) => { if (initialized) liveMsg.value = t })

/* ---------- 书签 ---------- */
function onBookmark() {
  if (props.currentId == null) return
  const added = toggleBookmark(props.routeKey, props.currentId, 0)
  pushToast('ok', T(added ? 'reader.bookmarked' : 'reader.bookmarkRemove'))
}

/* ---------- 键盘 ---------- */
function onKey(e) {
  const t = e.target
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
  if (e.ctrlKey || e.metaKey || e.altKey) return
  switch (e.key) {
    case 'ArrowLeft': case 'k': case 'K':
      if (props.canPrev) { e.preventDefault(); emit('prev') } break
    case 'ArrowRight': case 'j': case 'J':
      if (props.canNext) { e.preventDefault(); emit('next') } break
    case 't': case 'T':
      e.preventDefault(); toggleToc(); break
    case 'a': case 'A':
      e.preventDefault(); bar.value?.openPrefs?.(); break
    case '+': case '=':
      e.preventDefault(); updatePrefs({ size: sizeStep(1) }); break
    case '-': case '_':
      e.preventDefault(); updatePrefs({ size: sizeStep(-1) }); break
    case '?':
      e.preventDefault(); bar.value?.openHelp?.(); break
    case 'Escape':
      if (tocOpen.value) tocOpen.value = false
      bar.value?.closeOverlays?.()
      break
    case 'Home':
      if (!e.shiftKey) { e.preventDefault(); backToStart() } break
  }
}
function sizeStep(d) {
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--reader-size')) || 17
  return Math.min(24, Math.max(14, Math.round(v) + d))
}
// 工具栏的 A+/A- 通过自定义事件通知；供焦点/触屏使用
function onSizeEvt(e) { updatePrefs({ size: Math.min(24, Math.max(14, e.detail)) }) }

onMounted(() => {
  mq?.addEventListener?.('change', syncMq)
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll)
  document.addEventListener('visibilitychange', onVis)
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('keydown', onKey)
  window.addEventListener('lf-reader-size', onSizeEvt)
  measureProgress()
})
onUnmounted(() => {
  mq?.removeEventListener?.('change', syncMq)
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('resize', onScroll)
  document.removeEventListener('visibilitychange', onVis)
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('lf-reader-size', onSizeEvt)
  clearTimeout(saveTimer); cancelAnimationFrame(pctRaf)
  saveNow()
})

defineExpose({ focusPieceStart })
</script>

<template>
  <div ref="stage" class="reader-stage" :class="{ 'reader-verse': verse }">
    <slot name="header" />
    <slot name="books" />
    <ReaderToolbar ref="bar" :can-prev="canPrev" :can-next="canNext" :has-toc="hasToc" :toc-open="onTocOpenState()"
      :pos="pos" :total="total" :pct="pct" :text="paragraphs" :verse="verse" :bookmarked="bookmarked" :item-id="currentId"
      @prev="emit('prev')" @next="emit('next')" @toggle-toc="toggleToc" @open-search="openSearch"
      @bookmark="onBookmark" @back-top="backToStart">
      <template #more><slot name="more" /></template>
      <template #help><slot name="help" /></template>
    </ReaderToolbar>

    <div class="reader" :class="{ 'no-toc': !hasToc || (tocVisible === false && !isMobile) }">
      <nav v-if="hasToc" v-show="tocVisible || isMobile" class="toc reader-toc" :aria-label="T('reader.tocTitle')">
        <div class="toc-tabs" role="tablist">
          <button type="button" role="tab" :aria-selected="tocTab === 'toc'" :class="{ on: tocTab === 'toc' }" @click="tocTab = 'toc'">{{ T('reader.tocTab') }}</button>
          <button type="button" role="tab" :aria-selected="tocTab === 'notes'" :class="{ on: tocTab === 'notes' }" @click="tocTab = 'notes'">{{ T('reader.notesTab') }}<template v-if="notesN"> ({{ notesN }})</template></button>
        </div>
        <template v-if="tocTab === 'toc'">
          <div v-if="!hideTocSearch" class="search-row toc-search">
            <input v-model="q" class="input r-toc-search" type="search" :placeholder="searchPlaceholder || T('reader.tocSearchPlaceholder')" :aria-label="T('reader.tocSearchPlaceholder')" spellcheck="false" />
            <slot name="toc-actions" />
            <button v-if="q" type="button" class="btn ghost r-search-clear" :aria-label="T('reader.searchClear')" :title="T('reader.searchClear')" @click="q = ''"><i class="bi bi-x-lg"></i></button>
          </div>
          <div class="toc-scroll">
            <slot name="toc" />
          </div>
        </template>
        <ReaderNotes v-else :route-key="routeKey" :title-of="titleOf" @jump="(x) => emit('jump-note', x)" />
      </nav>

      <div class="reader-main">
        <div class="reader-content">
          <slot />
        </div>
        <ReaderNavCards v-if="total > 1" :can-prev="canPrev" :can-next="canNext" :prev-title="prevTitle" :next-title="nextTitle"
          :pos="pos" :total="total" @prev="emit('prev')" @next="emit('next')" />
      </div>
    </div>

    <ReaderSelectionBar :root-el="stage" :route-key="routeKey" :item-id="currentId" />

    <MobileSheet v-model:open="tocOpen" :title="tocLabel || T('reader.tocTitle')" testid="reader-toc-sheet">
      <div class="toc-tabs" role="tablist">
        <button type="button" role="tab" :aria-selected="tocTab === 'toc'" :class="{ on: tocTab === 'toc' }" @click="tocTab = 'toc'">{{ T('reader.tocTab') }}</button>
        <button type="button" role="tab" :aria-selected="tocTab === 'notes'" :class="{ on: tocTab === 'notes' }" @click="tocTab = 'notes'">{{ T('reader.notesTab') }}<template v-if="notesN"> ({{ notesN }})</template></button>
      </div>
      <template v-if="tocTab === 'toc'">
        <div v-if="!hideTocSearch" class="search-row toc-search">
          <input v-model="q" class="input r-toc-search" type="search" :placeholder="searchPlaceholder || T('reader.tocSearchPlaceholder')" :aria-label="T('reader.tocSearchPlaceholder')" spellcheck="false" />
          <slot name="toc-actions" />
          <button v-if="q" type="button" class="btn ghost r-search-clear" :aria-label="T('reader.searchClear')" @click="q = ''"><i class="bi bi-x-lg"></i></button>
        </div>
        <div class="toc-scroll sheet-scroll" @click="onSheetTocClick">
          <slot name="toc" />
        </div>
      </template>
      <ReaderNotes v-else :route-key="routeKey" :title-of="titleOf" @jump="(x) => emit('jump-note', x)" />
    </MobileSheet>

    <div v-if="restoredChip" class="reader-restored" role="status">
      <span><i class="bi bi-clock-history"></i> {{ T('reader.restored') }}</span>
      <button type="button" @click="backToStart">{{ T('reader.backToStart') }}</button>
      <button type="button" class="rr-x" :aria-label="T('reader.close')" @click="restoredChip = false"><i class="bi bi-x"></i></button>
    </div>
    <div class="sr-only" aria-live="polite">{{ liveMsg ? T('reader.progress', { i: pos || 1, n: total || 1, p: 0 }) + ' ' + liveMsg : '' }}</div>
  </div>
</template>

<style scoped>
.reader-stage { display: flex; flex-direction: column; }
.reader { display: grid; grid-template-columns: 248px minmax(0, var(--reader-measure, 36em)); gap: 28px; justify-content: center; align-items: start; max-width: 1120px; margin: 0 auto; width: 100%; }
.reader.no-toc { grid-template-columns: minmax(0, var(--reader-measure, 36em)); }
.reader-toc {
  position: sticky; top: calc(var(--ctxbar-h, 52px) + 62px); max-height: calc(100dvh - var(--ctxbar-h, 52px) - 76px);
  overflow: hidden; display: flex; flex-direction: column; gap: 8px; padding: 8px; border: 1px solid var(--line);
  border-radius: 10px; background: var(--panel-solid); overscroll-behavior: contain;
}
.toc-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line); padding-bottom: 6px; flex: none; }
.toc-tabs button { flex: 1; border: 0; background: transparent; color: var(--muted); font-size: 12.5px; padding: 6px 8px; border-radius: 7px; cursor: pointer; min-height: 32px; }
.toc-tabs button.on { background: var(--grad-soft); color: var(--accent); font-weight: 600; }
.toc-search { display: flex; gap: 6px; align-items: center; flex: none; margin: 0; flex-wrap: wrap; }
.toc-search .input { flex: 1; min-width: 80px; min-height: 34px; padding: 4px 8px; font-size: 12.5px; }
.toc-search .r-search-clear { min-height: 34px; padding: 4px 7px; }
.toc-scroll { flex: 1; overflow: auto; overscroll-behavior: contain; scrollbar-gutter: stable; min-height: 0; }
.reader-main { min-width: 0; max-width: var(--reader-measure, 36em); width: 100%; }
.reader-content { min-width: 0; }
.reader-restored {
  position: fixed; top: calc(var(--ctxbar-h, 52px) + 56px); right: 16px; z-index: 34; display: flex; align-items: center; gap: 8px;
  padding: 6px 10px; border-radius: 999px; background: var(--panel-solid); border: 1px solid var(--line-strong);
  box-shadow: var(--shadow); font-size: 12.5px; color: var(--muted);
}
.reader-restored button { border: 0; background: transparent; color: var(--accent); cursor: pointer; font-size: 12.5px; padding: 2px 4px; }
.reader-restored .rr-x { color: var(--muted); min-width: 28px; min-height: 28px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (max-width: 899px) {
  .reader { grid-template-columns: 200px minmax(0, var(--reader-measure, 36em)); gap: 16px; }
}
@media (max-width: 599px) {
  .reader { grid-template-columns: 1fr; gap: 0; }
  .reader-toc { display: none; }
  .reader-main { max-width: none; }
  .reader-restored { top: calc(var(--ctxbar-h, 52px) + 50px); right: 8px; left: 8px; justify-content: center; }
  .toc-tabs button { min-height: 44px; }
  .search-row.toc-search .input { min-height: 44px; font-size: 14px; }
  .sheet-scroll { max-height: 60dvh; }
}
</style>
