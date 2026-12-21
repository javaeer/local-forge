<script setup>
import { ref, computed, inject, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { TOOLS, PROCESS_COUNT } from '../lib/formats.js'
import { NAV, navByPath, navTitle } from '../lib/nav.js'
import { getHistory, clearHistory } from '../lib/history.js'
import { listResume, clearResume } from '../lib/resume.js'
import { typeOfName, TYPE_META, FILTER_ORDER, FILTER_LABEL_KEY } from '../lib/filetype.js'
import { t, tr, locale } from '../lib/i18n.js'
import { T } from '../lib/i18n.dev.js'
import { APP_COMMANDS_KEY } from '../lib/app-commands.js'
import OfflineCores from '../components/OfflineCores.vue'
import TaskBoard from '../components/TaskBoard.vue'

const router = useRouter()
// 复用 App.vue 通过 Symbol key 暴露的全局命令；TaskBoard 只 emit，不自建面板。
const appCommands = inject(APP_COMMANDS_KEY, {})
function openPalette() { appCommands.openPalette?.() }
const recent = ref([])
const resumable = ref([])
const filter = ref('all')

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
  await clearHistory()
  recent.value = []
}
async function clearAllResume() {
  clearResume()
  resumable.value = []
}
function resumeTo(r) { if (r && r.route) router.push(r.route) }
function iconOf(path) { return (navByPath(path) || {}).icon || 'bi-clock-history' }
function titleOf(path) { return navTitle(navByPath(path)) || path }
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
    <h1 class="hero-title">{{ t('home.title') }} <span class="grad">LocalForge</span></h1>
    <p class="hero-sub">{{ t('home.sub', { n: PROCESS_COUNT }) }}</p>
  </section>

  <!-- Pro 宣传入口：直接外链跳正式版（本地版零商业逻辑），由正式版承接介绍/购买/激活 -->
  <a href="https://lf.yunlou.net.cn" target="_blank" rel="noopener noreferrer" class="pro-banner" data-testid="pro-banner" :title="T('proPromo.title')">
    <div class="pb-icon"><i class="bi bi-stars"></i></div>
    <div class="pb-body">
      <span class="pb-eyebrow">{{ T('proPromo.tag') }}</span>
      <h2>{{ T('proPromo.hero') }}</h2>
      <p>{{ T('proPromo.sub', { n: PROCESS_COUNT }) }}</p>
    </div>
    <span class="pb-cta">{{ T('proPromo.cta') }} <i class="bi bi-arrow-right"></i></span>
  </a>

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

  <!-- 离线内核（A-3：按需预缓存，真·离线可用） -->
  <OfflineCores />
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

/* Pro 首屏价值横幅（外链，无本地授权逻辑） */
.pro-banner {
  display: flex; align-items: center; gap: 16px; flex-wrap: wrap;
  margin: 10px 0 14px; padding: 10px 14px;
  border: 1px solid rgba(232,149,74,.38);
  border-radius: 14px;
  background: linear-gradient(110deg, rgba(240,160,75,.14), rgba(184,70,46,.10) 60%, var(--panel-2));
  text-decoration: none; color: inherit;
  box-shadow: 0 6px 24px rgba(184,70,46,.12);
  transition: .18s;
}
.pro-banner:hover { transform: translateY(-2px); border-color: var(--accent); box-shadow: 0 10px 30px rgba(184,70,46,.22); }
.pro-banner:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.pb-icon {
  width: 36px; height: 36px; flex: none; display: grid; place-items: center;
  border-radius: 10px; color: var(--on-accent); font-size: 20px;
  background: var(--grad);
  box-shadow: 0 4px 14px rgba(184,70,46,.35);
}
.pb-body { flex: 1; min-width: 220px; }
.pb-eyebrow {
  display: inline-block; font-size: 11px; font-weight: 800; letter-spacing: 1.2px;
  color: var(--accent); text-transform: uppercase;
}
.pb-body h2 { font-size: clamp(15px, 2.2vw, 18px); margin: 2px 0 3px; line-height: 1.25; }
.pb-body p { color: var(--muted); font-size: 12px; line-height: 1.5; margin: 0; max-width: 620px; }
.pb-cta {
  display: inline-flex; align-items: center; gap: 7px; flex: none;
  padding: 10px 16px; border-radius: 10px; font-size: 13px; font-weight: 700;
  color: var(--on-accent); background: var(--grad);
  border: 1px solid transparent;
  box-shadow: 0 3px 12px rgba(184,70,46,.3);
  transition: .15s;
}
.pro-banner:hover .pb-cta { filter: brightness(1.1); gap: 11px; }
@media (max-width: 620px) {
  .pro-banner { padding: 12px 14px; gap: 10px; }
  .pb-body p { display: none; }
  .pb-icon { width: 40px; height: 40px; font-size: 20px; }
  .pb-cta { width: 100%; justify-content: center; }
}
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
</style>
