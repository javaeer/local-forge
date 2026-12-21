<script setup>
// state: idle | working | done | error
defineProps({
  state: { type: String, default: 'idle' },
  label: { type: String, default: '' },
})
</script>

<template>
  <span class="statuspill" :class="state">
    <i v-if="state === 'working'" class="bi bi-arrow-repeat spin"></i>
    <i v-else-if="state === 'done'" class="bi bi-check-circle-fill"></i>
    <i v-else-if="state === 'error'" class="bi bi-exclamation-triangle-fill"></i>
    <i v-else class="bi bi-circle-fill dot-idle"></i>
    <span class="sp-label">{{ label }}</span>
  </span>
</template>

<style scoped>
.statuspill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 13px;
  border: 1px solid var(--line-strong);
  background: var(--panel-2);
  color: var(--muted);
  font-family: var(--mono);
  letter-spacing: .2px;
}
.statuspill .spin { animation: spspin .9s linear infinite; }
@keyframes spspin { to { transform: rotate(360deg); } }
.statuspill.working { color: var(--accent); border-color: rgba(232,149,74,.45); background: rgba(232,149,74,.1); }
.statuspill.done { color: var(--accent-2); border-color: rgba(52,211,153,.45); background: rgba(52,211,153,.1); }
.statuspill.error { color: var(--danger); border-color: rgba(251,113,133,.45); background: rgba(251,113,133,.1); }
.statuspill.idle .dot-idle { font-size: 10px; }
</style>
