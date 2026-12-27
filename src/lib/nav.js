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

// 移动端空间底栏：首页 / 工坊 / 创作 / 书斋 / 我的（5 格，语义稳定，按空间高亮）
export const TAB_ITEMS = [
  { id: 'home', path: '/', icon: 'bi-house', titleKey: 'shell.home' },
  ...SPACES.map((s) => ({ id: s.id, path: '/spaces/' + s.id, icon: s.icon, titleKey: s.titleKey })),
  { id: 'me', path: '/me', icon: 'bi-person', titleKey: 'shell.me' },
]

// 当前路由所属底栏空间（唯一归属）：首页→home，空间工具→对应空间，关于/条款/我的→me
export function activeTabOf(path) {
  const p = (path || '').split('?')[0]
  if (p === '/') return 'home'
  if (p.startsWith('/spaces/')) {
    const id = p.slice('/spaces/'.length)
    return SPACES.some((s) => s.id === id) ? id : 'me'
  }
  if (p === '/recipe-pro') return 'files'
  if (p === '/me' || p === '/about' || p === '/privacy' || p === '/terms') return 'me'
  const sp = spaceOfRoute(p)
  return sp || 'me'
}

export function searchNav(query) {
  return searchTools(query, (r) => {
    const n = getByRoute(r.route)
    const sp = spaceOfRoute(r.route)
    return `${navTitle(n)} ${navShort(n)} ${groupLabel(r.group)}${sp ? ' ' + spaceTitle(sp) : ''}`
  })
}
