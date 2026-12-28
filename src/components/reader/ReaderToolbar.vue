<script setup>
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { T } from '../../lib/i18n.dev.js'
import { locale } from '../../lib/i18n.js'
import { pushToast } from '../../lib/toast.js'
import { copyWithToast } from '../../lib/clipboard.js'
import ReaderPrefs from './ReaderPrefs.vue'
import MobileSheet from '../MobileSheet.vue'
import { speakParagraphs, stopSpeech, pauseSpeech, resumeSpeech, ttsState, setSpeechRate } from '../../lib/reader-tts.js'
import { prefs, updatePrefs } from '../../lib/reader-prefs.js'

const props = defineProps({
  canPrev: Boolean, canNext: Boolean, hasToc: { type: Boolean, default: true },
  tocOpen: Boolean, pos: { type: Number, default: 0 }, total: { type: Number, default: 0 },
  pct: { type: Number, default: 0 }, text: { type: Array, default: () => [] },
  verse: Boolean, bookmarked: Boolean, itemId: { type: [String, Number], default: null },
})
const emit = defineEmits(['prev', 'next', 'toggle-toc', 'open-search', 'bookmark', 'back-top'])

const moreOpen = ref(false)
const prefsOpen = ref(false)
const helpOpen = ref(false)
const isMobile = ref(false)
const root = ref(null)
const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(max-width: 599px)') : null
function syncMq() { isMobile.value = !!(mq && mq.matches) }

const progressText = computed(() => props.total
  ? T('reader.progress', { i: Math.max(1, props.pos), n: props.total, p: Math.round(props.pct) })
  : '')

function onDocClick(e) {
  if (moreOpen.value && root.value && !root.value.querySelector('.tb-more-wrap')?.contains(e.target)) moreOpen.value = false
  if (prefsOpen.value && root.value && !root.value.querySelector('.tb-prefs-pop')?.contains(e.target) && !isMobile.value) prefsOpen.value = false
}
function onKey(e) {
  if (e.key === 'Escape') {
    if (moreOpen.value || prefsOpen.value || helpOpen.value) { e.stopPropagation(); closeOverlays() }
  }
}
onMounted(() => {
  syncMq(); mq?.addEventListener?.('change', syncMq)
  document.addEventListener('click', onDocClick)
  document.addEventListener('keydown', onKey, true)
})
onUnmounted(() => {
  mq?.removeEventListener?.('change', syncMq)
  document.removeEventListener('click', onDocClick)
  document.removeEventListener('keydown', onKey, true)
  stopSpeech()
})
function closeOverlays() { moreOpen.value = false; prefsOpen.value = false; helpOpen.value = false }

function openPrefs() { moreOpen.value = false; prefsOpen.value = !prefsOpen.value }
function openHelp() { moreOpen.value = false; helpOpen.value = true }
function sizeStep(d) {
  const next = Math.min(24, Math.max(14, prefs.size + d))
  updatePrefs({ size: next })
}
function copyAll() {
  moreOpen.value = false
  if (!props.text.length) return
  copyWithToast(props.text.join('\n'), T('reader.copied'))
}
function speak() {
  moreOpen.value = false
  const lang = locale.value === 'zh-CN' ? 'zh-CN' : locale.value === 'ja-JP' ? 'ja-JP' : locale.value === 'ko-KR' ? 'ko-KR' : locale.value === 'es-ES' ? 'es-ES' : 'en-US'
  const res = speakParagraphs(props.text, { lang })
  if (!res.ok) {
    stopSpeech()
    pushToast('info', res.reason === 'novoice' ? T('reader.ttsNoVoice') : T('reader.ttsUnsupported'))
  }
}
function speakRate() {
  const order = [0.8, 1, 1.25, 1.5]
  const i = order.indexOf(ttsState.rate)
  const next = order[(i + 1) % order.length]
  setSpeechRate(next)
  ttsState.status = 'idle'
  stopSpeech()
  setTimeout(() => speak(), 0)
}
function togglePause() { ttsState.status === 'paused' ? resumeSpeech() : pauseSpeech() }

watch(() => props.pos, () => { if (ttsState.status !== 'idle') stopSpeech() })
watch(() => props.itemId, () => { if (ttsState.status !== 'idle') stopSpeech() })
watch(prefsOpen, async (v) => { if (v && isMobile.value) { await nextTick() } })

defineExpose({ openPrefs, openHelp, sizeStep, closeOverlays })
</script>

<template>
  <div ref="root" class="c-bar reader-toolbar" data-testid="reader-bar">
    <div class="tb-left">
      <button v-if="hasToc" type="button" class="btn ghost tb-btn c-toc-toggle" data-testid="reader-toc-btn"
        :aria-label="T('reader.tocTitle')" :aria-expanded="tocOpen" @click="emit('toggle-toc')">
        <i class="bi bi-list"></i><span class="tb-label">{{ T('reader.tocTitle') }}</span>
      </button>
      <button type="button" class="btn ghost tb-btn" data-testid="reader-prefs-btn" :aria-label="T('reader.settings')"
        :title="T('reader.settings')" @click.stop="openPrefs"><span class="tb-aa">Aa</span></button>
      <span class="tb-progress" aria-hidden="true">{{ progressText }}</span>
      <button type="button" class="btn ghost tb-icon" data-testid="reader-search-btn" :aria-label="T('reader.tocSearchPlaceholder')"
        :title="T('reader.tocSearchPlaceholder')" @click="emit('open-search', $event)"><i class="bi bi-search"></i></button>
    </div>
    <span class="tb-spacer"></span>
    <div v-if="ttsState.status !== 'idle'" class="tb-tts" role="group" aria-label="TTS">
      <button type="button" class="btn ghost tb-icon" :aria-label="ttsState.status === 'paused' ? T('reader.ttsResume') : T('reader.ttsPause')" @click="togglePause">
        <i class="bi" :class="ttsState.status === 'paused' ? 'bi-play-fill' : 'bi-pause-fill'"></i>
      </button>
      <button type="button" class="btn ghost tb-icon" :aria-label="T('reader.ttsStop')" @click="stopSpeech"><i class="bi bi-stop-fill"></i></button>
      <button type="button" class="btn ghost tb-rate" :title="T('reader.ttsRate')" @click="speakRate">{{ ttsState.rate }}×</button>
    </div>
    <button type="button" class="btn ghost tb-icon" data-testid="reader-prev" :disabled="!canPrev" :aria-label="T('reader.prev')" :title="T('reader.prev')" @click="emit('prev')">
      <i class="bi bi-chevron-left"></i>
    </button>
    <button type="button" class="btn ghost tb-icon" data-testid="reader-next" :disabled="!canNext" :aria-label="T('reader.next')" :title="T('reader.next')" @click="emit('next')">
      <i class="bi bi-chevron-right"></i>
    </button>
    <div class="tb-more-wrap">
      <button type="button" class="btn ghost tb-icon" data-testid="reader-more" :aria-label="T('reader.more')" :title="T('reader.more')" :aria-expanded="moreOpen" @click="moreOpen = !moreOpen">
        <i class="bi bi-three-dots"></i>
      </button>
      <div v-if="moreOpen" class="tb-menu" role="menu">
        <slot name="more" />
        <button type="button" role="menuitem" class="tb-menuitem" :disabled="!text.length" @click="copyAll"><i class="bi bi-clipboard"></i> {{ T('reader.copyAll') }}</button>
        <button type="button" role="menuitem" class="tb-menuitem" @click="moreOpen = false; emit('bookmark')"><i class="bi" :class="bookmarked ? 'bi-bookmark-fill' : 'bi-bookmark'"></i> {{ bookmarked ? T('reader.bookmarkRemove') : T('reader.bookmarkAdd') }}</button>
        <button type="button" role="menuitem" class="tb-menuitem" :disabled="!text.length" @click="speak"><i class="bi bi-volume-up"></i> {{ T('reader.tts') }}</button>
        <button type="button" role="menuitem" class="tb-menuitem" @click="moreOpen = false; emit('back-top')"><i class="bi bi-arrow-up"></i> {{ T('reader.backToTop') }}</button>
        <button type="button" role="menuitem" class="tb-menuitem" @click="openHelp"><i class="bi bi-keyboard"></i> {{ T('reader.shortcuts') }}</button>
      </div>
    </div>
    <div v-if="prefsOpen && !isMobile" class="tb-prefs-pop" @click.stop>
      <strong class="tb-pop-title">{{ T('reader.settings') }}</strong>
      <ReaderPrefs :verse="verse" @click.stop />
    </div>
    <span class="tb-line" :style="{ width: Math.min(100, Math.max(0, pct)) + '%' }"></span>
  </div>

  <MobileSheet v-if="isMobile" v-model:open="prefsOpen" :title="T('reader.settings')" testid="reader-prefs-sheet">
    <ReaderPrefs :verse="verse" />
  </MobileSheet>

  <Teleport to="body">
    <div v-if="helpOpen" class="rm-mask" @click.self="helpOpen = false">
      <div class="rm-panel" role="dialog" aria-modal="true" :aria-label="T('reader.shortcutsTitle')">
        <div class="rm-head">
          <strong>{{ T('reader.shortcutsTitle') }}</strong>
          <button type="button" class="btn ghost tb-icon" :aria-label="T('reader.close')" @click="helpOpen = false"><i class="bi bi-x-lg"></i></button>
        </div>
        <div class="rm-body">
          <table class="rm-table"><tbody>
            <tr><td><kbd>←</kbd> / <kbd>K</kbd></td><td>{{ T('reader.scPrev') }}</td></tr>
            <tr><td><kbd>→</kbd> / <kbd>J</kbd></td><td>{{ T('reader.scNext') }}</td></tr>
            <tr><td><kbd>T</kbd></td><td>{{ T('reader.scToc') }}</td></tr>
            <tr><td><kbd>A</kbd></td><td>{{ T('reader.scPrefs') }}</td></tr>
            <tr><td><kbd>+</kbd> / <kbd>-</kbd></td><td>{{ T('reader.scSize') }}</td></tr>
            <tr><td><kbd>Home</kbd></td><td>{{ T('reader.scHome') }}</td></tr>
            <tr><td><kbd>?</kbd></td><td>{{ T('reader.scHelp') }}</td></tr>
            <tr><td><kbd>Esc</kbd></td><td>{{ T('reader.scEsc') }}</td></tr>
          </tbody></table>
          <slot name="help" />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.reader-toolbar {
  position: sticky; top: var(--ctxbar-h, 52px); z-index: 30;
  display: flex; align-items: center; gap: 4px; height: 48px; padding: 0 8px;
  margin: 0 0 14px; background: var(--panel-solid); border: 1px solid var(--line);
  border-radius: 10px; flex-wrap: nowrap;
}
.tb-left { display: flex; align-items: center; gap: 4px; min-width: 0; }
.tb-spacer { flex: 1; }
.tb-btn, .tb-icon { min-height: 36px; padding: 4px 8px; border: 0; background: transparent; color: var(--muted); border-radius: 8px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; font-size: 13px; flex: none; }
.tb-btn:hover, .tb-icon:hover { color: var(--txt); background: var(--bg-2); }
.tb-icon:disabled { opacity: .35; cursor: not-allowed; }
.tb-icon i { font-size: 16px; }
.tb-aa { font-weight: 700; font-size: 14px; letter-spacing: .01em; }
.tb-progress { font-size: 12.5px; color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; padding: 0 4px; }
.tb-tts { display: inline-flex; align-items: center; gap: 1px; flex: none; }
.tb-rate { min-height: 32px; font-size: 12px; padding: 2px 6px; border: 0; background: transparent; color: var(--accent); cursor: pointer; }
.tb-more-wrap { position: relative; flex: none; }
.tb-menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 40; min-width: 210px; max-width: min(280px, 84vw); padding: 6px; border-radius: 12px; background: var(--panel-solid); border: 1px solid var(--line-strong); box-shadow: var(--shadow); display: flex; flex-direction: column; gap: 2px; }
.tb-menuitem { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; border: 0; background: transparent; color: var(--txt); font-size: 13px; padding: 8px 10px; border-radius: 8px; cursor: pointer; min-height: 36px; }
.tb-menuitem:hover { background: var(--bg-2); }
.tb-menuitem:disabled { opacity: .4; cursor: not-allowed; }
.tb-menuitem i { color: var(--accent); width: 16px; text-align: center; }
.tb-prefs-pop { position: absolute; right: 0; top: calc(100% + 8px); z-index: 41; width: 340px; padding: 12px 14px; border-radius: 14px; background: var(--panel-solid); border: 1px solid var(--line-strong); box-shadow: var(--shadow); }
.tb-pop-title { display: block; font-size: 13px; color: var(--muted); margin-bottom: 6px; }
.tb-line { position: absolute; left: 0; bottom: -1px; height: 2px; background: var(--accent); border-radius: 0 2px 2px 0; transition: width .12s linear; pointer-events: none; }
.rm-mask { position: fixed; inset: 0; z-index: 85; background: rgba(0, 0, 0, .5); display: flex; align-items: center; justify-content: center; padding: 18px; }
.rm-panel { width: min(460px, 100%); max-height: 86vh; overflow: auto; border-radius: 14px; background: var(--panel-solid); border: 1px solid var(--line-strong); box-shadow: var(--shadow); padding: 14px 16px; }
.rm-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.rm-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.rm-table td { padding: 6px 4px; border-bottom: 1px solid var(--line); color: var(--txt); }
.rm-table td:first-child { width: 110px; color: var(--muted); }
@media (max-width: 599px) {
  .reader-toolbar { height: 44px; padding: 0 4px; margin-bottom: 10px; border-radius: 0; border-left: 0; border-right: 0; margin-left: -12px; margin-right: -12px; padding-left: 8px; padding-right: 8px; }
  .tb-label { display: none; }
  .tb-btn, .tb-icon { min-height: 44px; min-width: 40px; padding: 4px 7px; justify-content: center; }
  .tb-progress { font-size: 11.5px; padding: 0 2px; }
  .tb-menuitem { min-height: 44px; }
  .tb-icon i { font-size: 17px; }
}
@media (prefers-reduced-motion: reduce) {
  .tb-line { transition: none; }
}
</style>
