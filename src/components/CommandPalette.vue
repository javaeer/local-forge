<script setup>
import { ref, computed, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { NAV_GROUPS, navTitle, navShort, groupLabel, spaceTitle, spaceOfRoute } from '../lib/nav.js'
import { searchTools, getByRoute } from '../lib/tool-registry.js'
import { t } from '../lib/i18n.js'

const props = defineProps({ open: { type: Boolean, default: false } })
const emit = defineEmits(['update:open'])
const router = useRouter()

const query = ref('')
const active = ref(0)
const inputEl = ref(null)
const isTouch = () => window.matchMedia && window.matchMedia('(pointer: coarse)').matches
const dialogEl = ref(null)
let lastFocus = null

// 检索源改为 Tool Registry；注入当前语言的标题/短名/分类名/空间名作为匹配文本。
const results = computed(() => searchTools(query.value, (r) => {
  const n = getByRoute(r.route)
  const sp = spaceOfRoute(r.route)
  return `${navTitle(n)} ${navShort(n)} ${groupLabel(r.group)}${sp ? ' ' + spaceTitle(sp) : ''}`
}))
const grouped = computed(() => {
  const map = {}
  for (const n of results.value) (map[n.group] = map[n.group] || []).push(n)
  return NAV_GROUPS.filter((g) => map[g]).map((g) => ({ group: g, items: map[g] }))
})
// 扁平列表用于键盘上下选择
const flat = computed(() => grouped.value.flatMap((g) => g.items))

watch(() => props.open, (v) => {
  if (v) {
    lastFocus = document.activeElement
    query.value = ''
    active.value = 0
    if (!isTouch()) nextTick(() => inputEl.value && inputEl.value.focus())
  } else if (lastFocus && typeof lastFocus.focus === 'function') {
    lastFocus.focus()
    lastFocus = null
  }
})
watch(results, () => { active.value = 0 })
watch(active, () => {
  nextTick(() => {
    const el = dialogEl.value && dialogEl.value.querySelector('.p-item.active')
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' })
  })
})

function close() { emit('update:open', false) }
// 模态焦点陷阱：Tab / Shift+Tab 只在对话框内循环，不聚焦到遮罩背后的页面元素
function onDialogKey(e) {
  if (e.key !== 'Tab' || !dialogEl.value) return
  const focusables = [...dialogEl.value.querySelectorAll('input, button:not([disabled])')]
  if (!focusables.length) return
  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
}
// newTab=true：同源新标签打开（多标签页并行，文件不出本机）；否则当前页跳转。
function go(n, newTab = false) {
  if (!n) return
  if (newTab) window.open(n.path, '_blank', 'noopener,noreferrer')
  else router.push(n.path)
  close()
}
function onKey(e) {
  if (e.key === 'ArrowDown') { e.preventDefault(); active.value = Math.min(active.value + 1, flat.value.length - 1) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); active.value = Math.max(active.value - 1, 0) }
  else if (e.key === 'Enter') {
    e.preventDefault()
    // ⌘/Ctrl+Enter 新标签打开；普通 Enter 当前页跳转。
    go(flat.value[active.value], e.metaKey || e.ctrlKey)
  }
  else if (e.key === 'Escape') { e.preventDefault(); close() }
}
function onInput() {
  // 输入时若高亮项超出结果范围则归零
  if (active.value >= flat.value.length) active.value = 0
}
</script>

<template>
  <transition name="palette">
    <div v-if="open" class="palette-scrim" @click.self="close" @keydown="onKey">
      <div ref="dialogEl" class="palette" role="dialog" :aria-label="t('app.search')" aria-modal="true" @keydown="onDialogKey">
        <div class="p-input">
          <i class="bi bi-search"></i>
          <input
            ref="inputEl"
            v-model="query"
            @input="onInput"
            @keydown.stop="onKey"
            type="text"
            :placeholder="t('app.searchPlaceholder')"
            :aria-label="t('app.search')"
          />
          <kbd class="p-esc">Esc</kbd>
        </div>
        <div class="p-list">
          <template v-for="g in grouped" :key="g.group">
            <div class="p-group">{{ groupLabel(g.group) }}</div>
            <div
              v-for="n in g.items"
              :key="n.path"
              class="p-item"
              :class="{ active: flat.indexOf(n) === active }"
              @mouseenter="active = flat.indexOf(n)"
            >
              <button type="button" class="p-main" @click="go(n)" @focus="active = flat.indexOf(n)">
                <i class="bi" :class="n.icon"></i>
                <span class="p-title">{{ navTitle(n) }}</span>
                <span class="p-path">{{ n.path }}</span>
              </button>
              <button
                type="button" class="p-new"
                :title="t('app.openNewTab')" :aria-label="t('app.openNewTab')"
                @click="go(n, true)"
              ><i class="bi bi-box-arrow-up-right"></i></button>
            </div>
          </template>
          <div v-if="!flat.length" class="p-empty">{{ t('app.noResults') }}</div>
        </div>
        <div class="p-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> {{ t('app.keySelect') }}</span>
          <span><kbd>↵</kbd> {{ t('app.keyOpen') }}</span>
          <span><kbd>⌘↵</kbd> {{ t('app.openNewTab') }}</span>
          <span><kbd>Esc</kbd> {{ t('app.keyClose') }}</span>
        </div>
      </div>
    </div>
  </transition>
</template>

<style scoped>
.palette-scrim {
  position: fixed; inset: 0; z-index: 70;
  background: rgba(4, 8, 16, 0.5);
  backdrop-filter: blur(3px);
  display: flex; align-items: flex-start; justify-content: center;
  padding-top: 12vh;
}
.palette {
  width: min(92vw, 560px);
  background: var(--panel-solid);
  border: 1px solid var(--line-strong);
  border-radius: 14px;
  box-shadow: var(--shadow);
  overflow: hidden;
}
.p-input {
  display: flex; align-items: center; gap: 10px;
  padding: 14px 16px; border-bottom: 1px solid var(--line);
}
.p-input i { color: var(--accent); font-size: 18px; }
.p-input input {
  flex: 1; border: none; background: transparent; outline: none;
  color: var(--txt); font-size: 16px;
}
.p-esc { margin-left: auto; }
.p-list { max-height: 52vh; overflow: auto; padding: 8px; }
.p-group {
  font-size: 12px; color: var(--faint); text-transform: uppercase; letter-spacing: .6px;
  padding: 10px 10px 4px;
}
.p-item {
  display: flex; align-items: center; width: 100%;
  border-radius: 10px; color: var(--txt); font-size: 14px;
}
.p-main {
  display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; min-height: 40px;
  padding: 8px 10px; border: none; background: transparent; cursor: pointer;
  color: inherit; text-align: left; font-size: inherit; font-family: inherit;
}
.p-item i { font-size: 17px; color: var(--accent); width: 20px; text-align: center; }
.p-item .p-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.p-item .p-path { font-size: 12px; color: var(--faint); font-family: var(--mono); }
.p-item .p-new {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 40px; height: 40px; margin-right: 4px; border: none; background: transparent; border-radius: 10px;
  color: var(--faint); font-size: 14px; cursor: pointer; transition: .12s;
}
.p-item .p-new:hover { background: var(--panel-solid); color: var(--accent); }
.p-item.active, .p-item:hover { background: var(--grad-soft); }
.p-item.active .p-title { color: var(--accent); }
.p-empty { padding: 20px; text-align: center; color: var(--muted); font-size: 13px; }
.p-foot {
  display: flex; gap: 16px; padding: 9px 14px; border-top: 1px solid var(--line);
  font-size: 12px; color: var(--faint);
}
kbd {
  font-family: var(--mono); font-size: 11px; padding: 1px 6px; border-radius: 6px;
  border: 1px solid var(--line-strong); background: var(--panel-2); color: var(--muted);
}
.palette-enter-active, .palette-leave-active { transition: .16s ease; }
.palette-enter-from, .palette-leave-to { opacity: 0; }
.palette-enter-from .palette, .palette-leave-to .palette { transform: translateY(-10px) scale(.98); }
</style>

<style>
/* 触屏形态：底部弹出、不自动聚焦、无键盘提示/路径/新标签图标、输入 16px */
@media (pointer: coarse), (max-width: 599px) {
  .palette-scrim { align-items: flex-end; padding-top: 0; }
  .palette { width: 100%; border-radius: 16px 16px 0 0; padding-bottom: env(safe-area-inset-bottom, 0px); }
  .p-input input { font-size: 16px; min-height: 44px; }
  .palette .p-esc, .palette .p-path, .palette .p-new, .palette .p-foot { display: none; }
  .p-main { min-height: 48px; }
  .p-list { max-height: 62vh; }
}
</style>
