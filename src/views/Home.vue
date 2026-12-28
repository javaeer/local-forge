<script setup>
import { ref, computed, inject, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { TOOLS, PROCESS_COUNT } from '../lib/formats.js'
import { NAV, SPACES, navByPath, navTitle } from '../lib/nav.js'
import { getHistory, clearHistory, restoreHistory } from '../lib/history.js'
import { listResume, clearResume, restoreResume } from '../lib/resume.js'
import { typeOfName, TYPE_META, FILTER_ORDER, FILTER_LABEL_KEY } from '../lib/filetype.js'
import { t, tr, locale } from '../lib/i18n.js'
import { T } from '../lib/i18n.dev.js'
import { APP_COMMANDS_KEY } from '../lib/app-commands.js'
import { hintsForFiles } from '../lib/route-hint.js'
import { pushToast } from '../lib/toast.js'
import { askConfirm } from '../lib/confirm.js'
import { formatSize } from '../utils.js'
import { stageFiles } from '../lib/drop-files.js'
import TaskBoard from '../components/TaskBoard.vue'

const router = useRouter()
// 复用 App.vue 通过 Symbol key 暴露的全局命令；TaskBoard 只 emit，不自建面板。
const appCommands = inject(APP_COMMANDS_KEY, {})
function openPalette() { appCommands.openPalette?.() }
const recent = ref([])
const resumable = ref([])
const filter = ref('all')
const smartDrag = ref(false)
const hint = ref(null)
const lastFiles = ref([])
const smartInput = ref(null)
function applyDropped(files) {
  smartDrag.value = false
  if (!files || !files.length) return
  lastFiles.value = Array.from(files)
  hint.value = hintsForFiles(files)
}
function onSmartDrop(e) { applyDropped(Array.from((e.dataTransfer && e.dataTransfer.files) || [])) }
function onSmartPick(e) { applyDropped(Array.from((e.target.files) || [])); e.target.value = '' }
function goHint(a) {
  if (!hint.value) return
  stageFiles(lastFiles.value)
  router.push(a.route)
}

async function loadRecent() {
  try {
    const list = await getHistory()
    // 兼容老记录：缺失 type 时按文件名推断
    recent.value = list.map((r) => ({ ...r, type: r.type || typeOfName(r.name) }))
  } catch { recent.value = [] }
  // 可恢复任务：仅列出仍有效的快照（resume.js 已按 TTL 过滤）
  try { resumable.value = listResume() } catch { resumable.value = [] }
}
async function clearRecent() {
  if (!recent.value.length) return
  const ok = await askConfirm({
    title: T('ui.confirm.clearRecent'), body: T('ui.confirm.clearRecentBody'),
    okText: T('ui.common.cleared'), cancelText: T('ui.confirm.cancel'), danger: true,
  })
  if (!ok) return
  const snap = recent.value.slice()
  await clearHistory()
  recent.value = []
  pushToast('ok', T('ui.common.cleared'), {
    action: { label: T('ui.common.undo'), fn: async () => { await restoreHistory(snap); await loadRecent(); pushToast('ok', T('ui.common.restored')) } },
  })
}
async function clearAllResume() {
  if (!resumable.value.length) return
  const ok = await askConfirm({
    title: T('ui.confirm.clearResume'), body: T('ui.confirm.clearResumeBody'),
    okText: T('ui.common.cleared'), cancelText: T('ui.confirm.cancel'), danger: true,
  })
  if (!ok) return
  const snap = resumable.value.slice()
  clearResume()
  resumable.value = []
  pushToast('ok', T('ui.common.cleared'), {
    action: { label: T('ui.common.undo'), fn: () => { restoreResume(snap); resumable.value = snap; pushToast('ok', T('ui.common.restored')) } },
  })
}
const pickedTotal = computed(() => lastFiles.value.reduce((n, f) => n + (f.size || 0), 0))
function resumeTo(r) { if (r && r.route) router.push(r.route) }
function iconOf(path) { return (navByPath(String(path || '').split('?')[0]) || {}).icon || 'bi-clock-history' }
function titleOf(path) { const b = String(path || '').split('?')[0]; return navTitle(navByPath(b)) || b }
function ago(ts) {
  const s = Math.floor((Date.now() - (ts || 0)) / 1000)
  if (s < 60) return t('home.justNow')
  if (s < 3600) return t('home.minAgo', { n: Math.floor(s / 60) })
  if (s < 86400) return t('home.hourAgo', { n: Math.floor(s / 3600) })
  return t('home.dayAgo', { n: Math.floor(s / 86400) })
}

const filters = computed(() => {
  const present = new Set(recent.value.map((r) => r.type))
  return FILTER_ORDER.filter((f) => f === 'all' || present.has(f))
})
const filteredRecent = computed(() =>
  filter.value === 'all' ? recent.value : recent.value.filter((r) => r.type === filter.value))
const metaOf = (type) => TYPE_META[type] || TYPE_META.other
const filterLabel = (f) => t(FILTER_LABEL_KEY[f] || f)

onMounted(loadRecent)
</script>

<template>
  <!-- 英雄区 -->
  <section class="hero">
    <span class="hero-badge"><i class="bi bi-hammer"></i> {{ t('home.badge') }}</span>
    <h1 class="hero-title">{{ T('shell.dropSmartTitle') }}</h1>
    <p class="hero-sub">{{ T('shell.dropSmartSub') }}</p>
  </section>

  <!-- 智能拖放入口：拖入文件自动推荐处理动作（切片二接入 route-hint.js） -->
  <div class="drop-smart" :class="{ drag: smartDrag }" data-testid="drop-smart" @dragover.prevent="smartDrag = true"
       @dragleave.prevent="smartDrag = false" @drop.prevent="onSmartDrop">
    <i class="bi bi-cloud-arrow-up"></i>
    <span v-if="lastFiles.length" class="ds-picked" data-testid="drop-smart-picked">
      {{ T('ui.dropzone.selectedN', { n: lastFiles.length, size: formatSize(pickedTotal) }) }}
    </span>
    <button type="button" class="btn" @click="smartInput?.click()">{{ T('shell.dropSmartPick') }}</button>
    <input ref="smartInput" type="file" multiple hidden @change="onSmartPick" />
  </div>

  <!-- 智能推荐：按扩展名与数量给出 2~3 个候选工序，点击直达并自动填入文件 -->
  <div v-if="hint && hint.actions.length" class="hint-panel" data-testid="smart-hint">
    <div class="hint-head">
      <strong><i class="bi bi-magic"></i> {{ T('shell.hintTitle') }}</strong>
      <span>{{ hint.files.length }} · {{ hint.groups.map((g) => g.type).join(' + ') }}</span>
      <button type="button" class="btn ghost" @click="hint = null">{{ T('shell.hintClear') }}</button>
    </div>
    <div class="hint-list">
      <button v-for="a in hint.actions" :key="a.route" type="button" class="hint-item"
        :data-route="a.route" @click="goHint(a)">
        <i class="bi" :class="(navByPath(a.route.split('?')[0]) || {}).icon || 'bi-arrow-right'"></i>
        <span class="hi-body">
          <b>{{ T(a.titleKey) }}</b>
          <small>{{ T(a.reasonKey) }}</small>
        </span>
        <span class="hi-conf">{{ Math.round(a.confidence * 100) }}%</span>
        <i class="bi bi-arrow-right hi-arrow"></i>
      </button>
    </div>
  </div>

  <!-- 三大空间总览 -->
  <div class="space-cards">
    <RouterLink v-for="sp in SPACES" :key="sp.id" :to="'/spaces/' + sp.id" class="space-card" :data-space="sp.id">
      <i class="bi" :class="sp.icon"></i>
      <h2>{{ T(sp.titleKey) }}</h2>
      <p>{{ T('space.' + sp.id + 'Desc') }}</p>
    </RouterLink>
  </div>

  <!-- 任务入口层：从「想做什么」直达工序；全部工序折叠在后，老路径不丢 -->
  <TaskBoard @open-palette="openPalette" />

  <!-- 工具分组（默认折叠，展开后与原首页完全一致） -->
  <details id="all-tools" class="all-tools">
    <summary><i class="bi bi-grid"></i> {{ T('task.allTools', { n: PROCESS_COUNT }) }}</summary>
  <div v-for="g in TOOLS" :key="g.groupKey || g.group" class="cat">
    <h2 class="cat-title"><i class="bi bi-collection"></i> {{ T(g.groupKey) }}</h2>
    <p v-if="g.noteKey" class="cat-note">{{ T(g.noteKey) }}</p>
    <div class="tools">
      <RouterLink v-for="item in g.items" :key="item.to" :to="item.to" class="tool-card">
        <i class="bi" :class="item.icon"></i>
        <h3>{{ T(item.titleKey) }}</h3>
        <p>{{ T(item.descKey) }}</p>
      </RouterLink>
    </div>
  </div>
  </details>

  <!-- 可恢复任务（条件出现：仅在存在有效快照时显示；与"最近使用"分离） -->
  <div v-if="resumable.length" id="resumable" class="panel resumable">
    <div class="recent-head">
      <h3 style="margin:0"><i class="bi bi-arrow-repeat"></i> {{ T('task.resumeTitle') }}</h3>
      <button class="btn ghost sm" @click="clearAllResume">
        <i class="bi bi-eraser"></i> {{ T('task.resumeClear') }}
      </button>
    </div>
    <div class="recent-list">
      <button v-for="r in resumable" :key="r.id" class="recent-item" @click="resumeTo(r)">
        <i class="bi" :class="iconOf(r.route)"></i>
        <span class="recent-title">{{ titleOf(r.route) }}</span>
        <span class="resume-progress" v-if="r.progress > 0 && r.progress < 1">{{ Math.round(r.progress * 100) }}%</span>
        <i class="bi bi-arrow-right-short step-arrow"></i>
      </button>
    </div>
  </div>

  <!-- 最近处理（纯本地，IndexedDB；支持按文件类型筛选；位置由底部上移至任务层之后） -->
  <div id="recent" class="panel recent" :class="{ 'is-empty': !recent.length }">
    <div class="recent-head">
      <h3 style="margin:0"><i class="bi bi-clock-history"></i> {{ t('home.recent') }}</h3>
      <button v-if="recent.length" class="btn ghost sm" @click="clearRecent">
        <i class="bi bi-eraser"></i> {{ t('home.clear') }}
      </button>
      <p v-else class="recent-empty">{{ t('home.recentEmpty') }}</p>
    </div>

    <div v-if="recent.length" class="recent-filters">
      <button
        v-for="f in filters" :key="f" type="button"
        class="chip" :class="{ active: filter === f }" @click="filter = f"
      >
        <i v-if="f !== 'all'" class="bi" :class="metaOf(f).icon"></i>
        {{ filterLabel(f) }}
      </button>
    </div>

    <div v-if="filteredRecent.length" class="recent-list">
      <button v-for="r in filteredRecent" :key="r.id" class="recent-item" @click="router.push(r.path)">
        <i class="bi" :class="iconOf(r.path)"></i>
        <span class="recent-title">{{ titleOf(r.path) }}</span>
        <span class="recent-name" v-if="r.name">{{ r.name }}</span>
        <span class="recent-type" :style="{ color: metaOf(r.type).color }" :title="filterLabel(r.type)">
          <i class="bi" :class="metaOf(r.type).icon"></i>
        </span>
        <span class="recent-time">{{ ago(r.t) }}</span>
      </button>
    </div>
  </div>

</template>

<style scoped>
.hero {
  position: relative;
  padding: 10px 0 4px;
}
.hero-badge {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--accent);
  border: 1px solid rgba(232,149,74,.35);
  background: rgba(232,149,74,.08);
  padding: 5px 12px;
  border-radius: 999px;
  margin-bottom: 10px;
}
.hero-title {
  font-size: clamp(26px, 7vw, 34px);
  line-height: 1.2;
  margin: 0 0 10px;
  font-weight: 800;
  letter-spacing: .2px;
}
.hero-title .grad {
  background: var(--grad);
  -webkit-background-clip: text; background-clip: text; color: transparent;
}
.hero-sub {
  color: var(--muted);
  font-size: 15px;
  line-height: 1.7;
  max-width: 640px;
  margin: 0 0 12px;
}
.hero-hint { display: flex; align-items: center; gap: 7px; margin: 14px 0 0; font-size: 13px; color: var(--muted); }
.hero-hint i { color: var(--accent); }

.all-tools {
  margin: 0 0 22px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: rgba(127,127,127,.04);
  padding: 0 12px 12px;
}
.all-tools > summary {
  cursor: pointer; list-style: none;
  display: flex; align-items: center; gap: 8px;
  padding: 12px 4px; font-size: 13px; font-weight: 600;
  color: var(--muted);
}
.all-tools > summary::-webkit-details-marker { display: none; }
.all-tools > summary:hover { color: var(--accent); }
.all-tools[open] > summary { border-bottom: 1px solid var(--line); margin-bottom: 12px; }
.all-tools > summary i { color: var(--accent); }
.all-tools > summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

.recent-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; gap: 10px; flex-wrap: wrap; }.recent-head h3 { font-size: 15px; display: flex; align-items: center; gap: 8px; }
.recent.is-empty { padding: 12px 16px; }
.recent.is-empty .recent-head { margin-bottom: 0; flex-wrap: nowrap; gap: 8px; }
.recent.is-empty .recent-head h3 { flex: none; white-space: nowrap; }
@media (max-width: 600px) { .recent-empty { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } }
.recent-head h3 i { color: var(--accent); }
.recent-filters { display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 12px; }
.chip {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 5px 12px; border-radius: 999px; cursor: pointer; font-size: 13px;
  border: 1px solid var(--line);
  background: var(--panel-2); color: var(--muted);
  transition: .15s;
}
.chip:hover { border-color: rgba(232,149,74,.45); color: var(--txt); }
.chip.active {
  border-color: rgba(232,149,74,.5); color: var(--accent);
  background: var(--grad-soft);
}
.chip i { font-size: 13px; }
.recent-list { display: flex; flex-direction: column; gap: 6px; }
.recent-item {
  display: flex; align-items: center; gap: 10px; width: 100%; text-align: left;
  padding: 9px 11px; border-radius: 10px; cursor: pointer;
  border: 1px solid var(--line); background: var(--panel-2);
  color: var(--txt); font-size: 13px; transition: .15s;
}
.recent-item:hover { border-color: rgba(232,149,74,.45); background: var(--grad-soft); }
.recent-item i { color: var(--accent); font-size: 15px; width: 18px; text-align: center; }
.recent-title { font-weight: 600; flex: none; }
.recent-name { color: var(--muted); font-family: var(--mono); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 40%; }
.recent-type { flex: none; display: inline-flex; }
.recent-type i { width: auto; font-size: 14px; }
.recent-time { margin-left: auto; color: var(--faint); font-size: 12px; flex: none; }
.recent-empty { color: var(--faint); font-size: 13px; margin: 0; }
.resumable { border-color: rgba(232,149,74,.32); }
.resumable .recent-head h3 i { color: var(--accent); }
.resume-progress { color: var(--accent); font-size: 12px; font-family: var(--mono); }
.resumable .step-arrow { margin-left: auto; color: var(--faint); }
.btn.sm { padding: 6px 11px; font-size: 13px; }

.drop-smart {
  display: flex; align-items: center; justify-content: center; gap: 14px; flex-wrap: wrap;
  padding: 14px 20px; margin: 14px 0 18px;
  border: 1px dashed var(--line-strong); border-radius: 12px;
  background: var(--panel-solid);
}
.drop-smart.drag { border-color: var(--accent); border-style: solid; }
.drop-smart > i { font-size: 28px; color: var(--accent); flex: none; }
.ds-picked { font-size: 13px; color: var(--txt); background: var(--bg-2); border: 1px solid var(--line); border-radius: 999px; padding: 4px 12px; }

.space-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 20px; }
.space-card {
  display: block; padding: 16px; border: 1px solid var(--line); border-radius: 12px;
  background: var(--panel-solid); color: var(--txt); text-decoration: none; transition: .15s;
}
.space-card:hover { border-color: var(--accent); }
.space-card i { font-size: 22px; color: var(--accent); }
.space-card h2 { font-size: 16px; margin: 8px 0 4px; }
.space-card p { font-size: 13px; color: var(--muted); margin: 0; line-height: 1.6; }

.hint-panel { margin: -6px 0 18px; padding: 14px 16px; border: 1px solid var(--line-strong); border-radius: 12px; background: var(--panel-solid); }
.hint-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.hint-head strong { font-size: 15px; color: var(--txt); }
.hint-head strong i { color: var(--accent); }
.hint-head span { color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }
.hint-head .btn { margin-left: auto; }
.hint-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; }
.hint-item {
  display: flex; align-items: center; gap: 10px; min-height: 56px; padding: 10px 12px;
  border: 1px solid var(--line); border-radius: 8px; background: var(--bg-2);
  color: var(--txt); cursor: pointer; text-align: left; transition: .15s;
}
.hint-item:hover { border-color: var(--accent); }
.hint-item > i:first-child { font-size: 18px; color: var(--accent); flex: none; }
.hi-body { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.hi-body b { font-size: 14px; }
.hi-body small { font-size: 12px; color: var(--muted); }
.hi-conf { font-size: 12px; color: var(--accent); font-variant-numeric: tabular-nums; }
.hi-arrow { color: var(--faint); }
</style>
