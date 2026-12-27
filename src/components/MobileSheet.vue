<script setup>
// 移动端参数 / 属性 / 目录 Bottom Sheet：Esc 关闭、焦点入面板、点击遮罩关闭。
import { watch, onBeforeUnmount, ref } from 'vue'
import { T } from '../lib/i18n.dev.js'

const props = defineProps({ open: Boolean, title: String })
const emit = defineEmits(['update:open'])
const panel = ref(null)
function close() { emit('update:open', false) }
function onKey(e) {
  if (e.key === 'Escape') { e.stopPropagation(); close() }
}
watch(() => props.open, (v) => {
  if (v) {
    document.addEventListener('keydown', onKey, true)
    requestAnimationFrame(() => panel.value?.focus())
  } else {
    document.removeEventListener('keydown', onKey, true)
  }
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKey, true))
</script>

<template>
  <div v-if="open" class="mobile-sheet-mask" @click.self="close" role="dialog" aria-modal="true">
    <div ref="panel" class="mobile-sheet" tabindex="-1" :aria-label="title || T('shell.paramTitle')">
      <div class="mobile-sheet-head">
        <strong>{{ title || T('shell.paramTitle') }}</strong>
        <button type="button" class="btn ghost" :aria-label="T('shell.sheetClose')" @click="close">
          <i class="bi bi-x-lg"></i>
        </button>
      </div>
      <slot />
    </div>
  </div>
</template>
