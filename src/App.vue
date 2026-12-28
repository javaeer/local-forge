<script setup>
import { ref, computed, provide, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import {
  SPACES, CATEGORIES, spaceOfRoute, categoryOfRoute, categoriesOfSpace, toolsOfSpace,
  NAV, navByPath, navTitle, navShort, groupLabel, TAB_ITEMS, activeTabOf, spaceTitle, shellText,
} from './lib/nav.js'
import { currentTheme, toggleTheme } from './lib/theme.js'
import { recordUsage, getHistory } from './lib/history.js'
import { setDownloadHook } from './utils.js'
import { typeOfName } from './lib/filetype.js'
import { locale, t, setLocale, initLocale, availableLocales, LOCALE_NAMES, LOCALE_SHORT } from './lib/i18n.js'
import { T } from './lib/i18n.dev.js'
import { APP_COMMANDS_KEY } from './lib/app-commands.js'
import CommandPalette from './components/CommandPalette.vue'
import ToastHost from './components/ToastHost.vue'
import ConfirmHost from './components/ConfirmHost.vue'
import { initPrefs } from './lib/reader-prefs.js'
import TaskCenter from './components/TaskCenter.vue'

initLocale()
initPrefs()

const UI_PREFS_KEY = 'lf-ui-prefs-v1'
function loadUiPrefs() {
  try { return JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}') || {} } catch { return {} }
}
const _uiPrefs = loadUiPrefs()
function saveUiPrefs() {
  try { localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ sidebarCollapsed: sidebarCollapsed.value, expandedSpaces: expandedSpaces.value })) } catch { /* ignore */ }
}

const route = useRoute()
const router = useRouter()
const sidebarCollapsed = ref(!!_uiPrefs.sidebarCollapsed)          // 默认展开带文字；折叠是专注当前任务的临时态
const expandedSpaces = ref(Array.isArray(_uiPrefs.expandedSpaces) && _uiPrefs.expandedSpaces.length ? _uiPrefs.expandedSpaces : ['files'])
const paletteOpen = ref(false)
const moreOpen = ref(false)
const langMenu = ref(false)
const theme = ref(currentTheme())
const recent = ref([])
const lastFocus = ref(null)

function openPalette() { closeOverlays(); paletteOpen.value = true }
function closeOverlays() {
  paletteOpen.value = false
  moreOpen.value = false
  langMenu.value = false
}
function toggleCollapsed() { sidebarCollapsed.value = !sidebarCollapsed.value; saveUiPrefs() }
function onToggleTheme() { theme.value = toggleTheme() }
function pickLocale(l) { setLocale(l); langMenu.value = false; moreOpen.value = false }
function toggleLangMenu() { langMenu.value = !langMenu.value }
function onSpaceToggle(id) {
  if (sidebarCollapsed.value) {
    router.push('/spaces/' + id)
    return
  }
  expandedSpaces.value = expandedSpaces.value.includes(id)
    ? expandedSpaces.value.filter((x) => x !== id)
    : [...expandedSpaces.value, id]
  saveUiPrefs()
}
function onNavClick(e, path) {
  if (e.metaKey || e.ctrlKey) {
    e.preventDefault()
    window.open(path, '_blank', 'noopener,noreferrer')
  }
}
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
const isLeafTool = computed(() =>
  activeTab.value !== 'home' && activeTab.value !== 'me' && !route.path.startsWith('/spaces/'))
const pageLabel = computed(() => {
  const n = navByPath(route.path)
  return (n && navTitle(n)) || (route.meta && route.meta.titleKey && T(route.meta.titleKey)) || t('app.brand')
})
const themeLabel = computed(() => (theme.value === 'light' ? t('app.darkMode') : t('app.lightMode')))
const themeIcon = computed(() => (theme.value === 'light' ? 'bi-moon-stars' : 'bi-sun'))
const localeLabel = computed(() => LOCALE_SHORT[locale.value] || 'EN')
const toolsOfCategory = (id) => (CATEGORIES.find((c) => c.id === id)?.routes || []).map(navByPath).filter(Boolean)
const recentItems = computed(() => recent.value.slice(0, 5))
const recentBase = (r) => String((r && (r.path || r.route)) || '').split('?')[0]
const recentTool = (r) => navTitle(navByPath(recentBase(r))) || recentBase(r)
const recentIcon = (r) => (navByPath(recentBase(r)) || {}).icon || 'bi-clock-history'

async function loadRecent() {
  try { recent.value = (await getHistory()).slice(0, 5) } catch { recent.value = [] }
}

// 路由切换清掉上一页写在 <main> 上的临时态（如 B 骨架的分栏 Tab），否则 data-pane 会把下一页停在空白分栏。
// 阅读偏好（字号/行高/主题/字体）现在存根级与 localStorage，跨路由保留，不再在此清理。
function resetContentState() {
  const el = document.querySelector('.content')
  if (!el) return
  if (el.dataset.pane) delete el.dataset.pane
}
watch(() => route.fullPath, () => {
  closeOverlays()
  resetContentState()
  const sp = spaceOfRoute(route.path)
  if (sp && !expandedSpaces.value.includes(sp)) { expandedSpaces.value = [...expandedSpaces.value, sp]; saveUiPrefs() }
  document.body.dataset.skeleton = route.meta?.skeleton || ''
  loadRecent()
}, { immediate: true })

function onGlobalKey(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    openPalette()
  } else if (e.key === '[' && !e.ctrlKey && !e.metaKey && !e.altKey &&
    !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) {
    sidebarCollapsed.value = !sidebarCollapsed.value
    saveUiPrefs()
  } else if (e.key === 'Escape') {
    if (moreOpen.value || langMenu.value) {
      closeOverlays()
      lastFocus.value?.focus?.()
    }
  }
}
function onDocClick(e) {
  if (!e.target.closest('.lang-wrap')) langMenu.value = false
}
function openMore() {
  lastFocus.value = document.activeElement
  closeOverlays()
  moreOpen.value = true
  nextTick(() => document.querySelector('.more-sheet [data-close]')?.focus())
}
let ctxRO = null
onMounted(() => {
  window.addEventListener('keydown', onGlobalKey)
  document.addEventListener('click', onDocClick)
  loadRecent()
  const bar = document.querySelector('.ctxbar')
  const measure = () => {
    if (!bar) return
    document.documentElement.style.setProperty('--ctxbar-h', `${Math.round(bar.getBoundingClientRect().height)}px`)
  }
  measure()
  if (bar && typeof ResizeObserver !== 'undefined') { ctxRO = new ResizeObserver(measure); ctxRO.observe(bar) }
  window.addEventListener('resize', measure)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onGlobalKey)
  document.removeEventListener('click', onDocClick)
  ctxRO?.disconnect?.()
})
</script>

<template>
  <div class="app" :class="{ 'sidebar-collapsed': sidebarCollapsed, 'is-leaf': isLeafTool, 'is-flush': route.meta?.flush, 'is-reader': isReader }">
    <a class="skip-link" href="#main">{{ T('ui.common.skipMain') }}</a>
    <!-- ============ 唯一桌面外壳：可折叠侧栏 ============ -->
    <aside class="sidebar" :class="{ collapsed: sidebarCollapsed }" :aria-label="shellText('spaceNav')">
      <div class="sb-head">
        <RouterLink to="/" class="brand" :title="t('app.brand')">
          <i class="bi bi-box-seam"></i>
          <span class="sb-text">Local<b>Forge</b></span>
        </RouterLink>
        <button class="sb-collapse" type="button" data-testid="sidebar-collapse" @click="toggleCollapsed"
          :title="sidebarCollapsed ? shellText('expandSidebar') : shellText('collapseSidebar')"
          :aria-label="sidebarCollapsed ? shellText('expandSidebar') : shellText('collapseSidebar')"
          :aria-expanded="!sidebarCollapsed">
          <i class="bi" :class="sidebarCollapsed ? 'bi-layout-sidebar' : 'bi-layout-sidebar-inset'"></i>
        </button>
      </div>

      <button class="sb-search" type="button" data-testid="shell-search" @click="openPalette"
        :title="shellText('search')" :aria-label="shellText('search')">
        <i class="bi bi-search"></i>
        <span class="sb-text">{{ shellText('search') }}</span>
        <kbd class="sb-text">⌘K</kbd>
      </button>


      <nav class="sb-nav">
        <!-- 首页是一级入口：与三个空间同级，不再挂在「工坊 → 常用」下 -->
        <RouterLink to="/" class="sb-home" :class="{ active: isHome }"
          @click="onNavClick($event, '/')" :title="shellText('home')">
          <i class="bi bi-house"></i>
          <span class="sb-text">{{ shellText('home') }}</span>
        </RouterLink>
        <div v-for="sp in SPACES" :key="sp.id" class="sb-space">
          <button class="sb-space-btn" type="button" :data-space="sp.id"
            :class="{ active: activeTab === sp.id, open: expandedSpaces.includes(sp.id) }"
            @click="onSpaceToggle(sp.id)" :title="spaceTitle(sp.id)"
            :aria-expanded="expandedSpaces.includes(sp.id)">
            <i class="bi" :class="sp.icon"></i>
            <span class="sb-text">{{ spaceTitle(sp.id) }}</span>
            <i class="bi bi-chevron-down sb-text sb-caret"></i>
          </button>
          <div v-if="!sidebarCollapsed && expandedSpaces.includes(sp.id)" class="sb-space-body">
            <template v-for="c in categoriesOfSpace(sp.id)" :key="c.id">
              <div v-if="toolsOfCategory(c.id).length" class="sb-group">{{ groupLabel(c.id) }}</div>
              <RouterLink
                v-for="n in toolsOfCategory(c.id)" :key="n.path" :to="n.path"
                class="sb-link" :class="{ active: route.path === n.path }"
                @click="onNavClick($event, n.path)" :title="navTitle(n)"
              >
                <i class="bi" :class="n.icon"></i>
                <span class="sb-text">{{ navTitle(n) }}</span>
              </RouterLink>
            </template>
          </div>
        </div>

        <div v-if="!sidebarCollapsed && recentItems.length" class="sb-recent">
          <div class="sb-group">{{ shellText('recent') }}</div>
          <RouterLink v-for="r in recentItems" :key="(r.id || r.path) + r.t"
            :to="r.path || r.route" class="sb-link" :title="recentTool(r) + (r.name ? ' · ' + r.name : '')">
            <i class="bi" :class="recentIcon(r)"></i>
            <span class="sb-text sb-recent-text">
              <span class="sb-recent-tool">{{ recentTool(r) }}</span>
              <small v-if="r.name" class="sb-recent-name">{{ r.name }}</small>
            </span>
          </RouterLink>
        </div>
      </nav>

      <div class="sb-foot">
        <div class="lang-wrap">
          <button class="sb-theme" type="button" data-testid="locale-toggle" @click="toggleLangMenu" :aria-expanded="langMenu"
            :title="T('ui.app.switchLang')" :aria-label="T('ui.app.switchLang')">
            <i class="bi bi-translate"></i>
            <span class="sb-text">{{ LOCALE_NAMES[locale] }}</span>
          </button>
          <div v-if="langMenu" class="lang-menu up" role="menu">
            <button v-for="l in availableLocales" :key="l" type="button" class="lang-item"
              :class="{ active: l === locale }" role="menuitem" @click="pickLocale(l)">
              <i class="bi" :class="l === locale ? 'bi-check-circle-fill' : 'bi-circle'"></i>
              {{ LOCALE_NAMES[l] }}
            </button>
          </div>
        </div>
        <button class="sb-theme" type="button" data-testid="theme-toggle" @click="onToggleTheme" :aria-label="themeLabel" :title="themeLabel">
          <i class="bi" :class="themeIcon"></i>
          <span class="sb-text">{{ themeLabel }}</span>
        </button>
        <RouterLink to="/me#offline" class="sb-theme" :title="shellText('offlineCores')" data-testid="sb-offline">
          <i class="bi bi-cloud-download"></i>
          <span class="sb-text">{{ shellText('offlineCores') }}</span>
        </RouterLink>
        <RouterLink to="/about" class="sb-theme" :title="shellText('about')">
          <i class="bi bi-info-circle"></i>
          <span class="sb-text">{{ shellText('about') }}</span>
        </RouterLink>
      </div>
    </aside>

    <!-- ============ 主列 + 极简上下文顶栏 ============ -->
    <div class="main-col">
      <header class="ctxbar">
        <div class="ctx-left">
          <RouterLink v-if="isHome" to="/" class="ctx-brand" :title="t('app.brand')">LF</RouterLink>
          <button v-else class="icon-btn ctx-back" type="button" @click="goBack"
            :title="shellText('back')" :aria-label="shellText('back')">
            <i class="bi bi-arrow-left"></i>
          </button>
          <div class="crumbs">
            <span v-if="currentSpace" class="crumb">{{ spaceTitle(currentSpace) }}</span>
            <span v-if="currentSpace" class="crumb-sep">/</span>
            <span class="crumb-title" :title="pageLabel">{{ pageLabel }}</span>
          </div>
        </div>
        <div class="ctx-right">
          <button class="icon-btn ctx-search" type="button" data-testid="mobile-search"
            @click="openPalette" :title="shellText('search')" :aria-label="shellText('search')">
            <i class="bi bi-search"></i>
          </button>
          <TaskCenter />
          <button class="icon-btn ctx-more" type="button" data-testid="more-toggle"
            @click="openMore" :title="shellText('more')" :aria-label="shellText('more')"
            :aria-expanded="moreOpen">
            <i class="bi bi-three-dots"></i>
          </button>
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
          <a href="https://github.com/javaeer/local-forge" target="_blank" rel="noopener">GitHub</a>
          <a href="mailto:service@yunlou.net.cn">service@yunlou.net.cn</a>
        </nav>
        <div>{{ t('footer.note') }}</div>
      </footer>
    </div>

    <!-- ============ 移动空间底栏（仅一级页，工具内页让位给吸底主操作栏） ============ -->
    <nav v-if="!isLeafTool" class="tabbar" :aria-label="shellText('spaceNav')">
      <RouterLink v-for="item in TAB_ITEMS" :key="item.id" :to="item.path" class="tab"
        :class="{ active: activeTab === item.id }" :aria-current="activeTab === item.id ? 'page' : undefined">
        <i class="bi" :class="item.icon"></i>
        <span>{{ T(item.titleKey) }}</span>
      </RouterLink>
    </nav>

    <!-- ============ 更多 / 设置抽屉（移动端主入口，桌面亦可） ============ -->
    <Teleport to="body">
      <div v-if="moreOpen" class="sheet-scrim" @click.self="closeOverlays(); lastFocus?.focus?.()">
        <div class="more-sheet" role="dialog" :aria-label="shellText('moreTitle')" aria-modal="true">
          <div class="sheet-head">
            <h2>{{ shellText('moreTitle') }}</h2>
            <button type="button" data-close @click="closeOverlays(); lastFocus?.focus?.()"
              :aria-label="shellText('closeMenu')"><i class="bi bi-x-lg"></i></button>
          </div>
          <button type="button" class="sheet-item" @click="openPalette">
            <i class="bi bi-search"></i><span>{{ shellText('search') }}</span>
          </button>
          <RouterLink to="/me" class="sheet-item" @click="closeOverlays">
            <i class="bi bi-person"></i><span>{{ shellText('me') }}</span>
          </RouterLink>
          <RouterLink to="/me#offline" class="sheet-item" @click="closeOverlays">
            <i class="bi bi-cloud-download"></i><span>{{ shellText('offlineCores') }}</span>
          </RouterLink>
          <button type="button" class="sheet-item" @click="onToggleTheme">
            <i class="bi" :class="themeIcon"></i><span>{{ themeLabel }}</span>
          </button>
          <div class="sheet-langs">
            <button v-for="l in availableLocales" :key="l" type="button"
              :class="{ active: l === locale }" @click="pickLocale(l)">{{ LOCALE_NAMES[l] }}</button>
          </div>
          <RouterLink to="/about" class="sheet-item" @click="closeOverlays">
            <i class="bi bi-info-circle"></i><span>{{ shellText('about') }}</span>
          </RouterLink>
          <RouterLink to="/privacy" class="sheet-item" @click="closeOverlays">
            <i class="bi bi-shield-lock"></i><span>{{ shellText('privacy') }}</span>
          </RouterLink>
        </div>
      </div>
    </Teleport>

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
/* 骨架 B 铺满页：锁一屏高、隐藏页脚，内部面板各自滚动，不再出现页面级双滚动条 */
.app.is-flush { height: 100vh; height: 100dvh; overflow: hidden; }
.app.is-flush .main-col { height: 100%; min-height: 0; overflow: hidden; }
.app.is-flush .content--flush { flex: 1; min-height: 0; overflow: hidden; }
.app.is-flush .footer { display: none; }
.ctx-brand {
  display: none; align-items: center; justify-content: center; flex: none;
  width: 44px; height: 44px; border-radius: 10px; text-decoration: none;
  font-size: 16px; font-weight: 800; letter-spacing: -.5px;
  color: var(--btn-fg); background: var(--btn-bg);
}
.locale-label { font-size: 12px; font-weight: 700; }

/* ---------- 品牌 ---------- */
.brand { display: flex; align-items: center; gap: 9px; font-size: 18px; font-weight: 700; color: var(--txt); text-decoration: none; letter-spacing: .3px; }
.brand i { color: var(--accent); font-size: 20px; }
.brand b { color: var(--txt); font-weight: 800; }

/* ---------- 侧栏：220px 默认展开带文字 / 64px 折叠只留 3 空间 + 搜索 ---------- */
.sidebar {
  width: 220px; flex: none;
  position: sticky; top: 0; align-self: flex-start;
  height: 100vh; display: flex; flex-direction: column;
  background: var(--panel-solid);
  border-right: 1px solid var(--line);
  z-index: 40;
}
.sidebar.collapsed { width: 64px; }
.sidebar.collapsed .sb-text { display: none; }
.sidebar.collapsed .sb-collapse,
.sidebar.collapsed .sb-search,
.sidebar.collapsed .sb-space-btn { justify-content: center; padding-left: 0; padding-right: 0; }
.sidebar.collapsed .lang-wrap { width: 44px; }
.sidebar.collapsed .sb-foot > .sb-theme { justify-content: center; padding: 0; width: 44px; }

.sb-head { display: flex; align-items: center; gap: 4px; padding: 12px 10px 8px; min-height: 56px; }
.sb-head .brand { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; }
/* 折叠按钮只留图标：带「收起侧栏」文字会占掉约 90px，把 18px 字标挤断成「Loc」 */
.sb-collapse {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 44px; height: 44px; padding: 0; border-radius: 8px; border: 1px solid var(--line);
  background: transparent; color: var(--muted); cursor: pointer; font-size: 15px;
}
.sb-collapse:hover { color: var(--txt); border-color: var(--line-strong); }
/* 折叠态内容区只有 44px：品牌与折叠按钮纵向堆叠，避免横向挤压溢出 64px 侧栏 */
.sidebar.collapsed .sb-head { flex-direction: column; align-items: center; gap: 6px; padding: 10px 10px 8px; }
.sidebar.collapsed .sb-head .brand { flex: none; width: 44px; height: 44px; justify-content: center; gap: 0; }
.sidebar.collapsed .sb-head .brand i { font-size: 20px; }

.sb-search {
  display: flex; align-items: center; gap: 8px; flex: none;
  margin: 4px 10px 10px; padding: 0 11px; min-height: 44px; cursor: pointer;
  border: 1px solid var(--line-strong); border-radius: 8px; background: var(--bg-2);
  color: var(--muted); font-size: 14px; transition: .15s; white-space: nowrap;
}
.sidebar.collapsed .sb-search { margin: 4px 10px 10px; width: 44px; }
.sb-search:hover { border-color: var(--accent); color: var(--txt); }
.sb-search i { font-size: 16px; flex: none; }
.sb-search kbd { margin-left: auto; }

.sb-nav { flex: 1; overflow: auto; padding: 4px 8px 12px; display: flex; flex-direction: column; gap: 3px; }
/* 一级首页入口：与三个空间同级（同 44px 热区 / 同激活竖条） */
.sb-home {
  display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 10px;
  border-radius: 8px; color: var(--txt); text-decoration: none; font-size: 14px; font-weight: 600;
  white-space: nowrap; position: relative; transition: .15s;
}
.sb-home:hover, .sb-home.active { background: var(--bg-2); }
.sb-home.active::before {
  content: ""; position: absolute; left: 0; top: 10px; bottom: 10px; width: 3px;
  border-radius: 0 3px 3px 0; background: var(--accent);
}
.sb-home i { font-size: 17px; width: 20px; text-align: center; flex: none; color: var(--accent); }
.sidebar.collapsed .sb-home { justify-content: center; padding-left: 0; padding-right: 0; }
.sb-space { display: flex; flex-direction: column; }
.sb-space-btn {
  display: flex; align-items: center; gap: 10px; width: 100%; min-height: 44px;
  padding: 0 10px; border: none; border-radius: 8px; background: transparent;
  color: var(--muted); cursor: pointer; font-size: 14px; font-weight: 600;
  text-align: left; position: relative; transition: .15s; white-space: nowrap;
}
.sb-space-btn:hover { background: var(--bg-2); color: var(--txt); }
.sb-space-btn.active { color: var(--txt); background: var(--bg-2); }
.sb-space-btn.active::before {
  content: ""; position: absolute; left: 0; top: 10px; bottom: 10px; width: 3px;
  border-radius: 0 3px 3px 0; background: var(--accent);
}
.sb-space-btn i:first-child { font-size: 17px; width: 20px; text-align: center; flex: none; color: var(--accent); }
.sb-space-btn .sb-caret { margin-left: auto; font-size: 12px; color: var(--faint); transition: .15s; }
.sb-space-btn:not(.open) .sb-caret { transform: rotate(-90deg); }
.sb-space-body { display: flex; flex-direction: column; padding: 2px 0 6px 8px; border-left: 1px solid var(--line); margin-left: 18px; }
.sb-group { font-size: 12px; color: var(--faint); letter-spacing: .4px; padding: 10px 8px 4px; white-space: nowrap; }
.sb-link {
  display: flex; align-items: center; gap: 9px; min-height: 40px; padding: 6px 9px; border-radius: 8px;
  color: var(--muted); text-decoration: none; font-size: 13.5px; transition: .15s; white-space: nowrap;
}
.sb-link i { font-size: 15px; width: 18px; text-align: center; flex: none; }
.sb-link:hover { background: var(--bg-2); color: var(--txt); }
.sb-link.active { background: var(--bg-2); color: var(--accent); font-weight: 600; }
.sb-recent { margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--line); }
.sb-recent-text { display: flex; flex-direction: column; min-width: 0; line-height: 1.3; }
.sb-recent-tool { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sb-recent-name { color: var(--faint); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.sb-foot { padding: 8px 10px; border-top: 1px solid var(--line); display: flex; flex-direction: column; gap: 6px; }
.sb-theme {
  display: flex; align-items: center; gap: 8px; cursor: pointer; white-space: nowrap;
  min-height: 44px; padding: 0 10px; border-radius: 8px; font-size: 13.5px;
  border: 1px solid var(--line); background: transparent; color: var(--muted);
  text-decoration: none; transition: .15s;
}
.sb-theme:hover { border-color: var(--line-strong); color: var(--txt); }
.sb-theme i { font-size: 15px; flex: none; }
.lang-wrap { position: relative; display: inline-flex; }
.lang-menu {
  position: absolute; top: calc(100% + 8px); right: 0; z-index: 60;
  min-width: 150px; padding: 6px; border-radius: 12px;
  background: var(--panel-solid); border: 1px solid var(--line-strong);
  box-shadow: var(--shadow); display: flex; flex-direction: column; gap: 2px;
}
.lang-menu.up { top: auto; bottom: calc(100% + 8px); right: auto; left: 0; }
.lang-item {
  display: flex; align-items: center; gap: 9px; width: 100%; text-align: left;
  min-height: 40px; padding: 8px 10px; border-radius: 8px; border: none; background: transparent;
  cursor: pointer; color: var(--txt); font-size: 13px;
}
.lang-item:hover { background: var(--bg-2); }
.lang-item.active { color: var(--accent); }
.lang-item i { font-size: 13px; color: var(--muted); }

/* ---------- 主列 + 上下文顶栏 ---------- */
.main-col { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.ctxbar {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  min-height: 52px; padding: 0 16px;
  border-bottom: 1px solid var(--line); background: var(--panel-solid);
  position: sticky; top: 0; z-index: 45;
}
.ctx-left, .ctx-right { display: flex; align-items: center; gap: 6px; min-width: 0; }
.ctx-left { flex: 1; }
.ctx-right { flex: none; }
.crumbs { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 14px; }
.crumb { color: var(--muted); white-space: nowrap; }
.crumb-sep { color: var(--faint); }
.crumb-title { color: var(--txt); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.icon-btn {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 44px; height: 44px; border-radius: 8px; cursor: pointer; font-size: 17px;
  border: 1px solid transparent; background: transparent; color: var(--muted); transition: .15s;
}
.icon-btn:hover { border-color: var(--line); color: var(--txt); background: var(--bg-2); }
.icon-btn:focus-visible, .sb-collapse:focus-visible, .sb-space-btn:focus-visible, .sb-theme:focus-visible {
  outline: 2px solid var(--accent); outline-offset: 2px;
}
.ctx-search, .ctx-more { display: none; }

.foot-nav { display: flex; gap: 16px; justify-content: center; margin-bottom: 8px; flex-wrap: wrap; }
.foot-nav a { color: var(--accent); text-decoration: none; font-size: 13px; }
.foot-nav a:hover { text-decoration: underline; }
kbd {
  font-family: var(--mono); font-size: 11px; padding: 1px 6px; border-radius: 5px;
  border: 1px solid var(--line-strong); background: var(--bg-2); color: var(--muted);
}

/* ---------- 更多抽屉 ---------- */
.sheet-scrim {
  position: fixed; inset: 0; z-index: 75; display: flex; align-items: flex-end; justify-content: center;
  background: rgba(0, 0, 0, .5);
}
.more-sheet {
  width: min(100%, 460px); max-height: 85vh; overflow: auto;
  padding: 16px 16px calc(20px + env(safe-area-inset-bottom, 0px));
  border-radius: 16px 16px 0 0; background: var(--panel-solid);
  border: 1px solid var(--line-strong); border-top-width: 2px;
}
.sheet-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.sheet-head h2 { font-size: 16px; margin: 0; }
.sheet-head button { width: 44px; height: 44px; border: none; background: transparent; color: var(--muted); cursor: pointer; }
.sheet-item {
  display: flex; align-items: center; gap: 12px; width: 100%; min-height: 48px;
  padding: 0 12px; border: 1px solid var(--line); border-radius: 8px; margin: 6px 0;
  background: var(--bg-2); color: var(--txt); text-decoration: none; font-size: 15px; cursor: pointer; text-align: left;
}
.sheet-item i { color: var(--accent); font-size: 17px; width: 20px; text-align: center; }
.sheet-langs { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
.sheet-langs button {
  min-height: 44px; padding: 0 12px; border-radius: 8px; cursor: pointer;
  border: 1px solid var(--line); background: var(--bg-2); color: var(--muted); font-size: 13px;
}
.sheet-langs button.active { border-color: var(--accent); color: var(--accent); }

/* ---------- 移动空间底栏 ---------- */
.tabbar { display: none; }

/* ============ 断点：600 / 900 / 1200 ============ */
@media (min-width: 600px) and (max-width: 899px) {
  .sidebar { width: 200px; }
  .sidebar.collapsed { width: 64px; }
  .brand { font-size: 16px; gap: 7px; }
  .brand i { font-size: 18px; }
  .sb-space-btn { font-size: 13px; }
  .sb-group { display: none; }
}
@media (max-width: 599px) {
  .sidebar { display: none; }
  .ctx-brand { display: inline-flex; }
  .ctxbar { min-height: 52px; padding: 0 6px 0 4px; padding-left: max(4px, env(safe-area-inset-left, 0px)); padding-right: max(6px, env(safe-area-inset-right, 0px)); padding-top: env(safe-area-inset-top, 0px); }
  .ctx-search, .ctx-more { display: inline-flex; }
  .crumbs { font-size: 15px; }
  .crumb, .crumb-sep { display: none; }
  .tabbar {
    display: flex; justify-content: space-around; align-items: stretch;
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 45;
    background: var(--panel-solid); border-top: 1px solid var(--line);
    padding: 4px 2px calc(4px + env(safe-area-inset-bottom, 0px));
  }
  .tab {
    flex: 1; min-height: 56px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    border: none; background: transparent; color: var(--muted); text-decoration: none; font-size: 11px;
  }
  .tab i { font-size: 20px; }
  .tab.active { color: var(--accent); }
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
