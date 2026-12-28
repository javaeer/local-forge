<script setup>
import { ref, onMounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { getHistory, clearHistory, restoreHistory } from '../lib/history.js'
import { listResume, clearResume, restoreResume } from '../lib/resume.js'
import { navByPath, navTitle, shellText } from '../lib/nav.js'
import { t, locale, setLocale, availableLocales, LOCALE_NAMES } from '../lib/i18n.js'
import { currentTheme, toggleTheme } from '../lib/theme.js'
import { T } from '../lib/i18n.dev.js'
import { pushToast } from '../lib/toast.js'
import { askConfirm } from '../lib/confirm.js'
import OfflineCores from '../components/OfflineCores.vue'

const router = useRouter()
const recent = ref([])
const resumable = ref([])
const theme = ref(currentTheme())
onMounted(async () => {
  try { resumable.value = listResume() } catch { resumable.value = [] }
  try { recent.value = await getHistory() } catch { recent.value = [] }
  // /me#offline 深链：等最近记录渲染完、布局稳定后再定位离线内核面板
  if (location.hash === '#offline') {
    await nextTick()
    requestAnimationFrame(() => document.getElementById('offline')?.scrollIntoView({ block: 'start' }))
  }
})
function onTheme() { theme.value = toggleTheme() }
async function onClearHistory() {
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
    action: { label: T('ui.common.undo'), fn: async () => { await restoreHistory(snap); recent.value = await getHistory(); pushToast('ok', T('ui.common.restored')) } },
  })
}
async function onClearResume() {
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
function ago(ts) {
  const s = Math.floor((Date.now() - (ts || 0)) / 1000)
  if (s < 60) return T('home.justNow')
  if (s < 3600) return T('home.minAgo', { n: Math.floor(s / 60) })
  if (s < 86400) return T('home.hourAgo', { n: Math.floor(s / 3600) })
  return T('home.dayAgo', { n: Math.floor(s / 86400) })
}
</script>

<template>
  <section>
    <h1 class="page-title">{{ shellText('me') }}</h1>
    <p class="page-sub">{{ shellText('recent') }} · {{ shellText('offlineCores') }} · {{ shellText('settings') }}</p>

    <div class="group-title">{{ shellText('preferences') }}</div>
    <div class="prefs">
      <div class="pref-row">
        <span class="pref-label"><i class="bi" :class="theme === 'light' ? 'bi-sun' : 'bi-moon-stars'"></i> {{ shellText('theme') }}</span>
        <div class="spacer"></div>
        <button type="button" class="pref-btn" data-testid="me-theme-toggle" @click="onTheme">
          {{ theme === 'light' ? t('app.lightMode') : t('app.darkMode') }} · {{ shellText('switch') }}
        </button>
      </div>
      <div class="pref-row wrap">
        <span class="pref-label"><i class="bi bi-translate"></i> {{ shellText('language') }}</span>
        <div class="lang-chips">
          <button v-for="l in availableLocales" :key="l" type="button" class="lang-chip"
            :class="{ active: l === locale }" @click="setLocale(l)">{{ LOCALE_NAMES[l] }}</button>
        </div>
      </div>
    </div>

    <div class="group-title">{{ shellText('services') }}</div>
    <div class="opts info-opts">
      <RouterLink to="/about" class="btn ghost">{{ shellText('about') }}</RouterLink>
      <RouterLink to="/privacy" class="btn ghost">{{ shellText('privacy') }}</RouterLink>
      <RouterLink to="/terms" class="btn ghost">{{ shellText('terms') }}</RouterLink>
      <RouterLink to="/me#offline" class="btn ghost">{{ shellText('offlineCores') }}</RouterLink>
      <RouterLink to="/me" class="btn ghost">{{ shellText('feedback') }}</RouterLink>
    </div>
    <p class="pro-note"><a href="https://lf.yunlou.net.cn" target="_blank" rel="noopener noreferrer" data-testid="pro-entry-me">{{ shellText('proLink') }} <i class="bi bi-arrow-right"></i></a></p>

    <div class="panel">
      <h3 style="margin-top:0"><i class="bi bi-clock-history"></i> {{ shellText('recent') }}</h3>
      <p v-if="!recent.length" class="muted">{{ shellText('recentEmpty') }}</p>
      <div v-else class="list">
        <button v-for="r in recent.slice(0, 8)" :key="r.id" type="button" class="item" @click="router.push(r.path)">
          <i class="bi bi-arrow-right-short"></i>
          <span>{{ navTitle(navByPath(r.path)) || r.name || r.path }}</span>
          <small>{{ ago(r.t) }}</small>
        </button>
      </div>
      <button v-if="recent.length" type="button" class="btn ghost" @click="onClearHistory">
        <i class="bi bi-eraser"></i> {{ T('home.clear') }}
      </button>
    </div>

    <div v-if="resumable.length" class="panel">
      <h3 style="margin-top:0"><i class="bi bi-arrow-repeat"></i> {{ T('task.resumeTitle') }}</h3>
      <div class="list">
        <button v-for="r in resumable" :key="r.id" type="button" class="item" @click="router.push(r.route)">
          <i class="bi bi-arrow-right-short"></i>
          <span>{{ navTitle(navByPath(r.route)) || r.route }}</span>
        </button>
      </div>
      <button type="button" class="btn ghost" @click="onClearResume">{{ T('task.resumeClear') }}</button>
    </div>

    <OfflineCores />
  </section>
</template>

<style scoped>
.muted { color: var(--muted); }
.list { display: flex; flex-direction: column; gap: 6px; margin: 10px 0; }
.item {
  display: flex; align-items: center; gap: 8px; width: 100%; min-height: 44px;
  padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px;
  background: var(--bg-2); color: var(--txt); cursor: pointer; text-align: left; font-size: 14px;
}
.item i { color: var(--accent); }
.item small { margin-left: auto; color: var(--faint); }
.opts { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; }
.btn.active { border-color: var(--accent); color: var(--accent); }
.group-title { font-size: 11px; color: var(--faint); letter-spacing: .5px; margin: 14px 0 7px; font-weight: 700; }
.prefs {
  display: flex; flex-direction: column; gap: 8px; padding: 11px 12px;
  border: 1px solid var(--line); border-radius: 10px; background: var(--panel-solid);
}
.pref-row { display: flex; align-items: center; gap: 10px; min-height: 40px; }
.pref-row.wrap { flex-wrap: wrap; }
.pref-label { font-size: 12.5px; font-weight: 600; display: flex; align-items: center; gap: 7px; color: var(--txt); }
.pref-label i { color: var(--accent); }
.spacer { flex: 1; }
.pref-btn {
  border: 1px solid var(--line-strong); border-radius: 8px; background: var(--bg-2);
  color: var(--accent-ink); padding: 6px 11px; font-size: 12px; font-weight: 600; cursor: pointer; min-height: 34px;
}
.lang-chips { display: flex; gap: 6px; flex-wrap: wrap; }
.lang-chip {
  border: 1px solid var(--line); border-radius: 999px; background: var(--bg-2);
  color: var(--muted); padding: 5px 10px; font-size: 11.5px; cursor: pointer; min-height: 32px;
}
.lang-chip.active { border-color: var(--accent); color: var(--accent-ink); font-weight: 700; }
.info-opts { margin: 0; }
.pro-note { margin: 12px 0 0; font-size: 13px; }
.pro-note a { color: var(--accent-ink); text-decoration: none; }
</style>
