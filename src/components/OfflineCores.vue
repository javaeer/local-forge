<script setup>
// 离线内核管理面板（A-3）。
// 让用户按需把 WASM 内核（压缩/OCR/媒体）缓存到本地，实现"真正的离线可用"，
// 而不是仅在首次联网使用时被动缓存。与 public/sw.js 的 PRECACHE_CORES 协议对接。
import { ref, computed, onMounted } from 'vue'
import { swSupported, precacheCores, coreStatus, clearCores, CORE_GROUPS_META, CORE_GROUP_IDS } from '../lib/offline.js'
import { proActive } from '../lib/pro-status.js'
import { t } from '../lib/i18n.js'

// 按使用场景分五组，默认收起，避免 12 张卡把首页撑到 900px+。
const GROUP_DEFS = [
  { id: 'pack', icon: 'bi-file-earmark-zip', labelKey: 'offline.gPack', ids: ['archive'] },
  { id: 'media', icon: 'bi-film', labelKey: 'offline.gMedia', ids: ['media', 'media-st'] },
  { id: 'doc', icon: 'bi-file-earmark-text', labelKey: 'offline.gDoc', ids: ['pdf', 'ocr', 'ocr-lang'] },
  { id: 'know', icon: 'bi-journal-bookmark', labelKey: 'offline.gKnow', ids: ['dict', 'dict-en', 'classics', 'classics-full', 'tcm'] },
  { id: 'pro', icon: 'bi-stars', labelKey: 'offline.gPro', ids: ['mediapipe'] },
]

// 推荐核心：覆盖最常用工具的离线组合（不含重型媒体与 Pro 内核）。
const RECOMMENDED = ['archive', 'dict', 'dict-en', 'pdf', 'ocr', 'classics', 'tcm']

const supported = swSupported()
const status = ref(null)          // { groupId: { cached, total, ready } }
const busy = ref(false)
const progress = ref({ done: 0, total: 0, bytes: 0 })
const note = ref('')

const groups = computed(() =>
  CORE_GROUPS_META.map((g) => ({
    ...g,
    name: t(g.labelKey),
    size: t('offline.sizeAbout', { size: `${g.mb} MB` }),
    locked: !!g.proOnly && !proActive.value,
    st: (status.value || {})[g.id] || { cached: 0, total: 0, ready: false },
  })))
const byId = computed(() => Object.fromEntries(groups.value.map((g) => [g.id, g])))
const grouped = computed(() => GROUP_DEFS.map((def) => {
  const items = def.ids.map((id) => byId.value[id]).filter(Boolean)
  return { ...def, items, ready: items.filter((x) => x.st.ready).length }
}))
const readyCount = computed(() => groups.value.filter((g) => g.st.ready).length)
const pct = computed(() => (progress.value.total ? Math.round((progress.value.done / progress.value.total) * 100) : 0))
const human = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB')
const recSize = computed(() => {
  const mb = RECOMMENDED.reduce((n, id) => n + (CORE_GROUPS_META.find((g) => g.id === id)?.mb || 0), 0)
  return `${Math.round(mb)} MB`
})

async function refresh() {
  if (!supported) return
  status.value = await coreStatus()
}
async function fetchIds(ids) {
  if (busy.value || !supported) return
  busy.value = true
  progress.value = { done: 0, total: 0, bytes: 0 }
  note.value = ''
  const res = await precacheCores(ids, (p) => { progress.value = p })
  await refresh()
  busy.value = false
  note.value = res && !res.error ? t('offline.done', { n: res.done, size: human(res.bytes || 0) }) : t('offline.failed')
}
function fetchGroup(id) { return fetchIds([id]) }
// 未授权时跳过 Pro 专属组，避免免费用户白下载无法使用的内核。
function allowed(ids) {
  return proActive.value ? ids : ids.filter((id) => !CORE_GROUPS_META.find((g) => g.id === id)?.proOnly)
}
function fetchRecommended() { return fetchIds(allowed(RECOMMENDED)) }
function fetchAll() { return fetchIds(allowed(CORE_GROUP_IDS)) }
async function wipe() {
  if (busy.value || !supported) return
  busy.value = true
  await clearCores()
  await refresh()
  progress.value = { done: 0, total: 0, bytes: 0 }
  busy.value = false
  note.value = t('offline.cleared')
}

onMounted(refresh)
</script>

<template>
  <div id="offline" class="panel offline">
    <div class="offline-head">
      <h3 style="margin:0"><i class="bi bi-cloud-arrow-down"></i> {{ t('offline.title') }}</h3>
      <span class="badge" :class="{ ok: readyCount > 0 }">
        <i class="bi" :class="readyCount > 0 ? 'bi-check-circle' : 'bi-circle'"></i>
        {{ readyCount }}/{{ groups.length }}
      </span>
    </div>
    <p class="offline-desc">{{ t('offline.desc') }}</p>

    <p v-if="!supported" class="offline-warn"><i class="bi bi-exclamation-triangle"></i> {{ t('offline.unsupported') }}</p>

    <template v-else>
      <div class="actions">
        <button class="btn ghost sm rec-btn" :disabled="busy" @click="fetchRecommended">
          <i class="bi bi-cloud-download"></i> {{ t('offline.rec', { size: recSize }) }}
        </button>
        <button class="btn ghost sm" :disabled="busy" @click="fetchAll">
          <i class="bi bi-box-seam"></i> {{ t('offline.fetchAll') }}
        </button>
        <button class="btn ghost sm" :disabled="busy || readyCount === 0" @click="wipe">
          <i class="bi bi-trash3"></i> {{ t('offline.clear') }}
        </button>
      </div>

      <div class="groups">
        <details v-for="grp in grouped" :key="grp.id" class="ogroup" :data-group="grp.id">
          <summary>
            <i class="bi" :class="grp.icon"></i>
            <span class="glabel">{{ t(grp.labelKey) }}</span>
            <span class="gcount">{{ grp.ready }}/{{ grp.items.length }}</span>
            <i class="bi bi-chevron-down chev"></i>
          </summary>
          <div class="grid">
            <div v-for="g in grp.items" :key="g.id" class="card" :class="{ ready: g.st.ready, locked: g.locked }" :title="g.locked ? t('offline.proOnlyHint') : undefined">
              <div class="card-row1">
                <span class="name">{{ g.name }}</span>
                <span class="state" :class="{ ready: g.st.ready }">
                  <i class="bi" :class="g.locked ? 'bi-lock' : (g.st.ready ? 'bi-check-circle-fill' : 'bi-download')"></i>
                  <template v-if="g.locked">{{ t('offline.proOnly') }}</template>
                  <template v-else-if="g.st.ready">{{ t('offline.ready') }}</template>
                  <template v-else>{{ g.st.cached }}/{{ g.st.total }}</template>
                </span>
              </div>
              <div class="card-row2">
                <span class="size">{{ g.size }}</span>
                <button class="btn ghost sm" :disabled="busy || g.st.ready || g.locked" @click="fetchGroup(g.id)">
                  <i class="bi" :class="g.locked ? 'bi-lock' : (g.st.ready ? 'bi-check-lg' : 'bi-cloud-download')"></i>
                  {{ g.locked ? t('offline.proOnly') : (g.st.ready ? t('offline.cached') : t('offline.fetch')) }}
                </button>
              </div>
            </div>
          </div>
        </details>
      </div>

      <div v-if="busy" class="prog">
        <div class="prog-bar"><span :style="{ width: pct + '%' }"></span></div>
        <span class="prog-txt">{{ progress.done }}/{{ progress.total }} · {{ pct }}% · {{ human(progress.bytes || 0) }}</span>
      </div>

      <p v-if="note" class="note">{{ note }}</p>
    </template>
  </div>
</template>

<style scoped>
.offline-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; }
.offline-head h3 { font-size: 15px; display: flex; align-items: center; gap: 8px; }
.offline-head h3 i { color: var(--accent); }
.badge {
  display: inline-flex; align-items: center; gap: 5px; font-size: 12px; padding: 3px 10px;
  border-radius: 999px; border: 1px solid var(--line); color: var(--muted);
}
.badge.ok { color: var(--accent-2); border-color: rgba(52,211,153,.4); background: rgba(52,211,153,.08); }
.offline-desc { color: var(--muted); font-size: 13px; line-height: 1.7; margin: 0 0 12px; }
.offline-warn { color: var(--warn); font-size: 13px; margin: 0; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.rec-btn { color: var(--accent-ink, #a84e1b); border-color: var(--accent); }
.rec-btn:hover { background: var(--grad-soft); color: var(--accent-ink, #a84e1b); }
.btn.sm { padding: 6px 11px; font-size: 13px; }
.groups { display: flex; flex-wrap: wrap; gap: 8px; }
.ogroup { flex: 0 0 auto; border: 1px solid var(--line); border-radius: 999px; background: rgba(127,127,127,.04); }
.ogroup[open] { flex-basis: 100%; border-radius: 10px; }
.ogroup > summary {
  cursor: pointer; list-style: none; display: flex; align-items: center; gap: 8px;
  padding: 8px 13px; font-size: 12.5px; color: var(--txt); min-height: 40px;
}
.ogroup > summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 999px; }
.ogroup > summary::-webkit-details-marker { display: none; }
.ogroup > summary:hover { color: var(--accent); }
.ogroup > summary > i:first-child { color: var(--accent); }
.glabel { font-weight: 600; }
.gcount { margin-left: auto; font-size: 12px; color: var(--faint); font-variant-numeric: tabular-nums; }
.chev { color: var(--faint); transition: transform .15s; }
.ogroup[open] .chev { transform: rotate(180deg); }
.ogroup[open] > summary { border-bottom: 1px solid var(--line); border-radius: 10px 10px 0 0; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; padding: 10px 12px; align-items: stretch; }
.card {
  display: flex; flex-direction: column; gap: 8px; padding: 11px 12px; border-radius: 10px;
  border: 1px solid var(--line); background: var(--panel-2);
  min-width: 0;
}
.card.ready { border-color: rgba(52,211,153,.35); background: rgba(52,211,153,.06); }
.card.locked { opacity: .72; }
.card-row1 { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.card-row2 { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.name { font-size: 13px; font-weight: 600; color: var(--txt); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.size { font-size: 12px; color: var(--faint); white-space: nowrap; }
.state { font-size: 12px; color: var(--muted); display: inline-flex; align-items: center; gap: 4px; flex: none; white-space: nowrap; }
.state.ready { color: var(--accent-2); }
.prog { margin-top: 12px; display: flex; flex-direction: column; gap: 6px; }
.prog-bar { height: 6px; border-radius: 999px; background: var(--line); overflow: hidden; }
.prog-bar span { display: block; height: 100%; background: var(--grad); transition: width .2s; }
.prog-txt { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.note { margin: 12px 0 0; font-size: 13px; color: var(--accent-2); }
</style>
