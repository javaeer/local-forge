<script setup>
import { computed } from 'vue'
import { listRouteNotes, removeBookmark, removeHighlight, exportNotesMarkdown, notesTick } from '../../lib/reader-notes.js'
import { copyWithToast } from '../../lib/clipboard.js'
import { pushToast } from '../../lib/toast.js'
import { T } from '../../lib/i18n.dev.js'

const props = defineProps({
  routeKey: { type: String, required: true },
  titleOf: { type: Function, default: null },
})
const emit = defineEmits(['jump'])

const groups = computed(() => {
  // eslint-disable-next-line no-unused-expressions
  notesTick.n
  return listRouteNotes(props.routeKey, props.titleOf)
})
const total = computed(() => groups.value.reduce((s, g) => s + g.bookmarks.length + g.highlights.length, 0))

function jump(itemId, para) {
  emit('jump', { itemId, para })
}
function delBookmark(itemId, id) {
  removeBookmark(props.routeKey, itemId, id)
}
function delHighlight(itemId, id) {
  removeHighlight(props.routeKey, itemId, id)
  pushToast('ok', T('reader.selectionRemoved'))
}
async function exportAll() {
  const md = exportNotesMarkdown(props.routeKey, props.titleOf)
  if (!md) return
  await copyWithToast(md, T('reader.exportNotesDone'))
}
</script>

<template>
  <div class="rnotes" data-testid="reader-notes">
    <p v-if="!total" class="rn-empty">{{ T('reader.notesEmpty') }}</p>
    <template v-else>
      <div v-for="g in groups" :key="g.itemId" class="rn-group">
        <button type="button" class="rn-title" @click="jump(g.itemId, 0)">{{ g.title }}</button>
        <div v-for="b in g.bookmarks" :key="b.id" class="rn-item">
          <button type="button" class="rn-link" @click="jump(g.itemId, b.para)">
            <i class="bi bi-bookmark-fill"></i> {{ T('reader.bookmark') }}
          </button>
          <button type="button" class="rn-x" :aria-label="T('reader.highlightDelete')" @click="delBookmark(g.itemId, b.id)"><i class="bi bi-x"></i></button>
        </div>
        <div v-for="h in g.highlights" :key="h.id" class="rn-item hl">
          <button type="button" class="rn-link" @click="jump(g.itemId, h.para)">
            <mark class="rn-quote">{{ h.text }}</mark>
            <span v-if="h.note" class="rn-note">{{ h.note }}</span>
          </button>
          <button type="button" class="rn-x" :aria-label="T('reader.highlightDelete')" @click="delHighlight(g.itemId, h.id)"><i class="bi bi-x"></i></button>
        </div>
      </div>
      <button type="button" class="btn ghost rn-export" @click="exportAll"><i class="bi bi-clipboard-text"></i> {{ T('reader.exportNotes') }}</button>
    </template>
  </div>
</template>

<style scoped>
.rnotes { display: flex; flex-direction: column; gap: 10px; }
.rn-empty { margin: 12px 4px; font-size: 13px; color: var(--faint); }
.rn-group { border-bottom: 1px solid var(--line); padding-bottom: 8px; }
.rn-title { border: 0; background: transparent; color: var(--accent); cursor: pointer; font-size: 12.5px; font-weight: 600; padding: 4px 2px; text-align: left; }
.rn-item { display: flex; align-items: flex-start; gap: 4px; }
.rn-link { flex: 1; min-width: 0; border: 0; background: transparent; color: var(--txt); cursor: pointer; font-size: 12.5px; text-align: left; padding: 5px 4px; line-height: 1.6; display: flex; flex-direction: column; gap: 3px; }
.rn-link:hover { background: var(--bg-2); border-radius: 6px; }
.rn-link i { color: var(--accent); }
.rn-quote { background: transparent; color: var(--txt); border-left: 2px solid var(--accent); padding-left: 6px; font-size: 12.5px; }
.rn-note { color: var(--muted); font-size: 12px; padding-left: 8px; }
.rn-x { border: 0; background: transparent; color: var(--muted); cursor: pointer; min-width: 28px; min-height: 28px; border-radius: 6px; }
.rn-x:hover { color: var(--danger); background: var(--bg-2); }
.rn-export { align-self: flex-start; min-height: 36px; font-size: 12.5px; }
</style>
