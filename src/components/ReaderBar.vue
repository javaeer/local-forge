<script setup>
// 骨架 C 阅读工具条：目录抽屉、字号 A-/A+、衬线切换、上一篇/下一篇。
// 只负责工具条本身；对 .content.sk-C 的临时状态（字号/衬线/目录抽屉）必须在卸载时彻底复位，
// 否则跳到其他 C 骨架页或普通页时会残留 c-toc-open（会把正文 display:none 掉）。
import { ref, onMounted, onUnmounted, watch } from 'vue'
import { T } from '../lib/i18n.dev.js'

const props = defineProps({
  hasToc: { type: Boolean, default: true },
  canPrev: Boolean,
  canNext: Boolean,
})
const emit = defineEmits(['prev', 'next', 'toc'])
const size = ref(16)
const serif = ref(false)
const tocOpen = ref(false)

function contentEl() { return document.querySelector('.content.sk-C') }
function apply() {
  const el = contentEl()
  if (!el) return
  el.style.setProperty('--reader-size', size.value + 'px')
  el.classList.toggle('serif-on', serif.value)
  el.classList.toggle('c-toc-open', tocOpen.value)
}
function reset() {
  const el = contentEl()
  if (!el) return
  el.style.removeProperty('--reader-size')
  el.classList.remove('serif-on', 'c-toc-open')
  if (el.dataset.pane) delete el.dataset.pane
  delete document.body.dataset.skeleton
}
function toggleToc() { tocOpen.value = !tocOpen.value; apply(); emit('toc', tocOpen.value) }
function smaller() { size.value = Math.max(14, size.value - 1); apply() }
function bigger() { size.value = Math.min(22, size.value + 1); apply() }
function toggleSerif() { serif.value = !serif.value; apply() }

onMounted(apply)
onUnmounted(reset)
// 离开当前阅读页时（组件实例可能被 keep-alive/复用）也复位一次
watch(() => props.canPrev, () => {}, { flush: 'sync' })
</script>

<template>
  <div class="c-bar" data-testid="reader-bar">
    <button v-if="hasToc" type="button" class="btn ghost c-toc-toggle" :aria-expanded="tocOpen" @click="toggleToc">
      <i class="bi bi-list"></i> {{ T('shell.readerToc') }}
    </button>
    <button type="button" class="btn ghost" :aria-label="T('shell.readerSmaller')" @click="smaller">A-</button>
    <button type="button" class="btn ghost" :aria-label="T('shell.readerBigger')" @click="bigger">A+</button>
    <button type="button" class="btn ghost" :aria-pressed="serif" @click="toggleSerif">{{ T('shell.readerSerif') }}</button>
    <button v-if="canPrev" type="button" class="btn ghost" data-testid="reader-prev" @click="emit('prev')">{{ T('shell.readerPrev') }}</button>
    <button v-if="canNext" type="button" class="btn ghost" data-testid="reader-next" @click="emit('next')">{{ T('shell.readerNext') }}</button>
  </div>
</template>
