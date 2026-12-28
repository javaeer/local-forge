<script setup>
import { T } from '../../lib/i18n.dev.js'

const props = defineProps({
  canPrev: Boolean, canNext: Boolean, prevTitle: { type: String, default: '' }, nextTitle: { type: String, default: '' },
  pos: { type: Number, default: 0 }, total: { type: Number, default: 0 },
})
const emit = defineEmits(['prev', 'next'])
</script>

<template>
  <nav class="rn-cards" :aria-label="T('reader.prev') + ' / ' + T('reader.next')">
    <button type="button" class="rn-card" data-testid="reader-card-prev" :disabled="!canPrev" @click="emit('prev')">
      <span class="rn-dir"><i class="bi bi-chevron-left"></i> {{ T('reader.prev') }}</span>
      <span class="rn-name">{{ prevTitle || '—' }}</span>
    </button>
    <span class="rn-pos">{{ pos }} / {{ total }}</span>
    <button type="button" class="rn-card right" data-testid="reader-card-next" :disabled="!canNext" @click="emit('next')">
      <span class="rn-dir">{{ T('reader.next') }} <i class="bi bi-chevron-right"></i></span>
      <span class="rn-name">{{ nextTitle || '—' }}</span>
    </button>
  </nav>
</template>

<style scoped>
.rn-cards { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: stretch; gap: 10px; margin-top: 28px; padding-top: 16px; border-top: 1px solid var(--line); }
.rn-card { display: flex; flex-direction: column; gap: 4px; text-align: left; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line); background: var(--bg-2); color: var(--txt); cursor: pointer; min-height: 58px; min-width: 0; }
.rn-card.right { text-align: right; }
.rn-card:hover:not(:disabled) { border-color: var(--accent); }
.rn-card:disabled { opacity: .4; cursor: not-allowed; }
.rn-dir { font-size: 11.5px; color: var(--accent); }
.rn-name { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rn-pos { align-self: center; font-size: 12px; color: var(--faint); font-variant-numeric: tabular-nums; }
@media (max-width: 599px) {
  .rn-cards { grid-template-columns: 1fr 1fr; }
  .rn-pos { display: none; }
  .rn-card { min-height: 64px; }
}
</style>
