<script setup>
// 骨架 C 阅读工具条：目录抽屉、检索、字号 A-/A+、衬线切换、上一篇/下一篇。
import { ref, onMounted } from 'vue'
import { T } from '../lib/i18n.dev.js'

const props = defineProps({
  hasToc: { type: Boolean, default: true },
  canPrev: Boolean,
  canNext: Boolean,
})
const emit = defineEmits(['search', 'prev', 'next', 'toc'])
const size = ref(16)
const serif = ref(false)
const tocOpen = ref(false)
const query = ref('')

function contentEl() { return document.querySelector('.content.sk-C') }
function apply() {
  const el = contentEl()
  if (!el) return
  el.style.setProperty('--reader-size', size.value + 'px')
  el.classList.toggle('serif-on', serif.value)
  el.classList.toggle('c-toc-open', tocOpen.value)
}
function onSearch() { emit('search', query.value) }
function toggleToc() { tocOpen.value = !tocOpen.value; apply(); emit('toc', tocOpen.value) }
function smaller() { size.value = Math.max(14, size.value - 1); apply() }
function bigger() { size.value = Math.min(22, size.value + 1); apply() }
function toggleSerif() { serif.value = !serif.value; apply() }
onMounted(apply)
</script>

<template>
  <div class="c-bar">
    <button v-if="hasToc" type="button" class="btn ghost c-toc-toggle" :aria-expanded="tocOpen" @click="toggleToc">
      <i class="bi bi-list"></i> {{ T('shell.readerToc') }}
    </button>
    <input v-model="query" class="c-search" type="search" :placeholder="T('shell.readerSearch')" @input="onSearch" />
    <button type="button" class="btn ghost" :aria-label="T('shell.readerSmaller')" @click="smaller">A-</button>
    <button type="button" class="btn ghost" :aria-label="T('shell.readerBigger')" @click="bigger">A+</button>
    <button type="button" class="btn ghost" :aria-pressed="serif" @click="toggleSerif">{{ T('shell.readerSerif') }}</button>
    <button v-if="canPrev" type="button" class="btn ghost" @click="emit('prev')">{{ T('shell.readerPrev') }}</button>
    <button v-if="canNext" type="button" class="btn ghost" @click="emit('next')">{{ T('shell.readerNext') }}</button>
  </div>
</template>
