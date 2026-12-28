<script setup>
import { ref, computed, onMounted, watch, nextTick } from 'vue'
import { T } from '../lib/i18n.dev.js'
import { loadIndex, fullStatus, downloadFull, removeFull, readPiece } from '../lib/tcmfull.js'
import { searchIndex } from '../lib/tcmbooksearch.js'
import { highlight, escapeHtml } from '../lib/poems.js'
import { copyWithToast } from '../lib/clipboard.js'
import { pushToast } from '../lib/toast.js'
import { askConfirm } from '../lib/confirm.js'
import { getLastReading, getReading } from '../lib/reader-memory.js'
import { scrollToParagraph, focusPieceStart } from '../lib/reader-scroll.js'
import ReaderShell from '../components/reader/ReaderShell.vue'
import ReaderText from '../components/reader/ReaderText.vue'

const MSG = 'views.tcmBooks'
const ROUTE = '/tcmbooks'

const index = ref(null)
const loading = ref(true)
const errMsg = ref('')
const bookIdx = ref(0)
const query = ref('')
const current = ref(null)
const currentText = ref('')
const textBusy = ref(false)
const textError = ref('')
let seq = 0

const books = computed(() => index.value?.books || [])
const bookKey = computed(() => books.value[bookIdx.value]?.id || 'default')

function findEntryByG(g) {
  if (!index.value) return null
  const raw = index.value.entries[g]
  if (!raw) return null
  return { g, title: raw[3], juan: raw[4], sub: raw[5], shard: raw[1], off: raw[2], book: raw[0] }
}
function firstOfBook(bi) {
  if (!index.value) return null
  const i = index.value.entries.findIndex((x) => x[0] === bi)
  return i >= 0 ? findEntryByG(i) : null
}

onMounted(async () => {
  try {
    index.value = await loadIndex()
    await refreshFull()
    let picked = null
    const last = getLastReading(ROUTE)
    if (last) {
      const bi = books.value.findIndex((b) => b.id === last.bookKey)
      const ent = findEntryByG(last.itemId)
      if (bi >= 0 && ent) { bookIdx.value = bi; picked = ent }
    }
    if (!picked) {
      const mem = getReading(ROUTE, books.value[0]?.id || 'default')
      const ent = mem ? findEntryByG(mem.itemId) : null
      if (ent) { const bi = books.value.findIndex((b) => b.id === books.value[0]?.id); bookIdx.value = Math.max(0, bi); picked = ent }
    }
    current.value = picked || firstOfBook(bookIdx.value)
    await openCurrent()
  } catch (e) {
    errMsg.value = e.message || String(e)
  } finally {
    loading.value = false
  }
})

/* ---------------- 全量库 ---------------- */
const full = ref({ installed: false, have: 0, shards: 0 })
const dl = ref({ state: 'idle', done: 0, total: 0, phase: '' })
let worker = null
let searchSeq = 0
const workerHits = ref(null)
const workerBusy = ref(false)
const titleOnly = ref(false)

function ensureWorker() {
  if (worker) return worker
  worker = new Worker(new URL('../lib/tcmbook.worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = (e) => {
    const m = e.data
    if (m.type === 'results' && m.reqId === searchSeq) {
      workerBusy.value = false
      workerHits.value = m.hits
      titleOnly.value = !!m.titleOnly || (m.missing || 0) > 0
    } else if (m.type === 'error') { workerBusy.value = false; pushToast('err', m.message || String(m)) }
  }
  worker.onerror = () => { workerBusy.value = false }
  return worker
}
async function refreshFull() {
  const st = await fullStatus()
  full.value = st
  if (st.installed) { ensureWorker(); worker.postMessage({ type: 'init' }) }
}
async function startDownload() {
  dl.value = { state: 'downloading', done: 0, total: 1, phase: 'index' }
  try {
    await downloadFull((done, total, phase) => { dl.value = { state: 'downloading', done, total, phase } })
    dl.value.state = 'idle'
    await refreshFull()
    pushToast('ok', T(`${MSG}.dlDone`))
  } catch (e) {
    dl.value.state = 'idle'
    pushToast('err', `${T(`${MSG}.dlFail`)}：${e.message || e}`)
  }
}
async function removeLibrary() {
  const ok = await askConfirm({ title: T('ui.confirm.deleteLibrary'), body: T('ui.confirm.deleteLibraryBody'), danger: true })
  if (!ok) return
  await removeFull()
  full.value = { installed: false, have: 0, shards: 0 }
  workerHits.value = null
  currentText.value = ''
  worker?.postMessage({ type: 'dispose' })
  worker = null
}

/* ---------------- 目录树 ---------------- */
const juanOpen = ref(new Set([0]))
function toggleJuan(i) {
  const s = new Set(juanOpen.value)
  if (s.has(i)) s.delete(i); else s.add(i)
  juanOpen.value = s
}
const bookEntries = computed(() => (index.value ? index.value.entries.filter((e) => e[0] === bookIdx.value) : []))
const groups = computed(() => {
  const arr = []
  const seen = new Map()
  for (const e of bookEntries.value) {
    const key = `${e[4]}|${e[5]}`
    if (!seen.has(key)) { const g = { juan: e[4], sub: e[5], items: [] }; seen.set(key, g); arr.push(g) }
    seen.get(key).items.push(e)
  }
  return arr
})

async function setBook(i, entry = null) {
  if (i === bookIdx.value && !entry) return
  bookIdx.value = i
  query.value = ''
  workerHits.value = null
  juanOpen.value = new Set([0])
  current.value = entry || firstOfBook(i)
  await openCurrent()
}

/* ---------------- 检索 ---------------- */
const results = computed(() => {
  if (!query.value.trim()) return null
  if (full.value.installed) return workerHits.value ?? []
  return searchIndex(index.value?.entries || [], query.value, bookIdx.value)
})
const list = computed(() => results.value || bookEntries.value)
watch(query, () => {
  if (!query.value.trim()) { workerHits.value = null; workerBusy.value = false; return }
  if (!full.value.installed) return
  workerBusy.value = true
  ensureWorker()
  worker.postMessage({ type: 'search', q: query.value, book: bookIdx.value, limit: 120, reqId: ++searchSeq })
})
function entryG(e) { return Array.isArray(e) ? index.value.entries.indexOf(e) : e.g }
function pickEntry(e) {
  const g = entryG(e)
  const raw = index.value.entries[g]
  if (!raw) return
  current.value = { g, title: raw[3], juan: raw[4], sub: raw[5], shard: raw[1], off: raw[2] }
  openCurrent()
  nextTick(() => focusPieceStart())
}
const curIdx = computed(() => {
  if (!current.value) return -1
  return list.value.findIndex((e) => entryG(e) === current.value.g)
})
const canPrev = computed(() => curIdx.value > 0)
const canNext = computed(() => curIdx.value >= 0 && curIdx.value < list.value.length - 1)
const prevTitle = computed(() => (canPrev.value ? (Array.isArray(list.value[curIdx.value - 1]) ? list.value[curIdx.value - 1][3] : list.value[curIdx.value - 1].title) : ''))
const nextTitle = computed(() => (canNext.value ? (Array.isArray(list.value[curIdx.value + 1]) ? list.value[curIdx.value + 1][3] : list.value[curIdx.value + 1].title) : ''))
function prevItem() { if (canPrev.value) pickEntry(list.value[curIdx.value - 1]) }
function nextItem() { if (canNext.value) pickEntry(list.value[curIdx.value + 1]) }
function shift(step) {
  if (!list.value.length || !current.value) return
  const i = curIdx.value
  if (i < 0) return
  const j = Math.min(list.value.length - 1, Math.max(0, i + step))
  pickEntry(list.value[j])
}
function randomPick() {
  const arr = list.value.length ? list.value : bookEntries.value
  if (!arr.length) return
  query.value = ''
  const x = arr[Math.floor(Math.random() * arr.length)]
  pickEntry(x)
}

async function openCurrent() {
  if (!current.value) { currentText.value = ''; return }
  const my = ++seq
  textBusy.value = true
  textError.value = ''
  currentText.value = ''
  try {
    const r = await readPiece(current.value.shard, current.value.off)
    if (my !== seq) return
    currentText.value = r.text
  } catch (e) {
    if (my !== seq) return
    textError.value = e.message || String(e)
  } finally {
    if (my === seq) textBusy.value = false
  }
}
function retryCurrent() { openCurrent() }

const metaText = computed(() => {
  const it = current.value
  if (!it) return ''
  return [it.juan, it.sub].filter((x) => x && x !== '序跋').join(' · ')
})
const paragraphs = computed(() => (currentText.value ? currentText.value.split('\n') : []))
const titleOf = (g) => {
  const ent = findEntryByG(Number(g))
  return ent?.title || String(g)
}
async function copyText() {
  const it = current.value
  if (!it || !currentText.value) return
  const head = [it.title, metaText.value].filter(Boolean).join(' · ')
  await copyWithToast(`${head}\n\n${currentText.value}`, T(`${MSG}.copied`))
}
function onJumpNote({ itemId, para }) {
  const ent = findEntryByG(Number(itemId))
  if (!ent) return
  if (ent.book !== bookIdx.value) {
    nextTick(() => setTimeout(() => { setBook(ent.book, ent).then(() => scrollToParagraph(para)) }, 30))
  } else {
    query.value = ''
    current.value = ent
    openCurrent()
    nextTick(() => setTimeout(() => scrollToParagraph(para), 30))
  }
}
</script>

<template>
  <ReaderShell :route-key="ROUTE" :book-key="bookKey" :current-id="current?.g" :current-title="current?.title || ''"
    :prev-title="prevTitle" :next-title="nextTitle" :pos="curIdx + 1" :total="list.length"
    :can-prev="canPrev" :can-next="canNext" :ready="!loading && !textBusy && !errMsg"
    v-model:query="query" :paragraphs="paragraphs" :title-of="titleOf" :search-placeholder="T(`${MSG}.searchPlaceholder`)"
    @prev="prevItem" @next="nextItem" @jump-note="onJumpNote">
    <template #header>
      <h1 class="page-title">{{ T(`${MSG}.title`) }}</h1>
      <p class="page-sub">{{ T(`${MSG}.sub`) }}</p>
    </template>
    <template #books>
      <div v-if="loading" class="msg info">{{ T(`${MSG}.loading`) }}</div>
      <div v-else-if="errMsg" class="msg err">{{ T(`${MSG}.loadFail`) }}：{{ errMsg }}</div>
      <template v-else>
        <details class="disclaimer">
          <summary><i class="bi bi-heart-pulse"></i> {{ T(`${MSG}.disclaimer`) }}</summary>
        </details>
        <div class="tabs book-tabs">
          <button v-for="(b, i) in books" :key="b.id" :class="{ active: bookIdx === i }" @click="setBook(i)">
            <i class="bi bi-journal-text"></i> {{ b.name }} <span class="cnt">{{ b.n }}</span>
          </button>
        </div>
        <div class="lib-bar" :class="{ on: full.installed }">
          <i class="bi" :class="full.installed ? 'bi-check2-circle' : 'bi-cloud-download'"></i>
          <span class="lib-text">{{ full.installed ? T(`${MSG}.libraryOn`, { built: full.built || '' }) : T(`${MSG}.libraryOff`) }}</span>
          <template v-if="!full.installed">
            <button v-if="dl.state !== 'downloading'" class="btn sm" @click="startDownload"><i class="bi bi-download"></i> {{ T(`${MSG}.dlBtn`) }}</button>
            <span v-else class="prog"><span class="bar"><span class="fill" :style="{ width: (dl.done / dl.total) * 100 + '%' }"></span></span>{{ T(`${MSG}.dlDoing`, { done: dl.done, total: dl.total }) }}</span>
          </template>
          <button v-else class="btn ghost sm" @click="removeLibrary"><i class="bi bi-trash"></i> {{ T(`${MSG}.removeBtn`) }}</button>
        </div>
        <div v-if="query.trim()" class="hit-note">
          {{ workerBusy ? '…' : T(`${MSG}.hits`, { n: results?.length || 0 }) }}
          <span v-if="titleOnly" class="dim"> · {{ T(`${MSG}.titleOnly`) }}</span>
        </div>
      </template>
    </template>

    <template #toc>
      <template v-if="!loading && !errMsg">
        <template v-if="results">
          <button v-for="e in results" :key="e.g" class="toc-item hit" :class="{ active: current && current.g === e.g }"
            :aria-current="current && current.g === e.g ? 'true' : undefined" @click="pickEntry(e)">
            <span class="toc-title" v-safe-html="highlight(e.title, query)"></span>
            <span class="toc-meta">{{ e.juan }}<template v-if="e.sub"> · {{ e.sub }}</template></span>
            <span v-if="e.snippet" class="toc-ex" v-safe-html="highlight(e.snippet, query)"></span>
          </button>
          <div v-if="!results.length && !workerBusy" class="toc-empty">{{ T(`${MSG}.noHits`) }}</div>
        </template>
        <template v-else>
          <div v-for="(g, gi) in groups" :key="gi" class="toc-group">
            <button class="toc-group-head" :class="{ open: juanOpen.has(gi) }" :aria-expanded="juanOpen.has(gi)" @click="toggleJuan(gi)">
              <i class="bi bi-chevron-right chev"></i>
              {{ g.juan }}<span v-if="g.sub" class="dim"> · {{ g.sub }}</span>
              <span class="cnt">{{ g.items.length }}</span>
            </button>
            <div v-if="juanOpen.has(gi)" class="toc-items">
              <button v-for="e in g.items" :key="e[3] + e[2]" class="toc-item"
                :class="{ active: current && current.title === e[3] && current.juan === e[4] }"
                :aria-current="current && current.title === e[3] && current.juan === e[4] ? 'true' : undefined" @click="pickEntry(e)">
                <span class="toc-title">{{ e[3] }}</span>
              </button>
            </div>
          </div>
        </template>
      </template>
    </template>
    <template #toc-actions>
      <button class="btn ghost rnd-btn" :aria-label="T(`${MSG}.random`)" :title="T(`${MSG}.random`)" @click="randomPick"><i class="bi bi-shuffle"></i></button>
    </template>

    <section class="piece" :aria-labelledby="'piece-title'">
      <div v-if="current" class="piece-head">
        <h2 id="piece-title" class="piece-title" v-safe-html="query.trim() ? highlight(current.title, query) : escapeHtml(current.title)"></h2>
        <div class="piece-meta">
          <span>{{ metaText }}</span><span class="dim"> · {{ books[bookIdx]?.name }}</span>
        </div>
      </div>
      <div v-if="textBusy" class="piece-body skeleton" aria-busy="true"><p>…</p><p>…</p><p>…</p></div>
      <div v-else-if="textError" class="msg err">
        <span>{{ T(`${MSG}.loadFail`) }}：{{ textError }}</span>
        <button class="btn sm" @click="retryCurrent">{{ T('reader.retry') }}</button>
      </div>
      <div v-else-if="currentText" class="piece-body">
        <ReaderText :paragraphs="paragraphs" :route-key="ROUTE" :item-id="current?.g ?? ''" :search="query" />
      </div>
      <div v-else class="piece empty">{{ T(`${MSG}.pickOne`) }}</div>
      <div class="piece-actions">
        <button class="btn ghost" :disabled="!currentText" @click="copyText"><i class="bi bi-clipboard"></i> {{ T(`${MSG}.copy`) }}</button>
        <span class="spacer"></span>
        <button class="btn ghost icon" :title="T(`${MSG}.prev`)" :aria-label="T(`${MSG}.prev`)" @click="shift(-1)"><i class="bi bi-chevron-left"></i></button>
        <button class="btn ghost icon" :title="T(`${MSG}.next`)" :aria-label="T(`${MSG}.next`)" @click="shift(1)"><i class="bi bi-chevron-right"></i></button>
      </div>
    </section>

    <details class="src-note">
      <summary><i class="bi bi-info-circle"></i> {{ T(`${MSG}.source`) }}</summary>
      <p>{{ T(`${MSG}.sourceBody`) }}</p>
    </details>
  </ReaderShell>
</template>

<style scoped>
.cnt { margin-left: 5px; font-size: 11px; font-weight: 400; color: var(--muted); background: var(--line); border-radius: 10px; padding: 1px 6px; }
.book-tabs button { font-size: 13px; padding: 5px 10px; }
.prog { display: inline-flex; gap: 8px; align-items: center; font-size: 12px; }
.bar { display: inline-block; width: 80px; height: 6px; border-radius: 6px; background: var(--line); overflow: hidden; }
.fill { display: block; height: 100%; background: var(--accent-2); transition: width 0.2s; }
.hit-note { font-size: 12.5px; color: var(--accent-2); margin-bottom: 6px; }
.dim { color: var(--faint); }
.toc-group + .toc-group { margin-top: 3px; }
.toc-group-head { display: flex; width: 100%; gap: 6px; align-items: center; padding: 7px 8px; border: 0; background: transparent; border-radius: 10px; cursor: pointer; font-size: 13.5px; font-weight: 600; text-align: left; }
.toc-group-head:hover { background: var(--bg-2); }
.chev { transition: transform 0.15s; font-size: 12px; color: var(--faint); }
.toc-group-head.open .chev { transform: rotate(90deg); }
.toc-items { padding: 2px 4px 6px 12px; }
.toc-item { display: block; width: 100%; padding: 6px 9px; border: 0; background: transparent; border-radius: 10px; cursor: pointer; font-size: 13px; text-align: left; line-height: 1.5; }
.toc-item.hit { padding-bottom: 8px; }
.toc-meta, .toc-ex { display: block; font-size: 12px; color: var(--faint); }
.rnd-btn { min-height: 34px; padding: 4px 8px; }
.piece-actions .btn { min-height: 38px; padding: 6px 10px; }
.skeleton p { opacity: .4; }
@media (max-width: 599px) {
  .toc-item { min-height: 44px; padding: 8px 10px; }
  .toc-group-head { min-height: 44px; }
  .book-tabs button { min-height: 40px; }
}
</style>
