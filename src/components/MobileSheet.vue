<script setup>
// 移动端参数 / 属性 / 目录 / 设置 Bottom Sheet：Esc 关闭、焦点圈定与恢复、背景滚动锁定。
import { watch, onBeforeUnmount, ref, computed } from 'vue'
import { T } from '../lib/i18n.dev.js'

const props = defineProps({ open: Boolean, title: String, testid: { type: String, default: '' } })
const emit = defineEmits(['update:open'])
const panel = ref(null)
const titleId = computed(() => `ms-title-${Math.random().toString(36).slice(2, 8)}`)
let lastFocus = null
let savedOverflow = ''

function close() { emit('update:open', false) }
function focusables() {
  if (!panel.value) return []
  return Array.from(panel.value.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
    .filter((el) => el.offsetParent !== null)
}
function onKey(e) {
  if (e.key === 'Escape') { e.stopPropagation(); close(); return }
  if (e.key === 'Tab' && panel.value) {
    const list = focusables()
    if (!list.length) { e.preventDefault(); panel.value.focus(); return }
    const first = list[0], last = list[list.length - 1]
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.value)) {
      e.preventDefault(); last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus()
    }
  }
}
watch(() => props.open, (v) => {
  if (v) {
    lastFocus = document.activeElement
    savedOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKey, true)
    requestAnimationFrame(() => panel.value?.focus())
  } else {
    document.removeEventListener('keydown', onKey, true)
    document.body.style.overflow = savedOverflow
    lastFocus?.focus?.()
  }
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey, true)
  if (props.open) document.body.style.overflow = savedOverflow
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="mobile-sheet-mask" @click.self="close" role="dialog" aria-modal="true" :aria-labelledby="titleId" :data-testid="testid || undefined">
      <div ref="panel" class="mobile-sheet" tabindex="-1" :aria-labelledby="titleId" :data-testid="testid ? testid + '-panel' : undefined">
        <div class="mobile-sheet-head">
          <strong :id="titleId">{{ title || T('shell.paramTitle') }}</strong>
          <button type="button" class="btn ghost sheet-close" :aria-label="T('shell.sheetClose')" @click="close">
            <i class="bi bi-x-lg"></i>
          </button>
        </div>
        <slot />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.sheet-close { min-width: 44px; min-height: 44px; }
</style>
