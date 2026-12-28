// 统一导航模型：三大空间 / 分类 / 底栏 / 命令面板全部由 tool-registry.js 派生。
// 本文件保留兼容导出（NAV / NAV_GROUPS / navByPath / navTitle / navShort / groupLabel / TAB_ITEMS / searchNav）。
import { t, locale } from './i18n.js'
import { tDev } from './i18n.dev.js'
import {
  NAV_VIEW, navGroups, searchTools, getByRoute,
  SPACES, CATEGORIES, spaceOfRoute, categoryOfRoute, categoriesOfSpace, toolsOfSpace,
  PRIMARY_ROUTES, isPrimaryRoute,
} from './tool-registry.js'

export const T = (key) => (key ? tDev(key, locale.value, t) : '')

export const NAV = NAV_VIEW
export const NAV_GROUPS = navGroups()
export { SPACES, CATEGORIES, spaceOfRoute, categoryOfRoute, categoriesOfSpace, toolsOfSpace, PRIMARY_ROUTES, isPrimaryRoute }

export function navByPath(path) {
  return NAV.find((n) => n.path === path) || null
}

export function navTitle(n) {
  if (!n) return ''
  return n.titleKey ? T(n.titleKey) : n.title
}
export function navShort(n) {
  if (!n) return ''
  if (n.shortKey) return T(n.shortKey)
  if (n.short) return n.short
  return navTitle(n).split(' ')[0]
}
export function groupLabel(g) {
  const c = CATEGORIES.find((x) => x.id === g)
  if (c) return T(c.titleKey)
  const item = NAV.find((n) => n.group === g)
  return item && item.groupKey ? T(item.groupKey) : g
}
export const spaceTitle = (id) => T(`space.${id}`) || id
export const shellText = (key, params) => T('shell.' + key, params)

// 移动端极简底栏：首页 / 搜索 / 我的（3 格）。
// 分类浏览交给首页货架，全量直达交给 ⌘K 命令面板；底栏不再承载空间树。
export const TAB_ITEMS = [
  { id: 'home', path: '/', icon: 'bi-house', titleKey: 'shell.home' },
  { id: 'search', icon: 'bi-search', titleKey: 'shell.search' },
  { id: 'me', path: '/me', icon: 'bi-person', titleKey: 'shell.me' },
]

// 底栏归属：首页与空间总览→home（高亮首页），叶子工具→tool（底栏隐藏让位吸底主操作栏），信息页→me
export function activeTabOf(path) {
  const p = (path || '').split('?')[0]
  if (p === '/' || p.startsWith('/spaces/')) return 'home'
  if (p === '/me' || p === '/about' || p === '/privacy' || p === '/terms') return 'me'
  if (p === '/recipe-pro' || spaceOfRoute(p)) return 'tool'
  return 'me'
}

export function searchNav(query) {
  return searchTools(query, (r) => {
    const n = getByRoute(r.route)
    const sp = spaceOfRoute(r.route)
    return `${navTitle(n)} ${navShort(n)} ${groupLabel(r.group)}${sp ? ' ' + spaceTitle(sp) : ''}`
  })
}
