<script setup>
import { ref, watch, nextTick, onBeforeUnmount } from 'vue'
import { confirmState, settleConfirm } from '../lib/confirm.js'
import { T } from '../lib/i18n.dev.js'

const okBtn = ref(null)
let lastFocus = null

function onKey(e) {
  if (!confirmState.open) return
  if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); settleConfirm(false) }
  else if (e.key === 'Tab') {
    const nodes = [document.querySelector('.cf-cancel'), document.querySelector('.cf-ok')].filter(Boolean)
    if (!nodes.length) return
    const first = nodes[0], last = nodes[nodes.length - 1]
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }
}
watch(() => confirmState.open, async (open) => {
  if (open) {
    lastFocus = document.activeElement
    document.addEventListener('keydown', onKey, true)
    await nextTick()
    ;(confirmState.danger ? document.querySelector('.cf-cancel') : okBtn.value)?.focus()
  } else {
    document.removeEventListener('keydown', onKey, true)
    lastFocus?.focus?.()
  }
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKey, true))
</script>

<template>
  <Teleport to="body">
    <div v-if="confirmState.open" class="cf-mask" @click.self="settleConfirm(false)">
      <div class="cf-panel" role="alertdialog" aria-modal="true" aria-labelledby="cf-title" aria-describedby="cf-body">
        <h3 id="cf-title" class="cf-title">{{ confirmState.title }}</h3>
        <p v-if="confirmState.body" id="cf-body" class="cf-body">{{ confirmState.body }}</p>
        <div class="cf-actions">
          <button type="button" class="btn ghost cf-cancel" @click="settleConfirm(false)">{{ confirmState.cancelText || T('ui.confirm.cancel') }}</button>
          <button ref="okBtn" type="button" class="btn cf-ok" :class="{ danger: confirmState.danger }" @click="settleConfirm(true)">{{ confirmState.okText || T('ui.confirm.ok') }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.cf-mask {
  position: fixed; inset: 0; z-index: 90; display: flex; align-items: center; justify-content: center;
  padding: 18px; background: rgba(0, 0, 0, .55);
}
.cf-panel {
  width: min(400px, 100%); padding: 18px 18px 14px; border-radius: 14px;
  background: var(--panel-solid); border: 1px solid var(--line-strong); box-shadow: var(--shadow);
}
.cf-title { margin: 0 0 8px; font-size: 16px; color: var(--txt); }
.cf-body { margin: 0 0 14px; font-size: 13px; line-height: 1.7; color: var(--muted); }
.cf-actions { display: flex; justify-content: flex-end; gap: 8px; }
.cf-actions .btn { min-height: 40px; }
.cf-ok.danger { border-color: var(--danger); color: var(--danger); }
</style>
