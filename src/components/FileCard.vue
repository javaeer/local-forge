<script setup>
import { formatSize } from '../utils.js'
import { T } from '../lib/i18n.dev.js'

defineProps({
  name: { type: String, default: '' },
  size: { type: Number, default: 0 },
  icon: { type: String, default: 'bi-file-earmark' },
  removable: { type: Boolean, default: false },
})
const emit = defineEmits(['remove'])
</script>

<template>
  <div class="file-card">
    <i class="bi" :class="icon"></i>
    <span class="fc-main">
      <span class="fc-name" :title="name">{{ name }}</span>
      <small v-if="size" class="fc-size">{{ formatSize(size) }}</small>
    </span>
    <button v-if="removable" type="button" class="fc-x" :aria-label="T('ui.dropzone.remove')" :title="T('ui.dropzone.remove')" @click.stop="emit('remove')">
      <i class="bi bi-x-lg"></i>
    </button>
  </div>
</template>

<style scoped>
.file-card {
  display: flex; align-items: center; gap: 9px; min-width: 0; width: 100%;
  padding: 7px 9px; border-radius: 8px; background: var(--bg-2); border: 1px solid var(--line);
}
.file-card > i { color: var(--accent); font-size: 16px; flex: none; }
.fc-main { display: flex; flex-direction: column; min-width: 0; flex: 1; text-align: left; }
.fc-name { font-size: 13px; color: var(--txt); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fc-size { font-size: 11.5px; color: var(--faint); }
.fc-x {
  flex: none; border: 0; background: transparent; color: var(--muted); cursor: pointer;
  min-width: 30px; min-height: 30px; border-radius: 6px;
}
.fc-x:hover { color: var(--txt); background: var(--line); }
</style>
