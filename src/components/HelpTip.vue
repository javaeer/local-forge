<script setup>
import { ref } from 'vue'
import { T } from '../lib/i18n.dev.js'

const props = defineProps({
  title: { type: String, default: '' },
  icon: { type: String, default: 'bi-info-circle' },
  open: { type: Boolean, default: false },
  tone: { type: String, default: 'info' }, // info | warn | tip
})
// 默认全部收起；warn 级安全说明每会话仅自动显著提示一次，避免首屏被说明文字占满。
const WARN_KEY = 'lf-warn-tip-shown'
let warnShown = false
try { warnShown = sessionStorage.getItem(WARN_KEY) === '1' } catch { /* ignore */ }
const show = ref(props.open || (props.tone === 'warn' && !warnShown))
if (show.value && props.tone === 'warn' && !props.open) {
  warnShown = true
  try { sessionStorage.setItem(WARN_KEY, '1') } catch { /* ignore */ }
}
</script>

<template>
  <div class="helptip" :class="[tone, { open: show }]">
    <button class="ht-head" type="button" :aria-expanded="show" @click="show = !show">
      <i class="bi" :class="icon"></i>
      <span class="ht-title">{{ title || T('ui.helptip.defaultTitle') }}</span>
      <i class="bi ht-caret" :class="show ? 'bi-chevron-up' : 'bi-chevron-down'"></i>
    </button>
    <div v-show="show" class="ht-body">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.helptip {
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--panel-solid);
  margin: 14px 0;
  overflow: hidden;
}
.ht-head {
  width: 100%; min-height: 44px;
  display: flex; align-items: center; gap: 9px;
  padding: 10px 14px;
  background: transparent; border: none;
  color: var(--txt); font-size: 14px; font-weight: 600;
  cursor: pointer; text-align: left;
}
.ht-head i:first-child { color: var(--accent); font-size: 16px; }
.ht-title { flex: 1; }
.ht-caret { color: var(--muted); font-size: 13px; transition: .15s; }
.helptip.warn { border-color: var(--warn); border-left-width: 3px; }
.helptip.warn .ht-head i:first-child { color: var(--warn); }
.helptip.tip .ht-head i:first-child { color: var(--accent-2); }
.ht-body {
  padding: 2px 16px 14px 16px;
  color: var(--muted); font-size: 14px; line-height: 1.7;
}
.ht-body :deep(ul), .ht-body :deep(ol) { margin: 6px 0; padding-left: 18px; }
.ht-body :deep(li) { margin: 3px 0; }
.ht-body :deep(b) { color: var(--txt); }
.ht-body :deep(code) { font-family: var(--mono); background: var(--line); padding: 1px 6px; border-radius: 6px; font-size: 12px; }
</style>
