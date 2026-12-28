<script setup>
import { computed } from 'vue'
import { getItemNotes, renderParagraphHtml, notesTick } from '../../lib/reader-notes.js'

const props = defineProps({
  paragraphs: { type: Array, default: () => [] },
  routeKey: { type: String, required: true },
  itemId: { type: [String, Number], default: '' },
  search: { type: String, default: '' },
  paraOffset: { type: Number, default: 0 },
})

const notes = computed(() => {
  // 读取版本号以便增删划线后重渲染
  // eslint-disable-next-line no-unused-expressions
  notesTick.n
  return props.itemId === '' || props.itemId == null ? { bookmarks: [], highlights: [] } : getItemNotes(props.routeKey, props.itemId)
})

function htmlFor(i) {
  const para = props.paraOffset + i
  const hls = notes.value.highlights.filter((h) => h.para === para)
  return renderParagraphHtml(props.paragraphs[i] ?? '', { highlights: hls, query: props.search })
}
</script>

<template>
  <template v-for="(p, i) in paragraphs" :key="paraOffset + i">
    <p :data-para="paraOffset + i" v-safe-html="htmlFor(i)"></p>
  </template>
</template>
