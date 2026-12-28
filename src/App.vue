<script setup>
import { ref, computed, provide, watch, onMounted, onUnmounted } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import { navByPath, navTitle, spaceOfRoute, spaceTitle, TAB_ITEMS, activeTabOf, shellText } from './lib/nav.js'
import { currentTheme, toggleTheme } from './lib/theme.js'
import { recordUsage, getHistory } from './lib/history.js'
import { setDownloadHook } from './utils.js'
import { typeOfName } from './lib/filetype.js'
import { locale, t, setLocale, initLocale, availableLocales, LOCALE_NAMES } from './lib/i18n.js'
import { T } from './lib/i18n.dev.js'
import { APP_COMMANDS_KEY } from './lib/app-commands.js'
import { activeCount } from './lib/task-store.js'
import CommandPalette from './components/CommandPalette.vue'
import ToastHost from './components/ToastHost.vue'
import ConfirmHost from './components/ConfirmHost.vue'
import { initPrefs } from './lib/reader-prefs.js'
import TaskCenter from './components/TaskCenter.vue'

initLocale()
initPrefs()

const route = useRoute()
const router = useRouter()
const paletteOpen = ref(false)
const taskCenterOpen = ref(false)
const langMenu = ref(false)
const theme = ref(currentTheme())
const recent = ref([])
const lastFocus = ref(null)

function closeOverlays() {
  paletteOpen.value = false
  taskCenterOpen.value = false
  langMenu.value = false
}
function openPalette() { closeOverlays(); paletteOpen.value = true }
function openTaskCenter() { paletteOpen.value = false; langMenu.value = false; taskCenterOpen.value = !taskCenterOpen.value }
function onToggleTheme() { theme.value = toggleTheme() }
function pickLocale(l) { setLocale(l); langMenu.value = false }
function toggleLangMenu() { langMenu.value = !langMenu.value }
function goBack() {
  if (window.history.length > 1) router.back()
  else router.push('/')
}

provide(APP_COMMANDS_KEY, { openPalette })
setDownloadHook(({ filename }) => { recordUsage(route.path, filename, typeOfName(filename)) })

const activeTab = computed(() => activeTabOf(route.path))
const currentSpace = computed(() => spaceOfRoute(route.path))
const isHome = computed(() => route.path === '/')
const isReader = computed(() => !!route.meta?.reading)
const isLeafTool = computed(() => activeTab.value === 'tool')
const pageLabel = computed(() => {
  const n = navByPath(route.path)
  return (n && navTitle(n)) || (route.meta && route.meta.titleKey && T(route.meta.titleKey)) || t('app.brand')
})
const themeLabel = computed(() => (theme.value === 'light' ? t('app.darkMode') : t('app.lightMode')))
const themeIcon = computed(() => (theme.value === 'light' ? 'bi-moon-stars' : 'bi-sun'))

async function loadRecent() {
  try { recent.value = (await getHistory()).slice(0, 5) } catch { recent.value = [] }
}

function resetContentState() {
  const el = document.querySelector('.content')
  if (!el) return
  if (el.dataset.pane) delete el.dataset.pane
}
watch(() => route.fullPath, () => {
  closeOverlays()
  resetContentState()
  document.body.dataset.skeleton = route.meta?.skeleton || ''
  loadRecent()
}, { immediate: true })

function onGlobalKey(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    openPalette()
  } else if (e.key === 'Escape') {
    if (langMenu.value || taskCenterOpen.value) {
      closeOverlays()
      lastFocus.value?.focus?.()
    }
  }
}
function onDocClick(e) {
  if (!e.target.closest('.lang-wrap')) langMenu.value = false
  const a = e.target.closest && e.target.closest('a[href]')
  if (a && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
    const href = a.getAttribute('href')
    if (!href || href.startsWith('#') || /^(https?:)?\/\//.test(href) || a.target === '_blank' || a.hasAttribute('download')) return
    e.preventDefault()
    window.open(href, '_blank', 'noopener,noreferrer')
  }
}
let ctxRO = null
const measureCtxbar = () => {
  const bar = document.querySelector('.ctxbar')
  if (!bar) return
  document.documentElement.style.setProperty('--ctxbar-h', `${Math.round(bar.getBoundingClientRect().height)}px`)
}
onMounted(() => {
  window.addEventListener('keydown', onGlobalKey)
  document.addEventListener('click', onDocClick)
  loadRecent()
  measureCtxbar()
  const bar = document.querySelector('.ctxbar')
  if (bar && typeof ResizeObserver !== 'undefined') { ctxRO = new ResizeObserver(measureCtxbar); ctxRO.observe(bar) }
  window.addEventListener('resize', measureCtxbar)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onGlobalKey)
  document.removeEventListener('click', onDocClick)
  ctxRO?.disconnect?.()
  window.removeEventListener('resize', measureCtxbar)
})
</script>

<template>
  <div class="app" :class="{ 'is-leaf': isLeafTool, 'is-flush': route.meta?.flush, 'is-reader': isReader }">
    <a class="skip-link" href="#main">{{ T('ui.common.skipMain') }}</a>
    <div class="main-col">
      <header class="ctxbar">
        <div class="ctx-left">
          <RouterLink v-if="isHome" to="/" class="ctx-brand" :title="t('app.brand')">
            <span class="ctx-mark">LF</span><span class="ctx-word">Local<b>Forge</b></span>
          </RouterLink>
          <template v-else>
            <button class="icon-btn ctx-back" type="button" @click="goBack"
              :title="shellText('back')" :aria-label="shellText('back')">
              <i class="bi bi-arrow-left"></i>
            </button>
            <div class="crumbs">
              <span v-if="currentSpace" class="crumb">{{ spaceTitle(currentSpace) }}</span>
              <span v-if="currentSpace" class="crumb-sep">/</span>
              <span class="crumb-title" :title="pageLabel">{{ pageLabel }}</span>
            </div>
          </template>
        </div>

        <button class="shell-search" type="button" @click="openPalette"
          :title="shellText('search')" :aria-label="shellText('search')">
          <i class="bi bi-search"></i>
          <span>{{ shellText('searchShort') }}</span>
          <kbd>⌘K</kbd>
        </button>

        <div class="ctx-right">
          <div class="lang-wrap" data-testid="locale-wrap">
            <button class="icon-btn" type="button" data-testid="locale-toggle" @click="toggleLangMenu"
              :aria-expanded="langMenu" :title="T('ui.app.switchLang')" :aria-label="T('ui.app.switchLang')">
              <i class="bi bi-translate"></i>
            </button>
            <div v-if="langMenu" class="lang-menu" role="menu">
              <button v-for="l in availableLocales" :key="l" type="button" class="lang-item"
                :class="{ active: l === locale }" role="menuitem" @click="pickLocale(l)">
                <i class="bi" :class="l === locale ? 'bi-check-circle-fill' : 'bi-circle'"></i>
                {{ LOCALE_NAMES[l] }}
              </button>
            </div>
          </div>
          <button class="icon-btn" type="button" data-testid="theme-toggle" @click="onToggleTheme"
            :aria-label="themeLabel" :title="themeLabel">
            <i class="bi" :class="themeIcon"></i>
          </button>
          <TaskCenter v-model:open="taskCenterOpen" />
          <!-- PRO 入口 -->
        </div>
      </header>

      <main id="main" tabindex="-1" class="content" :class="['sk-' + (route.meta?.skeleton || 'A'), { 'content--flush': route.meta?.flush }]">
        <RouterView />
      </main>

      <footer v-if="!isReader" class="footer">
        <nav class="foot-nav">
          <RouterLink to="/about">{{ t('nav.about') }}</RouterLink>
          <RouterLink to="/privacy">{{ t('nav.privacy') }}</RouterLink>
          <RouterLink to="/terms">{{ t('nav.terms') }}</RouterLink>
          <RouterLink to="/me#offline">{{ shellText('offlineCores') }}</RouterLink>
          <RouterLink to="/me">{{ shellText('feedback') }}</RouterLink>
          <a href="https://github.com/javaeer/local-forge" target="_blank" rel="noopener">GitHub</a>
          <a href="mailto:service@yunlou.net.cn">service@yunlou.net.cn</a>
        </nav>
        <div>{{ t('footer.note') }}</div>
      </footer>
    </div>

    <nav v-if="!isLeafTool" class="tabbar" :aria-label="shellText('spaceNav')">
      <template v-for="item in TAB_ITEMS" :key="item.id">
        <button v-if="item.id === 'search'" type="button" class="tab" data-testid="tabbar-search"
          @click="openPalette" :aria-label="T(item.titleKey)">
          <i class="bi" :class="item.icon"></i>
          <span>{{ T(item.titleKey) }}</span>
        </button>
        <button v-else-if="item.id === 'taskcenter'" type="button" class="tab" data-testid="tabbar-taskcenter"
          :class="{ active: taskCenterOpen }" @click="openTaskCenter" :aria-label="T(item.titleKey)">
          <i class="bi" :class="item.icon"></i>
          <span>{{ T(item.titleKey) }}</span>
          <span v-if="activeCount" class="tab-count" data-testid="tabbar-taskcenter-count">{{ activeCount }}</span>
        </button>
        <RouterLink v-else :to="item.path" class="tab"
          :class="{ active: activeTab === item.id }" :aria-current="activeTab === item.id ? 'page' : undefined">
          <i class="bi" :class="item.icon"></i>
          <span>{{ T(item.titleKey) }}</span>
        </RouterLink>
      </template>
    </nav>

    <CommandPalette v-model:open="paletteOpen" />
    <ToastHost />
    <ConfirmHost />
  </div>
</template>

<style scoped>
.skip-link {
  position: absolute; left: 8px; top: -60px; z-index: 120; padding: 8px 14px;
  border-radius: 8px; background: var(--panel-solid); color: var(--accent);
  border: 1px solid var(--line-strong); text-decoration: none; font-size: 13px;
}
.skip-link:focus { top: 8px; }
.app { display: flex; flex-direction: row; min-height: 100%; }
.app.is-flush { height: 100vh; height: 100dvh; overflow: hidden; }
.app.is-flush .main-col { height: 100%; min-height: 0; overflow: hidden; }
.app.is-flush .content--flush { flex: 1; min-height: 0; overflow: hidden; }
.app.is-flush .footer { display: none; }

.main-col { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.ctxbar {
  display: flex; align-items: center; justify-content: space-between; gap: 14px;
  min-height: 58px; padding: 0 20px;
  border-bottom: 1px solid var(--line); background: var(--panel-solid);
  position: sticky; top: 0; z-index: 45;
}
.ctx-left { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }
.ctx-brand {
  display: inline-flex; align-items: center; gap: 9px; flex: none;
  text-decoration: none; color: var(--txt); font-size: 16px; font-weight: 800; letter-spacing: .3px;
  white-space: nowrap;
}
.ctx-mark {
  width: 30px; height: 30px; border-radius: 9px; background: var(--grad); color: var(--btn-fg);
  display: grid; place-items: center; font-weight: 900; font-size: 13px;
}
.ctx-brand b { color: var(--accent-ink); }
.ctx-word { white-space: nowrap; }
.icon-btn {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 38px; height: 38px; border-radius: 9px; cursor: pointer; font-size: 17px;
  border: 1px solid var(--line); background: var(--panel-2); color: var(--muted); transition: .15s;
}
.icon-btn:hover { border-color: var(--line-strong); color: var(--txt); }
.icon-btn:focus-visible, .lang-item:focus-visible, .shell-search:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.crumbs { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 14px; }
.crumb { color: var(--muted); white-space: nowrap; }
.crumb-sep { color: var(--faint); }
.crumb-title { color: var(--txt); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.shell-search {
  flex: 1; max-width: 560px; margin: 0 auto; display: flex; align-items: center; gap: 8px;
  height: 38px; padding: 0 12px; border: 1px solid var(--line-strong); border-radius: 999px;
  background: var(--panel-2); color: var(--muted); cursor: pointer; font-size: 13px; text-align: left;
}
.shell-search:hover { border-color: var(--accent); color: var(--txt); }
.shell-search i { font-size: 16px; color: var(--accent); flex: none; }
.shell-search span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ctx-right { display: flex; align-items: center; gap: 6px; flex: none; }
.lang-wrap { position: relative; display: inline-flex; }
.lang-menu {
  position: absolute; top: calc(100% + 8px); right: 0; z-index: 60;
  min-width: 150px; padding: 6px; border-radius: 12px;
  background: var(--panel-solid); border: 1px solid var(--line-strong);
  box-shadow: var(--shadow); display: flex; flex-direction: column; gap: 2px;
}
.lang-item {
  display: flex; align-items: center; gap: 9px; width: 100%; text-align: left;
  min-height: 40px; padding: 8px 10px; border-radius: 8px; border: none; background: transparent;
  cursor: pointer; color: var(--txt); font-size: 13px;
}
.lang-item:hover { background: var(--bg-2); }
.lang-item.active { color: var(--accent); }
.lang-item i { font-size: 13px; color: var(--muted); }
kbd {
  font-family: var(--mono); font-size: 11px; padding: 1px 6px; border-radius: 5px;
  border: 1px solid var(--line-strong); background: var(--bg-2); color: var(--muted);
}

.foot-nav { display: flex; gap: 16px; justify-content: center; margin-bottom: 8px; flex-wrap: wrap; }
.foot-nav a { color: var(--accent); text-decoration: none; font-size: 13px; }
.foot-nav a:hover { text-decoration: underline; }

.tabbar { display: none; }
@media (max-width: 599px) {
  .ctxbar { min-height: 52px; padding: 0 10px; gap: 7px; }
  .ctx-left { flex: 0 1 auto; }
  .ctx-word { display: none; }
  .shell-search { display: none; }
  .ctx-right > .lang-wrap, .ctx-right > [data-testid="theme-toggle"], .ctx-right > .tc-wrap { display: none; }
  .crumb, .crumb-sep { display: none; }
  .icon-btn { width: 44px; height: 44px; }
  .tabbar {
    display: flex; justify-content: space-around; align-items: stretch;
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 45;
    background: var(--panel-solid); border-top: 1px solid var(--line);
    padding: 4px 2px calc(4px + env(safe-area-inset-bottom, 0px));
  }
  .tab {
    flex: 1; min-height: 56px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    border: none; background: transparent; color: var(--muted); text-decoration: none; font-size: 11px; cursor: pointer; font-family: inherit;
    position: relative;
  }
  .tab i { font-size: 20px; }
  .tab.active { color: var(--accent); }
  .tab-count {
    position: absolute; top: 6px; right: calc(50% - 20px); min-width: 16px; height: 16px; padding: 0 3px;
    display: grid; place-items: center; border-radius: 999px; font-size: 10px; font-weight: 800;
    color: rgb(255 255 255); background: var(--accent); border: 1px solid var(--panel-solid);
  }
  .content { padding-bottom: 84px; }
  .footer { padding-bottom: 84px; }
  .app.is-leaf .content, .app.is-leaf .footer { padding-bottom: 24px; }
}
@media (max-height: 500px) and (orientation: landscape) {
  .ctxbar { min-height: 44px; }
  .tabbar { display: none; }
  .content, .footer { padding-bottom: 20px; }
}
</style>
