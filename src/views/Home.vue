<script setup>
import { ref, computed, inject, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { TOOLS, PROCESS_COUNT } from '../lib/formats.js'
import { NAV, navByPath, navTitle, shellText } from '../lib/nav.js'
import { getHistory, clearHistory, restoreHistory } from '../lib/history.js'
import { listResume, clearResume, restoreResume } from '../lib/resume.js'
import { typeOfName, TYPE_META, FILTER_ORDER, FILTER_LABEL_KEY } from '../lib/filetype.js'
import { t, locale } from '../lib/i18n.js'
import { T } from '../lib/i18n.dev.js'
import { APP_COMMANDS_KEY } from '../lib/app-commands.js'
import { hintsForFiles } from '../lib/route-hint.js'
import { pushToast } from '../lib/toast.js'
import { askConfirm } from '../lib/confirm.js'
import { formatSize } from '../utils.js'
import { stageFiles } from '../lib/drop-files.js'

const router = useRouter()
const appCommands = inject(APP_COMMANDS_KEY, {})
function openPalette() { appCommands.openPalette?.() }
const recent = ref([])
const resumable = ref([])
const filter = ref('all')
const smartDrag = ref(false)
const hint = ref(null)
const lastFiles = ref([])
const smartInput = ref(null)

const PINNED_TO = [
  '/batch',
  '/archive?ws=compress',
  '/archive?ws=convert&mode=extract',
  '/image-convert',
  '/pdf?ws=tools&mode=merge',
  '/ocr',
  '/wechat-article',
]
const TOOL_INDEX = new Map()
for (const g of TOOLS) for (const item of g.items) TOOL_INDEX.set(item.to, item)
const pinnedItems = PINNED_TO.map((to) => TOOL_INDEX.get(to)).filter(Boolean)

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
    recent.value = list.map((r) => ({ ...r, type: r.type || typeOfName(r.name) }))
  } catch { recent.value = [] }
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
const recentTools = computed(() => {
  const seen = new Set()
  const out = []
  for (const r of recent.value) {
    const base = String(r.path || '').split('?')[0]
    if (!base || seen.has(base)) continue
    seen.add(base)
    out.push({ path: r.path, icon: iconOf(r.path), name: titleOf(r.path), file: r.name || '', ago: ago(r.t) })
    if (out.length >= 8) break
  }
  return out
})

const filters = computed(() => {
  const present = new Set(recent.value.map((r) => r.type))
  return FILTER_ORDER.filter((f) => f === 'all' || present.has(f))
})
const filteredRecent = computed(() =>
  filter.value === 'all' ? recent.value : recent.value.filter((r) => r.type === filter.value))
const metaOf = (type) => TYPE_META[type] || TYPE_META.other
const filterLabel = (f) => t(FILTER_LABEL_KEY[f] || f)
const jumpTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

onMounted(loadRecent)
</script>

<template>
  <div class="home-f1">
    <section class="hero">
      <div class="workshop-mark">
        <i class="bi bi-shield-check"></i>
        <b>{{ shellText('workshopMark') }}</b>
        <span>{{ shellText('workshopSlogan') }}</span>
      </div>
      <h1>{{ T('shell.dropSmartTitle') }}</h1>
      <p>{{ T('shell.dropSmartSub') }}</p>
    </section>

    <div class="drop-smart" :class="{ drag: smartDrag }" data-testid="drop-smart" @dragover.prevent="smartDrag = true"
         @dragleave.prevent="smartDrag = false" @drop.prevent="onSmartDrop">
      <i class="bi bi-cloud-arrow-up"></i>
      <span v-if="lastFiles.length" class="ds-picked" data-testid="drop-smart-picked">
        {{ T('ui.dropzone.selectedN', { n: lastFiles.length, size: formatSize(pickedTotal) }) }}
      </span>
      <template v-else>
        <b>{{ T('shell.dropSmartPick') }}</b>
        <span class="drop-long">{{ shellText('dropLong') }}</span>
      </template>
      <button type="button" class="mini-btn" @click="smartInput?.click()">{{ T('shell.dropSmartPick') }}</button>
      <input ref="smartInput" type="file" multiple hidden @change="onSmartPick" />
    </div>

    <div v-if="hint && hint.actions.length" class="hint-panel" data-testid="smart-hint">
      <i class="bi bi-stars"></i>
      <span>{{ T('shell.hintTitle') }} <b>{{ hint.files.length }} · {{ hint.groups.map((g) => g.type).join(' + ') }}</b></span>
      <button v-for="a in hint.actions" :key="a.route" type="button" class="hint-item"
        :data-route="a.route" @click="goHint(a)">
        <span>{{ T(a.titleKey) }}</span>
        <b class="hi-conf">{{ Math.round(a.confidence * 100) }}%</b>
        <i class="bi bi-arrow-right"></i>
      </button>
      <button type="button" class="link-btn" @click="hint = null">{{ T('shell.hintClear') }}</button>
    </div>

    <section class="recent-hero" id="recentTools">
      <div class="sec-head">
        <h2><i class="bi bi-clock-history"></i> {{ shellText('recentTools') }}</h2>
        <span class="tag">{{ shellText('recentTag') }}</span>
        <div class="spacer"></div>
        <button type="button" class="link-btn" @click="jumpTo('recentHistory')">{{ shellText('recentHistory') }} <i class="bi bi-arrow-right"></i></button>
      </div>
      <div v-if="recentTools.length" class="recent-grid">
        <RouterLink v-for="r in recentTools" :key="r.path" :to="r.path" class="r-card">
          <div class="top"><span class="ico"><i class="bi" :class="r.icon"></i></span><span class="name">{{ r.name }}</span><span class="time">{{ r.ago }}</span></div>
          <div class="meta"><i class="bi bi-file-earmark"></i><span class="file">{{ r.file }}</span></div>
          <i class="bi bi-arrow-right go"></i>
        </RouterLink>
      </div>
      <p v-else class="empty">{{ shellText('recentEmpty') }}</p>
    </section>

    <section class="pinned-section" id="pinned">
      <div class="sec-head">
        <h2><i class="bi bi-stars"></i> {{ shellText('pinned') }}</h2>
        <span class="tag">{{ shellText('pinnedTag') }}</span>
        <div class="spacer"></div>
        <button type="button" class="link-btn" @click="jumpTo('anchors')">{{ shellText('browseAll') }} <i class="bi bi-arrow-right"></i></button>
      </div>
      <div class="pin-grid">
        <RouterLink v-for="item in pinnedItems" :key="item.to" :to="item.to" class="pin-card">
          <span class="ico"><i class="bi" :class="item.icon"></i></span>
          <span class="body"><b>{{ T(item.titleKey) }}</b><small>{{ T(item.descKey) }}</small></span>
        </RouterLink>
        <!-- PRO 常用工具插点 -->
      </div>
    </section>

    <div v-if="resumable.length" id="resumable" class="panel resumable">
      <div class="recent-head">
        <h3 style="margin:0"><i class="bi bi-arrow-repeat"></i> {{ T('task.resumeTitle') }}</h3>
        <button type="button" class="btn ghost sm" @click="clearAllResume">
          <i class="bi bi-eraser"></i> {{ T('task.resumeClear') }}
        </button>
      </div>
      <div class="recent-list">
        <button v-for="r in resumable" :key="r.id" type="button" class="recent-item" @click="resumeTo(r)">
          <i class="bi" :class="iconOf(r.route)"></i>
          <span class="recent-title">{{ titleOf(r.route) }}</span>
          <span class="resume-progress" v-if="r.progress > 0 && r.progress < 1">{{ Math.round(r.progress * 100) }}%</span>
          <i class="bi bi-arrow-right-short step-arrow"></i>
        </button>
      </div>
    </div>

    <div id="recentHistory" class="panel recent" :class="{ 'is-empty': !recent.length }">
      <div class="recent-head">
        <h3 style="margin:0"><i class="bi bi-clock-history"></i> {{ t('home.recent') }}</h3>
        <button v-if="recent.length" type="button" class="btn ghost sm" @click="clearRecent">
          <i class="bi bi-eraser"></i> {{ t('home.clear') }}
        </button>
        <p v-else class="recent-empty">{{ t('home.recentEmpty') }}</p>
      </div>
      <div v-if="recent.length" class="recent-filters">
        <button v-for="f in filters" :key="f" type="button" class="chip" :class="{ active: filter === f }" @click="filter = f">
          <i v-if="f !== 'all'" class="bi" :class="metaOf(f).icon"></i>
          {{ filterLabel(f) }}
        </button>
      </div>
      <div v-if="filteredRecent.length" class="recent-list">
        <button v-for="r in filteredRecent" :key="r.id" type="button" class="recent-item" @click="router.push(r.path)">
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

    <div class="sec-title cats-title"><i class="bi bi-grid"></i> {{ shellText('allCats') }} <small>{{ shellText('groupsCount', { n: TOOLS.length, m: PROCESS_COUNT }) }}</small></div>
    <div class="cat-anchors" id="anchors">
      <button v-for="g in TOOLS" :key="g.groupKey" type="button" @click="jumpTo('cat-' + g.groupKey)">
        {{ T(g.groupKey) }} · {{ g.items.length }}
      </button>
    </div>
    <div id="cats">
      <section v-for="g in TOOLS" :id="'cat-' + g.groupKey" :key="g.groupKey" class="cat">
        <h3 class="cat-title"><i class="bi bi-collection"></i> {{ T(g.groupKey) }} <small>{{ shellText('entriesCount', { n: g.items.length }) }}</small></h3>
        <div class="cat-grid">
          <RouterLink v-for="item in g.items" :key="item.to" :to="item.to" class="t-card">
            <i class="bi" :class="item.icon"></i>
            <div class="body"><h3>{{ T(item.titleKey) }}</h3><p>{{ T(item.descKey) }}</p></div>
          </RouterLink>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.hero { display: flex; flex-direction: column; align-items: flex-start; gap: 7px; margin-bottom: 12px; }
.workshop-mark {
  display: inline-flex; align-items: center; gap: 9px; padding: 6px 13px 6px 9px; border-radius: 999px;
  border: 1px solid var(--accent); background: var(--grad-soft);
}
.workshop-mark i { font-size: 19px; color: var(--accent); }
.workshop-mark b { font-size: 12.5px; font-weight: 800; letter-spacing: .6px; color: var(--accent-ink); }
.workshop-mark span { font-size: 11px; color: var(--muted); padding-left: 9px; border-left: 1px solid var(--line-strong); }
.hero h1 { margin: 0; font-size: clamp(20px, 4vw, 25px); font-weight: 800; letter-spacing: -.3px; }
.hero p { margin: 0; color: var(--muted); font-size: 12.5px; }

.mini-btn, .link-btn { cursor: pointer; font-size: 12px; white-space: nowrap; }
.mini-btn {
  border: 1px solid var(--line-strong); border-radius: 8px; background: var(--bg-2);
  color: var(--accent-ink); padding: 6px 11px; margin-left: auto;
}
.link-btn { border: 0; background: transparent; color: var(--muted); display: inline-flex; align-items: center; gap: 4px; padding: 0; }
.link-btn:hover { color: var(--accent); }
.drop-smart {
  display: flex; align-items: center; gap: 10px; padding: 10px 14px; border: 1px dashed var(--line-strong);
  border-radius: 10px; background: var(--panel-solid); color: var(--muted); font-size: 12.5px; margin-bottom: 12px;
}
.drop-smart.drag { border-color: var(--accent); border-style: solid; }
.drop-smart > i { font-size: 22px; color: var(--accent); flex: none; }
.drop-smart b { color: var(--txt); }
.ds-picked { font-size: 12.5px; color: var(--txt); }
.hint-panel {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 12px;
  border: 1px solid var(--line-strong); border-radius: 10px; background: var(--panel-solid);
  margin: -4px 0 12px; font-size: 12px; color: var(--muted);
}
.hint-panel > i { color: var(--accent); }
.hint-panel b { color: var(--accent); }
.hint-item {
  display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 7px;
  background: var(--bg-2); color: var(--txt); padding: 4px 9px; font-size: 11.5px; cursor: pointer;
}
.hint-item:hover { border-color: var(--accent); }
.hi-conf { color: var(--accent-2); font-weight: 700; }
.hint-panel .link-btn { margin-left: auto; }

.recent-hero {
  border: 1px solid var(--accent); border-radius: 14px; background: var(--grad-soft);
  padding: 14px 16px 16px; margin-bottom: 16px; position: relative; overflow: hidden;
}
.sec-head { display: flex; align-items: center; gap: 9px; margin-bottom: 11px; flex-wrap: wrap; }
.sec-head h2 { margin: 0; font-size: 16px; font-weight: 800; display: flex; align-items: center; gap: 7px; }
.sec-head h2 i { color: var(--accent); }
.sec-head .tag {
  font-size: 10.5px; border: 1px solid var(--accent); color: var(--accent-ink);
  border-radius: 999px; padding: 2px 8px; background: var(--panel-solid);
}
.sec-head .spacer { flex: 1; }
.recent-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 9px; }
.r-card {
  position: relative; display: flex; flex-direction: column; gap: 5px; padding: 10px 11px; border-radius: 11px;
  border: 1px solid var(--line-strong); background: var(--panel-solid); text-decoration: none; color: inherit;
  transition: .16s; min-height: 76px;
}
.r-card:hover { border-color: var(--accent); transform: translateY(-2px); }
.r-card .top { display: flex; align-items: center; gap: 7px; }
.r-card .ico {
  width: 31px; height: 31px; border-radius: 9px; background: var(--grad-soft);
  color: var(--accent-ink); display: grid; place-items: center; flex: none;
}
.r-card .name { flex: 1; min-width: 0; font-weight: 700; font-size: 12.5px; color: var(--txt); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.r-card .time { flex: none; font-size: 10.5px; color: var(--faint); white-space: nowrap; }
.r-card .meta { display: flex; align-items: center; gap: 5px; font-size: 11px; color: var(--muted); overflow: hidden; padding-right: 14px; }
.r-card .meta .file { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.r-card .go { position: absolute; right: 9px; bottom: 8px; color: var(--accent); opacity: .8; font-size: 13px; }
.empty { color: var(--faint); font-size: 12.5px; padding: 22px; text-align: center; border: 1px dashed var(--line); border-radius: 10px; margin: 0; }

.pinned-section { margin-bottom: 16px; }
.pin-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 9px; }
.pin-card {
  display: flex; align-items: center; gap: 9px; min-height: 56px; padding: 10px 11px; border-radius: 10px;
  border: 1px solid var(--line); background: var(--panel-solid); text-decoration: none; color: inherit; transition: .15s;
}
.pin-card:hover { border-color: var(--accent); }
.pin-card .ico {
  width: 30px; height: 30px; border-radius: 8px; background: var(--bg-2);
  color: var(--accent-ink); display: grid; place-items: center; flex: none;
}
.pin-card .body { min-width: 0; flex: 1; }
.pin-card b { display: block; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pin-card small { display: block; font-size: 10.5px; color: var(--faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pin-card.pro { border-color: rgba(52,211,153,.4); background: rgba(52,211,153,.07); }
.pin-card.pro .ico { background: rgba(52,211,153,.12); color: var(--accent-2); }
.pin-card.pro small { color: var(--accent-2); }

.recent-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; gap: 10px; flex-wrap: wrap; }
.recent-head h3 { font-size: 15px; display: flex; align-items: center; gap: 8px; }
.recent-head h3 i { color: var(--accent); }
.panel { border: 1px solid var(--line); border-radius: 11px; background: var(--panel-solid); padding: 11px 13px; margin-bottom: 14px; }
.panel.resumable { border-color: rgba(52,211,153,.32); background: rgba(52,211,153,.07); }
.panel.resumable .recent-head h3 i, .resume-progress { color: var(--accent-2); }
.resume-progress { font-size: 12px; font-family: var(--mono); }
.recent-filters { display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 10px; }
.chip {
  display: inline-flex; align-items: center; gap: 5px; padding: 5px 12px; border-radius: 999px; cursor: pointer;
  font-size: 13px; border: 1px solid var(--line); background: var(--panel-2); color: var(--muted); transition: .15s;
}
.chip:hover { border-color: var(--accent); color: var(--txt); }
.chip.active { border-color: var(--accent); color: var(--accent); background: var(--grad-soft); }
.recent-list { display: flex; flex-direction: column; gap: 6px; }
.recent-item {
  display: flex; align-items: center; gap: 10px; width: 100%; text-align: left;
  padding: 9px 11px; border-radius: 10px; cursor: pointer;
  border: 1px solid var(--line); background: var(--panel-2);
  color: var(--txt); font-size: 13px; transition: .15s;
}
.recent-item:hover { border-color: var(--accent); background: var(--grad-soft); }
.recent-item i { color: var(--accent); font-size: 15px; width: 18px; text-align: center; }
.recent-title { font-weight: 600; flex: none; }
.recent-name { color: var(--muted); font-family: var(--mono); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 40%; }
.recent-type { flex: none; display: inline-flex; }
.recent-time { margin-left: auto; color: var(--faint); font-size: 12px; flex: none; }
.recent-empty { color: var(--faint); font-size: 13px; margin: 0; }
.btn.sm { padding: 6px 11px; font-size: 13px; }

.cats-title { margin: 16px 0 10px; font-size: 15px; font-weight: 800; display: flex; align-items: center; gap: 8px; }
.cats-title i { color: var(--accent); }
.cats-title small { font-size: 11px; color: var(--faint); font-weight: 500; }
.cat-anchors { display: flex; gap: 6px; overflow-x: auto; padding: 2px 0 10px; scrollbar-width: none; }
.cat-anchors::-webkit-scrollbar { display: none; }
.cat-anchors button {
  flex: none; border: 1px solid var(--line); border-radius: 999px; background: var(--panel-solid);
  color: var(--muted); padding: 5px 11px; font-size: 11.5px; cursor: pointer; min-height: 32px;
}
.cat-anchors button:hover { border-color: var(--accent); color: var(--accent); }
.cat { margin-bottom: 18px; scroll-margin-top: 76px; }
.cat-title { display: flex; align-items: center; gap: 7px; margin: 0 0 8px; font-size: 13.5px; font-weight: 800; }
.cat-title i { color: var(--accent); }
.cat-title small { font-weight: 500; color: var(--faint); font-size: 11px; }
.cat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.t-card {
  display: flex; align-items: flex-start; gap: 8px; padding: 9px 10px; border: 1px solid var(--line);
  border-radius: 10px; background: var(--panel-solid); text-decoration: none; color: inherit;
  transition: .15s; min-height: 62px;
}
.t-card:hover { border-color: var(--accent); background: var(--panel-2); }
.t-card i { color: var(--accent-ink); margin-top: 2px; flex: none; }
.t-card .body { min-width: 0; }
.t-card h3 { margin: 0 0 2px; font-size: 12.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.t-card p { margin: 0; font-size: 11px; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

@media (max-width: 599px) {
  .workshop-mark { padding: 5px 10px 5px 7px; gap: 6px; }
  .workshop-mark i { font-size: 16px; }
  .workshop-mark b { font-size: 11.5px; }
  .workshop-mark span { font-size: 10px; padding-left: 6px; }
  .hero h1 { font-size: 17px; }
  .hero p, .drop-long, .recent-hero .sec-head .link-btn, .pinned-section .sec-head .link-btn { display: none; }
  .recent-grid, .pin-grid, .cat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .r-card { padding: 9px 10px; gap: 4px; }
  .r-card .ico { width: 27px; height: 27px; }
  .r-card .meta svg, .r-card .time { display: none; }
  .pin-card { min-height: 54px; padding: 9px 10px; }
  .sec-head { gap: 6px; }
  .sec-head .tag { font-size: 10px; padding: 2px 7px; }
  .recent-hero, .pinned-section .sec-head h2, .cats-title { white-space: nowrap; }
}
</style>
