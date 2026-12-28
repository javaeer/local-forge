<script setup>
import { toasts, dismissToast } from '../lib/toast.js'
import { T } from '../lib/i18n.dev.js'
function runAction(t) {
  try { t.action?.fn?.() } catch { /* ignore */ }
  dismissToast(t.id)
}
</script>

<template>
  <div class="toast-host" data-testid="toast-host" aria-live="polite" aria-atomic="false">
    <transition-group name="toast">
      <div v-for="t in toasts" :key="t.id" class="toast" :class="[t.type, { leaving: t.leaving }]"
        :role="t.type === 'err' ? 'alert' : 'status'">
        <i class="bi" :class="{
          ok: 'bi-check-circle-fill',
          err: 'bi-exclamation-triangle-fill',
          info: 'bi-info-circle-fill',
        }[t.type] || 'bi-info-circle-fill'"></i>
        <span class="toast-text">{{ t.text }}</span>
        <button v-if="t.action" class="toast-action" type="button" @click="runAction(t)">{{ t.action.label }}</button>
        <button class="toast-x" @click="dismissToast(t.id)" :aria-label="T('ui.toasthost.close')"><i class="bi bi-x"></i></button>
      </div>
    </transition-group>
  </div>
</template>

<style scoped>
.toast-host {
  position: fixed;
  left: 50%;
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  z-index: 80;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  width: min(92vw, 440px);
  pointer-events: none;
}
.toast {
  pointer-events: auto;
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 11px 12px;
  border-radius: 10px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--txt);
  background: var(--panel-solid);
  border: 1px solid var(--line-strong);
  box-shadow: var(--shadow);
}
.toast i { font-size: 15px; margin-top: 1px; flex: none; }
.toast.ok i { color: var(--accent-2); }
.toast.err i { color: var(--danger); }
.toast.info i { color: var(--accent); }
.toast.err { border-color: var(--danger); }
.toast-text { flex: 1; word-break: break-word; }
.toast-action {
  flex: none; border: 1px solid var(--line-strong); background: transparent; color: var(--accent);
  cursor: pointer; font-size: 12px; padding: 2px 9px; border-radius: 7px; min-height: 28px;
}
.toast-x {
  flex: none; border: none; background: transparent; color: var(--muted);
  cursor: pointer; font-size: 14px; padding: 0 2px; line-height: 1; min-width: 24px;
}
.toast-x:hover { color: var(--txt); }
.toast-enter-active, .toast-leave-active { transition: .2s ease; }
.toast-enter-from { opacity: 0; transform: translateY(10px); }
.toast-leave-to { opacity: 0; transform: translateY(6px); }
@media (max-width: 599px) {
  .toast-host { bottom: calc(78px + env(safe-area-inset-bottom, 0px)); }
}
@media (prefers-reduced-motion: reduce) {
  .toast-enter-active, .toast-leave-active { transition: none; }
}
</style>
