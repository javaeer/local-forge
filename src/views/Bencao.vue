<script setup>
// 《本草纲目》阅读页：部→卷→条目录树 + 主治/全文检索 + 条内分节导航。
// 索引（内嵌 107KB）始终可用；全量库（2.19MB）按需下载进 IndexedDB，
// 未装库时条目只显示主治摘要——与 Classics.vue 的 L2 全量库同一交互范式。
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { T } from '../lib/i18n.dev.js'
import { loadIndex, searchIndex, searchFull, fullStatus, downloadFull, removeFull, readFull, splitSections } from '../lib/bencao.js'
import { highlight, escapeHtml } from '../lib/poems.js'
import { copyWithToast } from '../lib/clipboard.js'
import { pushToast } from '../lib/toast.js'
import { askConfirm } from '../lib/confirm.js'
import { getLastReading } from '../lib/reader-memory.js'
import { focusPieceStart, scrollToParagraph } from '../lib/reader-scroll.js'
import ReaderShell from '../components/reader/ReaderShell.vue'
import ReaderText from '../components/reader/ReaderText.vue'

const MSG = 'views.bencao'
const ROUTE = '/bencao'

/* ---------------- 数据加载 ---------------- */

const idx = ref(null)
const loading = ref(true)
const error = ref('')

// 全量库状态
const full = ref({ installed: false })
const dl = ref({ state: 'idle', pct: 0 }) // idle | downloading | done
const fullItems = ref(null) // 已装库的正文数组 [{ id, name, body, excerpt }]
const bodyMap = computed(() => {
  const m = new Map()
  for (const it of fullItems.value || []) m.set(it.id, it.body)
  return m
})

onMounted(async () => {
  try {
    idx.value = await loadIndex()
    const st = await fullStatus()
    full.value = st
    if (st.installed) fullItems.value = (await readFull()) || null
    const last = getLastReading(ROUTE)
    const picked = last ? idx.value.items.find((x) => String(x.id) === String(last.itemId)) : null
    current.value = picked || idx.value.items[0]
    if (picked) expandTo(picked)
  } catch (e) {
    error.value = e.message || String(e)
  } finally {
    loading.value = false
  }
})

async function startDownload() {
  dl.value = { state: 'downloading', pct: 0 }
  try {
    fullItems.value = await downloadFull((loaded, total, phase) => {
      if (phase === 'download' && total) dl.value.pct = Math.round((loaded / total) * 100)
    })
    dl.value.state = 'done'
    full.value = await fullStatus()
    pushToast('ok', T(`${MSG}.dlDone`, { built: full.value.built || '' }))
  } catch (e) {
    dl.value = { state: 'idle', pct: 0 }
    pushToast('err', `${T(`${MSG}.dlFail`)}：${e.message || e}`)
  }
}

async function removeLibrary() {
  const ok = await askConfirm({ title: T('ui.confirm.deleteLibrary'), body: T('ui.confirm.deleteLibraryBody'), danger: true })
  if (!ok) return
  await removeFull()
  fullItems.value = null
  full.value = { installed: false }
  dl.value = { state: 'idle', pct: 0 }
  pushToast('ok', T('reader.fullRemoved'))
}

/* ---------------- 目录树 ---------------- */

const buOpen = ref(new Set([0])) // 默认展开第一个组（序例）
const current = ref(null)
const query = ref('')

function toggleBu(i) {
  const s = new Set(buOpen.value)
  if (s.has(i)) s.delete(i)
  else s.add(i)
  buOpen.value = s
}

function expandTo(it) {
  const bi = idx.value?.tree.findIndex((b) => b.bu === it.bu)
  if (bi >= 0 && !buOpen.value.has(bi)) toggleBu(bi)
}

function pick(it) {
  current.value = it
  // 保证选中条目的部已展开
  expandTo(it)
}

/* ---------------- 检索 ---------------- */

const results = computed(() => {
  const q = query.value.trim()
  if (!q || !idx.value) return null
  if (fullItems.value) return searchFull(fullItems.value, q)
  return searchIndex(idx.value, q)
})

const hitCount = computed(() => (results.value ? results.value.length : 0))

const listItems = computed(() => {
  if (results.value) return results.value
  if (!idx.value) return []
  const arr = []
  for (const b of idx.value.tree) for (const g of b.juans) for (const it of g.items) arr.push(it)
  return arr
})

/* ---------------- 阅读面板 ---------------- */

/* 上一篇 / 下一篇：按当前列表（检索结果优先）在阅读面板内翻页 */
const curIdx = computed(() => {
  if (!current.value) return -1
  return listItems.value.findIndex((it) => it.id === current.value.id)
})
const canPrev = computed(() => curIdx.value > 0)
const canNext = computed(() => curIdx.value >= 0 && curIdx.value < listItems.value.length - 1)
const prevTitle = computed(() => (canPrev.value ? listItems.value[curIdx.value - 1].name : ''))
const nextTitle = computed(() => (canNext.value ? listItems.value[curIdx.value + 1].name : ''))
function prevItem() { if (canPrev.value) pick(listItems.value[curIdx.value - 1]) }
function nextItem() { if (canNext.value) pick(listItems.value[curIdx.value + 1]) }

const currentFull = computed(() => {
  if (!current.value) return null
  const body = bodyMap.value.get(current.value.id)
  return { ...current.value, body }
})

const parsed = computed(() => (currentFull.value?.body ? splitSections(currentFull.value.body) : null))
const hasBody = computed(() => !!currentFull.value?.body)

const metaText = computed(() => {
  const it = currentFull.value
  if (!it) return ''
  const parts = [it.bu, it.juan]
  if (it.sub) parts.push(it.sub)
  return parts.filter((x) => x && x !== '序例').join(' · ')
})

/* 分节：给每段连续的 data-para 编号，便于划线/笔记与段落定位 */
const sectionsData = computed(() => {
  const out = []
  let para = 0
  for (const s of parsed.value?.sections || []) {
    const lines = s.text.split('\n')
    out.push({ tag: s.tag || '', lines, start: para })
    para += lines.length
  }
  return out
})
const flatParagraphs = computed(() => sectionsData.value.flatMap((s) => s.lines))

const secEls = ref([])
const secActive = ref(0)
function scrollToSec(i) {
  const el = secEls.value[i]
  if (!el) return
  const ctx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctxbar-h')) || 52
  const top = el.getBoundingClientRect().top + window.scrollY - ctx - 48 - 14
  window.scrollTo({ top: Math.max(0, top), behavior: 'auto' })
  secActive.value = i
}
let secRaf = 0
function onSecScroll() {
  if (secRaf || !hasBody.value) return
  secRaf = requestAnimationFrame(() => {
    secRaf = 0
    const ctx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctxbar-h')) || 52
    const line = ctx + 48 + 20
    let act = 0
    for (let i = 0; i < secEls.value.length; i++) {
      const el = secEls.value[i]
      if (el && el.getBoundingClientRect().top <= line) act = i
    }
    if (act !== secActive.value) secActive.value = act
  })
}
onMounted(() => window.addEventListener('scroll', onSecScroll, { passive: true }))
onUnmounted(() => { window.removeEventListener('scroll', onSecScroll); cancelAnimationFrame(secRaf) })

const bodyText = computed(() => {
  const it = currentFull.value
  if (!it?.body) return ''
  return it.body
})

function shift(step) {
  const arr = listItems.value
  if (!arr.length || !current.value) return
  const i = arr.findIndex((x) => x.id === current.value.id)
  const j = Math.min(arr.length - 1, Math.max(0, (i < 0 ? 0 : i) + step))
  pick(arr[j])
  nextTick(() => focusPieceStart())
}

function randomPick() {
  const arr = listItems.value.length ? listItems.value : idx.value.items
  if (!arr.length) return
  query.value = ''
  pick(arr[Math.floor(Math.random() * arr.length)])
  nextTick(() => focusPieceStart())
}

async function copyEntry() {
  const it = currentFull.value
  if (!it) return
  const head = [it.name, it.bu, it.juan, it.sub].filter(Boolean).join(' · ')
  await copyWithToast(`${head}\n\n${it.body || it.excerpt}`, T(`${MSG}.copied`))
}

function onJumpNote({ itemId, para }) {
  const it = idx.value?.items.find((x) => String(x.id) === String(itemId))
  if (it) {
    const bi = idx.value.tree.findIndex((b) => b.bu === it.bu)
    if (bi >= 0) { const s = new Set(buOpen.value); s.add(bi); buOpen.value = s }
    current.value = it
  }
  nextTick(() => setTimeout(() => scrollToParagraph(para), 40))
}

watch(() => current.value?.id, () => {
  secActive.value = 0
  // 检索面板滚动到当前项由 ReaderShell 负责
})
</script>

<template>
  <ReaderShell
    :route-key="ROUTE" :book-key="'bencao'" :current-id="current?.id" :current-title="current?.name || ''"
    :prev-title="prevTitle" :next-title="nextTitle" :pos="curIdx + 1" :total="listItems.length"
    :can-prev="canPrev" :can-next="canNext" :ready="!loading && !error" v-model:query="query"
    :paragraphs="flatParagraphs" :search-placeholder="T(`${MSG}.searchPlaceholder`)"
    @prev="prevItem" @next="nextItem" @jump-note="onJumpNote">
    <template #header>
      <h1 class="page-title">{{ T(`${MSG}.title`) }}</h1>
      <p class="page-sub">{{ T(`${MSG}.sub`) }}</p>
    </template>

    <template #books>
      <div v-if="loading" class="msg info">{{ T(`${MSG}.loading`) }}</div>
      <div v-else-if="error" class="msg err">
        <span>{{ T(`${MSG}.loadFail`) }}：{{ error }}</span>
      </div>
      <template v-else>
        <details class="disclaimer">
          <summary><i class="bi bi-heart-pulse"></i> {{ T(`${MSG}.disclaimer`) }}</summary>
        </details>
        <!-- 全量库状态条 -->
        <div class="lib-bar" :class="{ on: full.installed }">
          <i class="bi" :class="full.installed ? 'bi-check2-circle' : 'bi-cloud-download'"></i>
          <span class="lib-text">
            {{ full.installed ? T(`${MSG}.libraryOn`, { built: full.built || '' }) : T(`${MSG}.libraryOff`) }}
          </span>
          <template v-if="!full.installed">
            <template v-if="dl.state !== 'downloading'">
              <button class="btn sm" @click="startDownload">
                <i class="bi bi-download"></i> {{ T(`${MSG}.dlBtn`) }}
              </button>
            </template>
            <template v-else>
              <span class="prog"><span class="bar"><span class="fill" :style="{ width: dl.pct + '%' }"></span></span>{{ T(`${MSG}.dlDoing`, { pct: dl.pct }) }}</span>
            </template>
          </template>
          <button v-else class="btn ghost sm" @click="removeLibrary">
            <i class="bi bi-trash"></i> {{ T(`${MSG}.removeBtn`) }}
          </button>
        </div>
        <div class="books-line">
          <span class="meta-note">{{ T(`${MSG}.count`, { n: idx.items.length }) }}</span>
          <div v-if="query.trim()" class="hit-note">
            {{ T(`${MSG}.hits`, { n: hitCount }) }}
            <span v-if="!full.installed && hitCount" class="dim"> · {{ T(`${MSG}.excerptNote`) }}</span>
          </div>
        </div>
      </template>
    </template>

    <template #toc>
      <template v-if="!loading && !error">
        <!-- 检索结果 -->
        <template v-if="results">
          <button v-for="it in results.slice(0, 200)" :key="it.id" class="toc-item hit" :class="{ active: current && current.id === it.id }"
            :aria-current="current && current.id === it.id ? 'true' : undefined" @click="pick(it)">
            <span class="toc-title" v-safe-html="highlight(it.name, query)"></span>
            <span class="toc-meta">{{ it.bu }} · {{ it.juan }}</span>
            <span class="toc-ex" v-safe-html="highlight((it.excerpt || '').slice(0, 48), query)"></span>
          </button>
          <div v-if="!results.length" class="toc-empty">{{ T(`${MSG}.noHits`) }}</div>
        </template>

        <!-- 部卷树 -->
        <template v-else>
          <div v-for="(b, bi) in idx.tree" :key="b.bu" class="toc-bu">
            <button class="toc-bu-head" :class="{ open: buOpen.has(bi) }" :aria-expanded="buOpen.has(bi)" @click="toggleBu(bi)">
              <i class="bi bi-chevron-right chev"></i>
              {{ b.bu }}
              <span class="cnt">{{ b.count }}</span>
            </button>
            <div v-if="buOpen.has(bi)" class="toc-juans">
              <div v-for="g in b.juans" :key="g.juan" class="toc-juan">
                <div v-if="g.juan !== '序例'" class="toc-juan-name">
                  {{ g.juan }}<span v-if="g.sub" class="dim"> · {{ g.sub }}</span>
                </div>
                <button
                  v-for="it in g.items"
                  :key="it.id"
                  class="toc-item"
                  :class="{ active: current && current.id === it.id }"
                  :aria-current="current && current.id === it.id ? 'true' : undefined"
                  @click="pick(it)"
                >
                  <span class="toc-title">{{ it.name }}</span>
                </button>
              </div>
            </div>
          </div>
        </template>
      </template>
    </template>

    <template #toc-actions>
      <button class="btn ghost rnd-btn" :aria-label="T(`${MSG}.random`)" :title="T(`${MSG}.random`)" @click="randomPick">
        <i class="bi bi-shuffle"></i><span class="vh-label">{{ T(`${MSG}.random`) }}</span>
      </button>
    </template>
    <template #more>
      <button type="button" role="menuitem" class="tb-menuitem" @click="randomPick"><i class="bi bi-shuffle"></i> {{ T(`${MSG}.random`) }}</button>
    </template>

    <section v-if="currentFull" class="piece" :aria-labelledby="'piece-title'">
      <div class="piece-head">
        <h2 id="piece-title" class="piece-title" v-safe-html="query.trim() ? highlight(currentFull.name, query) : escapeHtml(currentFull.name)"></h2>
        <div class="piece-meta">
          <span>{{ metaText }}</span>
          <span v-if="parsed?.origin" class="dim"> · {{ parsed.origin }}</span>
        </div>
      </div>

      <!-- 分节导航 -->
      <div v-if="hasBody && sectionsData.length > 1" class="sec-nav" role="tablist" :aria-label="T('reader.secNav')">
        <button v-for="(s, i) in sectionsData" :key="i" class="sec-chip" :class="{ on: secActive === i }" role="tab"
          :aria-selected="secActive === i" @click="scrollToSec(i)">
          {{ s.tag || '·' }}
        </button>
      </div>

      <!-- 全文（已装库） -->
      <div v-if="hasBody" class="piece-body">
        <div v-for="(s, i) in sectionsData" :key="i" :ref="(el) => (secEls[i] = el)" class="sec-block">
          <div v-if="s.tag" class="sec-tag">【{{ s.tag }}】</div>
          <ReaderText :paragraphs="s.lines" :para-offset="s.start" :route-key="ROUTE" :item-id="currentFull.id" :search="query" />
        </div>
      </div>

      <!-- 未装库：仅摘要 -->
      <div v-else class="piece-body excerpt-only">
        <p :data-para="0">{{ currentFull.excerpt }}</p>
        <div class="need-full">
          <i class="bi bi-info-circle"></i>
          <span>{{ T(`${MSG}.excerptNote`) }}</span>
          <button v-if="!full.installed && dl.state !== 'downloading'" class="btn sm" @click="startDownload">
            <i class="bi bi-download"></i> {{ T(`${MSG}.gotoDl`) }}
          </button>
        </div>
      </div>

      <div class="piece-actions">
        <button class="btn ghost" :disabled="!hasBody" @click="copyEntry">
          <i class="bi bi-clipboard"></i> {{ T(`${MSG}.copy`) }}
        </button>
        <span class="spacer"></span>
        <button class="btn ghost icon" :disabled="!canPrev" :title="T(`${MSG}.prev`)" :aria-label="T(`${MSG}.prev`)" @click="shift(-1)">
          <i class="bi bi-chevron-left"></i>
        </button>
        <button class="btn ghost icon" :disabled="!canNext" :title="T(`${MSG}.next`)" :aria-label="T(`${MSG}.next`)" @click="shift(1)">
          <i class="bi bi-chevron-right"></i>
        </button>
      </div>
    </section>

    <section v-else class="piece empty">{{ T(`${MSG}.pickOne`) }}</section>
  </ReaderShell>
</template>

<style scoped>
.disclaimer {
  font-size: 13px;
  line-height: 1.6;
  color: var(--warn);
  background: rgba(217, 161, 60, 0.1);
  border: 1px solid rgba(217, 161, 60, 0.3);
  border-radius: 10px;
  padding: 8px 12px;
  margin-bottom: 10px;
}
.disclaimer summary {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  cursor: pointer;
  list-style: none;
}
.disclaimer summary::-webkit-details-marker { display: none; }
.disclaimer summary i { margin-top: 2px; flex: none; }

.lib-bar {
  display: flex;
  gap: 10px;
  align-items: center;
  font-size: 13px;
  color: var(--tx2, var(--muted));
  background: var(--bg2, rgba(0, 0, 0, 0.03));
  border: 1px dashed var(--bd, rgba(0, 0, 0, 0.15));
  border-radius: 10px;
  padding: 8px 12px;
  margin-bottom: 8px;
}
.lib-bar.on { color: var(--accent-2); border-style: solid; border-color: rgba(61, 143, 95, 0.35); background: rgba(61, 143, 95, 0.08); }
.lib-text { flex: 1; min-width: 0; line-height: 1.5; }
.prog { display: inline-flex; gap: 8px; align-items: center; font-size: 13px; }
.bar { display: inline-block; width: 90px; height: 6px; border-radius: 6px; background: rgba(0, 0, 0, 0.12); overflow: hidden; }
.fill { display: block; height: 100%; background: var(--accent-2); transition: width 0.2s; }

.books-line { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; min-height: 20px; }
.meta-note { font-size: 12px; color: var(--tx2, var(--muted)); white-space: nowrap; }
.hit-note { font-size: 13px; color: var(--accent-2); }
.dim { color: var(--tx2, var(--muted)); }

.rnd-btn { min-height: 34px; min-width: 34px; padding: 4px 8px; display: inline-flex; align-items: center; justify-content: center; }
.vh-label { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }

.toc-bu + .toc-bu { margin-top: 2px; }
.toc-bu-head {
  display: flex;
  width: 100%;
  gap: 6px;
  align-items: center;
  padding: 7px 8px;
  border: 0;
  background: transparent;
  border-radius: 10px;
  cursor: pointer;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--txt);
  text-align: left;
}
.toc-bu-head:hover { background: var(--bg-2); }
.chev { transition: transform 0.15s; font-size: 12px; color: var(--tx2, var(--muted)); }
.toc-bu-head.open .chev { transform: rotate(90deg); }
.cnt {
  margin-left: auto;
  font-size: 12px;
  font-weight: 400;
  color: var(--tx2, var(--muted));
  background: rgba(0, 0, 0, 0.06);
  border-radius: 10px;
  padding: 1px 7px;
}
.toc-juans { padding: 2px 4px 6px 12px; }
.toc-juan + .toc-juan { margin-top: 4px; }
.toc-juan-name { font-size: 12px; color: var(--tx2, var(--muted)); padding: 3px 8px; }
.toc-item {
  display: block;
  width: 100%;
  padding: 6px 9px;
  border: 0;
  background: transparent;
  border-radius: 10px;
  cursor: pointer;
  font-size: 13px;
  color: var(--txt);
  text-align: left;
  line-height: 1.5;
}
.toc-item:hover { background: var(--bg-2); }
.toc-item.active { background: rgba(61, 143, 95, 0.14); color: var(--accent-2); }
.toc-item.hit { padding-bottom: 8px; }
.toc-meta, .toc-ex { display: block; font-size: 12px; color: var(--tx2, var(--muted)); }
.toc-ex { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; white-space: nowrap; }
.toc-empty { padding: 14px 8px; font-size: 13px; color: var(--tx2, var(--muted)); text-align: center; }

.piece.empty {
  display: grid;
  place-items: center;
  min-height: 240px;
  color: var(--tx2, var(--muted));
  font-size: 13px;
}

.sec-nav {
  position: sticky;
  top: calc(var(--ctxbar-h, 52px) + 48px + 4px);
  z-index: 20;
  display: flex;
  gap: 6px;
  margin: 0 -4px 12px;
  padding: 6px 4px;
  overflow-x: auto;
  scrollbar-width: none;
  background: var(--bg, transparent);
  backdrop-filter: blur(6px);
}
.sec-nav::-webkit-scrollbar { display: none; }
.sec-chip {
  flex: none;
  border: 1px solid var(--bd, rgba(0, 0, 0, 0.15));
  background: transparent;
  border-radius: 14px;
  padding: 3px 11px;
  font-size: 13px;
  cursor: pointer;
  color: var(--txt);
  min-height: 30px;
}
.sec-chip:hover { border-color: var(--accent-2); }
.sec-chip.on { background: rgba(61, 143, 95, 0.14); border-color: rgba(61, 143, 95, 0.45); color: var(--accent-2); }

.sec-block { margin-bottom: 14px; scroll-margin-top: 120px; }
.sec-tag { font-weight: 700; font-size: 14px; color: var(--accent-2); margin-bottom: 4px; }
.excerpt-only .need-full {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--bd, rgba(0, 0, 0, 0.15));
  font-size: 13px;
  color: var(--tx2, var(--muted));
}
.spacer { flex: 1; }

@media (max-width: 599px) {
  .toc-item { min-height: 44px; padding: 8px 10px; }
  .toc-bu-head { min-height: 44px; }
  .sec-chip { min-height: 36px; padding: 6px 12px; }
}
</style>
