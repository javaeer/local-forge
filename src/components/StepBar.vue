<script setup>
// steps: [{ label, state }]  state: 'done' | 'active' | 'todo' | 'error'
defineProps({
  steps: { type: Array, default: () => [] },
})
</script>

<template>
  <ol class="stepbar">
    <li v-for="(s, i) in steps" :key="i" class="step" :class="s.state || 'todo'">
      <span class="dot">
        <i v-if="s.state === 'done'" class="bi bi-check-lg"></i>
        <i v-else-if="s.state === 'error'" class="bi bi-exclamation-lg"></i>
        <template v-else>{{ i + 1 }}</template>
      </span>
      <span class="lbl">{{ s.label }}</span>
      <span v-if="i < steps.length - 1" class="bar"></span>
    </li>
  </ol>
</template>

<style scoped>
.stepbar {
  list-style: none;
  display: flex;
  flex-wrap: wrap;
  gap: 0;
  padding: 0;
  margin: 14px 0 4px;
}
.step {
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 16px 6px 0;
  color: var(--muted);
  font-size: 13px;
  flex: 0 0 auto;
}
.dot {
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 700;
  border: 1px solid var(--line-strong);
  background: var(--panel-solid);
  color: var(--muted);
  font-family: var(--mono);
  z-index: 1;
}
.bar {
  position: absolute;
  left: 24px;
  top: 50%;
  width: 16px;
  height: 2px;
  background: var(--line);
  transform: translateY(-50%);
}
.step.active { color: var(--txt); }
.step.active .dot {
  border-color: var(--accent);
  color: var(--accent);
  box-shadow: 0 0 12px rgba(232,149,74,.4);
}
.step.done .dot {
  border-color: var(--accent-2);
  background: linear-gradient(120deg, var(--accent-2), #22d3ee);
  color: var(--on-accent);
}
.step.done .bar { background: var(--accent-2); }
.step.error .dot {
  border-color: var(--danger);
  color: var(--danger);
}
.step.error { color: var(--danger); }
.lbl { white-space: nowrap; }
</style>
