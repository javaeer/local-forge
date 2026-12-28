<script setup>
import { ref, computed, onMounted, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { T } from '../lib/i18n.dev.js'
import { loadPoems, searchPoems, highlight, escapeHtml } from '../lib/poems.js'
import { CARD_SCHEMES, drawCard, cardToBlob } from '../lib/poemcard.js'
import { fullStatus, downloadFull, removeFull, readPiece } from '../lib/poemfull.js'
import { getLastReading, getReading } from '../lib/reader-memory.js'
import { scrollToParagraph, focusPieceStart } from '../lib/reader-scroll.js'
import { pushToast } from '../lib/toast.js'
import { askConfirm } from '../lib/confirm.js'
import { copyWithToast } from '../lib/clipboard.js'
import { previewTime } from '../lib/reading-time.js'
import ReaderShell from '../components/reader/ReaderShell.vue'
import ReaderText from '../components/reader/ReaderText.vue'

const router = useRouter()
const ROUTE = '/classics'

const lib = ref(null)
const loading = ref(true)
const error = ref('')
const bookIdx = ref(0)
const query = ref('')
const current = ref(null)

// 卡片弹层
const cardOpen = ref(false)
const cardScheme = ref('xuan')
const cardSize = ref('3:4')
const cardCanvas = ref(null)
const cardBusy = ref(false)

const SIZES = {
  '3:4': { w: 1080, h: 1440 },
  '1:1': { w: 1080, h: 1080 },
  '9:16': { w: 1080, h: 1920 },
}

const book = computed(() => (lib.value ? lib.value.books[bookIdx.value] : null))
const bookKey = computed(() => book.value?.id || 'default')
const flat = computed(() => !book.value || book.value.groups.length <= 1)
const results = computed(() => (lib.value && query.value.trim() ? searchPoems(lib.value, query.value, { book: bookIdx.value }) : null))
const list = computed(() => results.value || book.value?.items || [])
const groups = computed(() => {
  if (!book.value) return []
  if (results.value) return [{ name: '', items: results.value }]
  if (flat.value) return [{ name: '', items: book.value.items }]
  return book.value.groups
})

function titleOf(id) {
  if (!lib.value) return String(id)
  for (const b of lib.value.books) {
    const it = b.items.find((x) => String(x.id) === String(id))
    if (it) return it.title
  }
  return String(id)
}

onMounted(async () => {
  try {
    lib.value = await loadPoems()
    const last = getLastReading(ROUTE)
    if (last) {
      const bi = lib.value.books.findIndex((b) => b.id === last.bookKey)
      if (bi >= 0) {
        bookIdx.value = bi
        current.value = lib.value.books[bi].items.find((x) => String(x.id) === String(last.itemId)) || lib.value.books[bi].items[0] || null
      }
    }
    if (!current.value) {
      const mem = getReading(ROUTE, lib.value.books[0]?.id || 'default')
      const b0 = lib.value.books[0]
      current.value = (mem && b0?.items.find((x) => String(x.id) === String(mem.itemId))) || b0?.items[0] || null
    }
  } catch (e) {
    error.value = e.message || String(e)
  } finally {
    loading.value = false
  }
})

function setBook(i) {
  if (i === bookIdx.value) return
  bookIdx.value = i
  query.value = ''
  current.value = book.value?.items[0] || null
  nextTick(() => focusPieceStart())
}

function pick(it) {
  current.value = it
  nextTick(() => focusPieceStart())
}

const curIdx = computed(() => {
  if (!current.value) return -1
  return list.value.findIndex((x) => x.id === current.value.id)
})
const canPrev = computed(() => curIdx.value > 0)
const canNext = computed(() => curIdx.value >= 0 && curIdx.value < list.value.length - 1)
const prevTitle = computed(() => (canPrev.value ? list.value[curIdx.value - 1]?.title || '' : ''))
const nextTitle = computed(() => (canNext.value ? list.value[curIdx.value + 1]?.title || '' : ''))

function shift(step) {
  const arr = list.value
  if (!arr.length || !current.value) return
  const i = arr.findIndex((x) => x.id === current.value.id)
  const j = Math.min(arr.length - 1, Math.max(0, (i < 0 ? 0 : i) + step))
  current.value = arr[j]
}
function randomPick() {
  const arr = book.value?.items || []
  if (!arr.length) return
  current.value = arr[Math.floor(Math.random() * arr.length)]
  query.value = ''
}

const paragraphs = computed(() => (current.value ? current.value.text.split('\n') : []))
const isVerse = computed(() => !!current.value && current.value.book !== 2)
const timeText = computed(() => previewTime(current.value?.chars || 0, T))

/* ---------------- 卡片 ---------------- */
const cardText = computed(() => {
  const c = current.value
  if (!c) return ''
  return c.book === 2 ? c.text.split('\n')[0] : c.text
})
function openCard() { cardOpen.value = true; nextTick(renderCard) }
async function renderCard() {
  if (!cardCanvas.value || !current.value) return
  const size = SIZES[cardSize.value] || SIZES['3:4']
  cardBusy.value = true
  try {
    drawCard(cardCanvas.value, {
      title: current.value.title,
      author: [current.value.dynasty, current.value.author].filter(Boolean).join(' · '),
      text: cardText.value, scheme: cardScheme.value, width: size.w, height: size.h,
      sealText: current.value.book === 2 ? '观止' : '读诗',
    })
  } finally { cardBusy.value = false }
}
watch([cardScheme, cardSize], () => { if (cardOpen.value) renderCard() })
async function downloadCard() {
  if (!cardCanvas.value) return
  try {
    const blob = await cardToBlob(cardCanvas.value)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `${current.value.title}-${cardScheme.value}.png`; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
    pushToast('ok', T('views.classics.cardSaved'))
  } catch (e) { pushToast('err', e.message || String(e)) }
}
async function copyCard() {
  if (!cardCanvas.value) return
  try {
    const blob = await cardToBlob(cardCanvas.value)
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    pushToast('ok', T('views.classics.cardCopied'))
  } catch { pushToast('err', T('views.classics.copyFail')) }
}

/* ---------------- 格律与复制 ---------------- */
const canCheck = computed(() => current.value && current.value.book !== 2)
function checkMeter() {
  if (!canCheck.value) return
  const c = current.value
  router.push({ path: c.book === 1 ? '/ci-meter' : '/poem-meter', query: { text: c.text, tune: c.book === 1 ? c.title : '' } })
}
async function copyText() {
  if (!current.value) return
  await copyWithToast(current.value.text, T('views.classics.copied'))
}

/* ---------------- 全量库（L2） ---------------- */
const FULL_BOOKS = [
  { id: 'tang', name: '全唐诗', d: '唐', icon: 'bi-book' },
  { id: 'song', name: '全宋词', d: '宋', icon: 'bi-music-note' },
  { id: 'yuan', name: '全元曲', d: '元', icon: 'bi-music-note-beamed' },
]
const tab = ref('books')
const full = ref({ installed: false, have: 0, shards: 0 })
const fullBooks = ref([])
const dlState = ref('idle')
const dlProgress = ref({ done: 0, total: 0, phase: '' })
const fullQuery = ref('')
const fullBook = ref(-1)
const fullResults = ref([])
const fullSearching = ref(false)
const fullTitleOnly = ref(false)
const fullPiece = ref(null)
const fullPieceBusy = ref(false)
const fullError = ref('')
const fullReading = ref(false)
let worker = null
let searchSeq = 0

function ensureWorker() {
  if (worker) return worker
  worker = new Worker(new URL('../lib/poem.worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = (e) => {
    const m = e.data
    if (m.type === 'results') {
      fullSearching.value = false
      fullResults.value = m.hits
      fullTitleOnly.value = !!m.titleOnly || (m.missing || 0) > 0
    }
  }
  worker.onerror = () => { fullSearching.value = false }
  return worker
}
async function refreshFull() {
  const st = await fullStatus()
  full.value = st
  fullBooks.value = st.installed ? st.books : []
  if (st.installed) { ensureWorker(); worker.postMessage({ type: 'init' }) }
}
function startDownload() {
  dlState.value = 'downloading'
  dlProgress.value = { done: 0, total: 1, phase: 'index' }
  downloadFull((done, total, phase) => { dlProgress.value = { done, total, phase } })
    .then(() => { dlState.value = 'idle'; return refreshFull() })
    .catch((e) => { dlState.value = 'error'; dlProgress.value = { ...dlProgress.value, error: e.message || String(e) } })
}
async function deleteFull() {
  const ok = await askConfirm({ title: T('ui.confirm.deleteLibrary'), body: T('ui.confirm.deleteLibraryBody'), danger: true })
  if (!ok) return
  await removeFull()
  full.value = { installed: false, have: 0, shards: 0 }
  fullBooks.value = []
  fullResults.value = []
  fullPiece.value = null
  fullReading.value = false
  worker?.postMessage({ type: 'dispose' })
  worker = null
  pushToast('ok', T('views.classics.fullRemoved'))
}
function runFullSearch() {
  const q = fullQuery.value.trim()
  if (!q || !full.value.installed) return
  const w = ensureWorker()
  fullSearching.value = true
  w.postMessage({ type: 'search', q, book: fullBook.value, limit: 120, reqId: ++searchSeq })
}
async function openFullPiece(hit) {
  if (!hit) return
  fullPiece.value = { g: hit.g, title: hit.title, author: hit.author, text: '', book: hit.book, dynasty: FULL_BOOKS[hit.book]?.d || '' }
  fullReading.value = true
  fullError.value = ''
  fullPieceBusy.value = true
  try {
    const it = await readPiece(hit.shard, hit.off)
    if (fullPiece.value?.g !== hit.g) return
    fullPiece.value = { ...fullPiece.value, ...it, g: hit.g, title: hit.title || it.title, author: hit.author || it.author, book: hit.book, dynasty: FULL_BOOKS[hit.book]?.d || '' }
  } catch (e) {
    fullError.value = e.message || String(e)
  } finally { fullPieceBusy.value = false }
}
function backToFullResults() { fullReading.value = false; fullPiece.value = null }
const fullIdx = computed(() => (fullPiece.value ? fullResults.value.findIndex((h) => h.g === fullPiece.value.g) : -1))
const fullCanPrev = computed(() => fullIdx.value > 0)
const fullCanNext = computed(() => fullIdx.value >= 0 && fullIdx.value < fullResults.value.length - 1)
const fullParagraphs = computed(() => (fullPiece.value?.text ? fullPiece.value.text.split('\n') : []))
function fullShift(step) {
  const arr = fullResults.value
  if (!arr.length || fullIdx.value < 0) return
  const j = Math.min(arr.length - 1, Math.max(0, fullIdx.value + step))
  openFullPiece(arr[j])
}
function checkFullMeter() {
  const p = fullPiece.value
  if (!p || p.book > 1) return
  router.push({ path: p.book === 1 ? '/ci-meter' : '/poem-meter', query: { text: p.text, tune: p.book === 1 ? p.title : '' } })
}
async function copyFullPiece() {
  if (fullPiece.value?.text) await copyWithToast(fullPiece.value.text, T('views.classics.copied'))
}
onMounted(refreshFull)

const fullTotal = computed(() => (fullBooks.value || []).reduce((a, b) => a + (b.n || 0), 0))
const dlDone = computed(() => dlProgress.value.done)
const dlTotal = computed(() => dlProgress.value.total)
const dlPct = computed(() => (dlTotal.value ? Math.round((dlDone.value / dlTotal.value) * 100) + '%' : '0%'))
const dlError = computed(() => dlProgress.value.error || '')

function onJumpNote({ itemId, para }) {
  if (tab.value !== 'books') { tab.value = 'books' }
  const bi = lib.value?.books.findIndex((b) => b.items.some((x) => String(x.id) === String(itemId)))
  if (bi >= 0 && bi !== bookIdx.value) bookIdx.value = bi
  query.value = ''
  const it = list.value.find((x) => String(x.id) === String(itemId)) || lib.value?.books[bi]?.items.find((x) => String(x.id) === String(itemId))
  if (it) current.value = it
  nextTick(() => setTimeout(() => scrollToParagraph(para), 30))
}
</script>

<template>
  <ReaderShell v-show="tab === 'books'"
    :route-key="ROUTE" :book-key="bookKey" :current-id="current?.id" :current-title="current?.title || ''"
    :prev-title="prevTitle" :next-title="nextTitle" :pos="curIdx + 1" :total="list.length"
    :can-prev="canPrev" :can-next="canNext" :ready="!loading && !error" v-model:query="query"
    :paragraphs="paragraphs" :verse="isVerse" :title-of="titleOf" @prev="shift(-1)" @next="shift(1)" @jump-note="onJumpNote">
    <template #header>
      <h1 class="page-title">{{ T('views.classics.title') }}</h1>
      <p class="page-sub">{{ T('views.classics.sub') }}</p>
    </template>
    <template #books>
      <div v-if="loading" class="msg info">{{ T('views.classics.loading') }}</div>
      <div v-else-if="error" class="msg err">{{ T('views.classics.loadFail') }}：{{ error }}</div>
      <div v-else class="tabs wrap-tabs">
        <button v-for="(b, i) in lib.books" :key="b.id" :class="{ active: bookIdx === i }" @click="tab = 'books'; setBook(i)">
          <i class="bi" :class="i === 2 ? 'bi-journal-text' : 'bi-book'"></i> {{ b.name }} <span class="cnt">{{ b.n }}</span>
        </button>
        <span class="tab-sep"></span>
        <button :class="{ active: tab === 'full' }" @click="tab = 'full'; refreshFull()">
          <i class="bi bi-cloud-download"></i> {{ T('views.classics.fullTab') }}
          <span v-if="full.installed" class="cnt">{{ fullTotal }}</span>
        </button>
      </div>
    </template>

    <template #toc>
      <template v-if="!loading && !error">
        <div v-if="query.trim()" class="toc-hit">{{ T('views.classics.hits', { n: list.length }) }}</div>
        <div v-for="g in groups" :key="g.name" class="toc-group">
          <div v-if="g.name" class="toc-group-name">{{ g.name }}</div>
          <button v-for="it in g.items" :key="it.id" class="toc-item" :class="{ active: current && current.id === it.id }"
            :aria-current="current && current.id === it.id ? 'true' : undefined" @click="pick(it)">
            <span class="toc-title" v-safe-html="query.trim() ? highlight(it.title, query) : escapeHtml(it.title)"></span>
            <span class="toc-author">{{ it.author }}</span>
          </button>
        </div>
        <div v-if="!list.length" class="toc-empty">{{ T('views.classics.noHits') }}</div>
      </template>
    </template>
    <template #toc-actions>
      <button class="btn ghost rnd-btn" :aria-label="T('views.classics.random')" :title="T('views.classics.random')" @click="randomPick"><i class="bi bi-shuffle"></i></button>
    </template>
    <template #more>
      <button type="button" role="menuitem" class="tb-menuitem" @click="cardOpen = true; $nextTick(renderCard)"><i class="bi bi-image"></i> {{ T('views.classics.card') }}</button>
      <button v-if="canCheck" type="button" role="menuitem" class="tb-menuitem" @click="checkMeter"><i class="bi bi-rulers"></i> {{ current.book === 1 ? T('views.classics.checkCi') : T('views.classics.checkPoem') }}</button>
    </template>
    <template #help>
      <p class="legend-body" style="margin:10px 0 0;font-size:12.5px;line-height:1.7;color:var(--muted)">{{ T('views.classics.legendBody') }}</p>
    </template>

    <template v-if="!loading && !error">
      <section v-if="current" class="piece" :aria-labelledby="'piece-title'">
        <div class="piece-head">
          <h2 id="piece-title" class="piece-title">{{ current.title }}</h2>
          <div class="piece-meta">
            <span v-if="current.dynasty">{{ current.dynasty }}</span>
            <span v-if="current.author">· {{ current.author }}</span>
            <span v-if="current.source" class="src">《{{ current.source }}》</span>
            <span class="chars">{{ T('views.classics.chars', { n: current.chars }) }}</span>
            <span class="chars">{{ timeText }}</span>
          </div>
        </div>
        <div class="piece-body" :class="{ verse: isVerse }">
          <ReaderText :paragraphs="paragraphs" :route-key="ROUTE" :item-id="current.id" :search="query" />
        </div>
        <div class="piece-actions">
          <button class="btn" @click="openCard"><i class="bi bi-image"></i> {{ T('views.classics.card') }}</button>
          <button v-if="canCheck" class="btn ghost" @click="checkMeter"><i class="bi bi-rulers"></i> {{ current.book === 1 ? T('views.classics.checkCi') : T('views.classics.checkPoem') }}</button>
          <button class="btn ghost" @click="copyText"><i class="bi bi-clipboard"></i> {{ T('views.classics.copy') }}</button>
        </div>
      </section>
      <section v-else class="piece empty">{{ T('views.classics.pickOne') }}</section>
    </template>
  </ReaderShell>

  <!-- 全量库（L2） -->
  <div v-if="tab === 'full'" class="full-wrap">
    <h1 class="page-title">{{ T('views.classics.title') }}</h1>
    <p class="page-sub">{{ T('views.classics.sub') }}</p>
    <div class="tabs wrap-tabs">
      <button v-for="(b, i) in lib?.books || []" :key="b?.id" :class="{ active: false }" @click="tab = 'books'; setBook(i)">
        <i class="bi" :class="i === 2 ? 'bi-journal-text' : 'bi-book'"></i> {{ b.name }} <span class="cnt">{{ b.n }}</span>
      </button>
      <span class="tab-sep"></span>
      <button class="active" @click="refreshFull()"><i class="bi bi-cloud-download"></i> {{ T('views.classics.fullTab') }}<span v-if="full.installed" class="cnt">{{ fullTotal }}</span></button>
    </div>

    <ReaderShell v-if="fullReading && fullPiece" class="reader-stage--full" :route-key="ROUTE" :book-key="'full'" :current-id="fullPiece.g"
      :current-title="fullPiece.title" :prev-title="fullResults[fullIdx - 1]?.title || ''" :next-title="fullResults[fullIdx + 1]?.title || ''"
      :pos="fullIdx + 1" :total="fullResults.length" :can-prev="fullCanPrev" :can-next="fullCanNext" :has-toc="false"
      :ready="!fullPieceBusy" :paragraphs="fullParagraphs" :verse="true" :restore-on-enter="false"
      @prev="fullShift(-1)" @next="fullShift(1)">
      <template #more>
        <button type="button" role="menuitem" class="tb-menuitem" data-testid="full-back" @click="backToFullResults"><i class="bi bi-arrow-left"></i> {{ T('reader.fullBack') }}</button>
        <button v-if="fullPiece.book <= 1" type="button" role="menuitem" class="tb-menuitem" @click="checkFullMeter"><i class="bi bi-rulers"></i> {{ fullPiece.book === 1 ? T('views.classics.checkCi') : T('views.classics.checkPoem') }}</button>
      </template>
      <section class="piece full-piece">
        <div class="piece-head">
          <h2 class="piece-title">{{ fullPiece.title }}</h2>
          <div class="piece-meta">
            <span>{{ fullPiece.dynasty }}</span><span v-if="fullPiece.author">· {{ fullPiece.author }}</span>
            <span v-if="fullPiece.text" class="chars">{{ T('views.classics.chars', { n: fullPiece.text.length }) }}</span>
          </div>
        </div>
        <div v-if="fullPieceBusy" class="piece-body skeleton" aria-busy="true"><p>…</p><p>…</p><p>…</p></div>
        <div v-else-if="fullError" class="msg err">{{ fullError }} <button class="btn sm" @click="openFullPiece(fullResults[fullIdx])">{{ T('reader.retry') }}</button></div>
        <div v-else class="piece-body verse">
          <ReaderText :paragraphs="fullParagraphs" :route-key="ROUTE" :item-id="fullPiece.g" />
        </div>
        <div class="piece-actions">
          <button v-if="fullPiece.book <= 1" class="btn" @click="checkFullMeter"><i class="bi bi-rulers"></i> {{ fullPiece.book === 1 ? T('views.classics.checkCi') : T('views.classics.checkPoem') }}</button>
          <button class="btn ghost" @click="copyFullPiece"><i class="bi bi-clipboard"></i> {{ T('views.classics.copy') }}</button>
        </div>
      </section>
    </ReaderShell>

    <template v-else>
      <div v-if="!full.installed" class="full-off">
        <i class="bi bi-cloud-arrow-down big-icon"></i>
        <h3>{{ T('views.classics.fullTitle') }}</h3>
        <p class="full-desc">{{ T('views.classics.fullDesc') }}</p>
        <button class="btn" :disabled="dlState === 'downloading'" @click="startDownload">
          <i class="bi bi-download"></i> {{ T('views.classics.fullDownload') }}
        </button>
        <div v-if="dlState === 'downloading'" class="dl-progress">
          <div class="dl-bar"><i :style="{ width: dlPct }"></i></div><span class="mono">{{ dlDone }} / {{ dlTotal }}</span>
        </div>
        <div v-else-if="dlState === 'error'" class="msg err">{{ dlError }}</div>
        <p class="full-foot">{{ T('views.classics.fullFoot') }}</p>
      </div>
      <template v-else>
        <div class="row search-row">
          <select v-model="fullBook" class="input select" @change="runFullSearch()">
            <option :value="-1">{{ T('views.classics.allBooks') }}</option>
            <option v-for="(b, i) in fullBooks" :key="b.id" :value="i">{{ b.name }} · {{ b.n }}</option>
          </select>
          <input v-model="fullQuery" class="input" :placeholder="T('views.classics.fullSearchPlaceholder')" spellcheck="false" @keyup.enter="runFullSearch()" />
          <button class="btn" :disabled="!fullQuery.trim()" @click="runFullSearch()"><i class="bi bi-search"></i> {{ T('views.classics.fullSearch') }}</button>
          <span class="spacer"></span>
          <button class="btn ghost danger" @click="deleteFull"><i class="bi bi-trash3"></i> {{ T('views.classics.fullDelete') }}</button>
        </div>
        <div v-if="fullTitleOnly" class="msg info">{{ T('views.classics.fullTitleOnly') }}</div>
        <div v-else-if="fullSearching" class="msg info">{{ T('views.classics.fullSearching') }}</div>
        <div class="full-list">
          <button v-for="h in fullResults" :key="h.g" class="full-hit" @click="openFullPiece(h)">
            <span class="fh-head"><b>{{ h.title }}</b><span class="fh-author">{{ FULL_BOOKS[h.book]?.d }} · {{ h.author }}</span></span>
            <span v-if="h.snippet" class="fh-snippet" v-safe-html="highlight(h.snippet, fullQuery)"></span>
          </button>
          <div v-if="!fullResults.length && !fullSearching && fullQuery.trim()" class="toc-empty full-empty">{{ T('views.classics.noHits') }}</div>
          <div v-if="!fullQuery.trim()" class="toc-empty full-empty">{{ T('views.classics.fullStartHint') }}</div>
        </div>
      </template>
    </template>
  </div>

  <!-- 卡片弹层 -->
  <div v-if="cardOpen" class="modal-mask" @click.self="cardOpen = false">
    <div class="modal">
      <div class="modal-head">
        <b>{{ T('views.classics.cardTitle') }}</b>
        <button class="btn ghost icon" @click="cardOpen = false"><i class="bi bi-x-lg"></i></button>
      </div>
      <div class="card-stage"><canvas ref="cardCanvas" class="card-canvas"></canvas></div>
      <div class="modal-controls">
        <span class="ctl-label">{{ T('views.classics.scheme') }}</span>
        <button v-for="s in CARD_SCHEMES" :key="s.id" class="chip scheme" :class="{ active: cardScheme === s.id }"
          :style="{ background: s.bg, color: s.fg, borderColor: s.line }" @click="cardScheme = s.id">{{ s.name }}</button>
        <span class="ctl-label">{{ T('views.classics.size') }}</span>
        <button v-for="(v, k) in SIZES" :key="k" class="chip" :class="{ active: cardSize === k }" @click="cardSize = k">{{ k }}</button>
      </div>
      <div class="modal-foot">
        <button class="btn" :disabled="cardBusy" @click="downloadCard"><i class="bi bi-download"></i> {{ T('views.classics.saveCard') }}</button>
        <button class="btn ghost" :disabled="cardBusy" @click="copyCard"><i class="bi bi-clipboard-image"></i> {{ T('views.classics.copyCard') }}</button>
      </div>
      <p class="modal-hint">{{ T('views.classics.cardHint') }}</p>
    </div>
  </div>
</template>

<style scoped>
.tabs { display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
.tabs::-webkit-scrollbar { display: none; }
.tabs button { flex: none; white-space: nowrap; }
.tabs button { display: inline-flex; align-items: center; gap: 7px; font-size: 14px; padding: 8px 16px; border-radius: 999px; border: 1px solid var(--line); background: transparent; color: var(--muted); cursor: pointer; }
.tabs button.active { background: rgba(232, 149, 74, 0.14); border-color: rgba(232, 149, 74, 0.4); color: var(--accent); }
.tabs .cnt { font-size: 12px; padding: 0 5px; border-radius: 6px; background: var(--line); color: var(--faint); }
.tab-sep { width: 1px; height: 22px; background: var(--line); margin: 0 4px; align-self: center; }
.toc-item { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; width: 100%; text-align: left; padding: 6px 9px; border: 0; border-radius: 10px; background: transparent; color: var(--txt); font-size: 13px; cursor: pointer; line-height: 1.5; }
.toc-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.toc-author { flex: none; font-size: 11.5px; color: var(--faint); }
.rnd-btn { min-height: 34px; padding: 4px 8px; }
.chars { margin-left: auto; font-size: 12px; color: var(--faint); }
.src { color: var(--faint); }
.piece-actions .btn { min-height: 38px; }
.piece-actions .btn.icon { padding: 6px 10px; }
.modal-mask { position: fixed; inset: 0; background: rgba(8, 12, 20, 0.72); display: flex; align-items: center; justify-content: center; z-index: 60; padding: 18px; }
.modal { width: min(560px, 100%); max-height: 92vh; overflow: auto; background: var(--panel-solid); border: 1px solid var(--line); border-radius: 14px; padding: 16px; }
.modal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; color: var(--txt); font-size: 14px; }
.card-stage { display: flex; justify-content: center; background: rgba(0, 0, 0, 0.24); border-radius: 10px; padding: 10px; }
.card-canvas { max-width: 100%; max-height: 52vh; width: auto; height: auto; border-radius: 6px; box-shadow: 0 6px 22px rgba(0, 0, 0, 0.35); }
.modal-controls { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin: 12px 0 6px; }
.ctl-label { font-size: 12px; color: var(--faint); margin-right: 2px; }
.chip.scheme { border-width: 1px; border-style: solid; }
.chip.active { outline: 2px solid var(--accent); outline-offset: 1px; }
.modal-foot { display: flex; gap: 8px; margin-top: 12px; }
.modal-hint { font-size: 12px; line-height: 1.7; color: var(--faint); margin: 10px 0 0; }
.full-wrap { max-width: 1120px; }
.full-off { border: 1px dashed var(--line); border-radius: 14px; padding: 36px 24px; text-align: center; max-width: 560px; margin: 0 auto; }
.big-icon { font-size: 40px; color: var(--accent); }
.full-off h3 { margin: 12px 0 6px; font-size: 17px; color: var(--txt); }
.full-desc { font-size: 13px; line-height: 1.8; color: var(--muted); margin: 0 auto 16px; max-width: 44ch; }
.full-foot { font-size: 12px; color: var(--faint); margin: 14px 0 0; }
.dl-progress { margin-top: 16px; display: flex; align-items: center; gap: 10px; justify-content: center; }
.dl-bar { width: 220px; height: 8px; border-radius: 6px; background: var(--line); overflow: hidden; }
.dl-bar i { display: block; height: 100%; background: var(--accent); transition: width 0.2s; }
.select { flex: 0 0 150px; width: auto; }
.search-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.search-row .input { flex: 1 1 220px; }
.full-list { display: flex; flex-direction: column; gap: 8px; margin: 14px 0; }
.full-hit { display: flex; flex-direction: column; gap: 4px; text-align: left; padding: 11px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--line); color: var(--txt); cursor: pointer; font-size: 14px; }
.full-hit:hover { border-color: rgba(232, 149, 74, 0.4); background: rgba(232, 149, 74, 0.07); }
.fh-head { display: flex; gap: 10px; align-items: baseline; }
.fh-author { font-size: 12px; color: var(--faint); }
.fh-snippet { font-size: 13px; line-height: 1.7; color: var(--muted); }
.full-empty { padding: 26px 10px; text-align: center; }
.btn.danger { color: var(--danger); }
.skeleton p { opacity: .4; }
@media (max-width: 599px) {
  .tabs button { min-height: 40px; padding: 7px 13px; font-size: 13px; }
  .toc-item { min-height: 44px; }
}
</style>
