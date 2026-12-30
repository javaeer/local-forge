import { watch } from 'vue'

// 旧 hash 深链兼容：/#/zip-compress → /zip-compress。
// SEO 需要每个工具拥有独立 URL（hash 片段不会被搜索引擎当作独立页面收录），
// 因此全站改用 history 路由；旧书签、外部链接里的 #/ 形式在这里一次性纠正。
// 必须在 createRouter 之前执行，否则 router 已按旧地址初始化。
if (typeof window !== 'undefined' && /^#\//.test(window.location.hash)) {
  const legacy = window.location.hash.slice(1)
  window.history.replaceState(null, '', legacy || '/')
}

import { createRouter, createWebHistory } from 'vue-router'
import { getByRoute } from '../lib/tool-registry.js'
import { LEGACY_REDIRECTS, LEGACY_QUERY_REDIRECTS } from '../lib/legacy-routes.js'
import { T } from '../lib/i18n.dev.js'
import { locale } from '../lib/i18n.js'
import { applySeo, buildSeoMeta } from '../lib/seo.js'

// 路由级懒加载：各视图改为动态 import，首屏只加载 Home，
// ffmpeg / OCR 等重量视图在用户真正进入时才按需拉取，显著降低首屏 JS 体积。
const views = {
  Home: () => import('../views/Home.vue'),

  MediaFetch: () => import('../views/MediaFetch.vue'),
  ImageConvert: () => import('../views/ImageConvert.vue'),
  AppIcon: () => import('../views/AppIcon.vue'),
  BatchQueue: () => import('../views/BatchQueue.vue'),
  DocConvert: () => import('../views/DocConvert.vue'),
  WechatArticle: () => import('../views/WechatArticle.vue'),
  WechatSearch: () => import('../views/WechatSearch.vue'),

  ShareFiles: () => import('../views/ShareFiles.vue'),

  QrCode: () => import('../views/QrCode.vue'),
  HashTool: () => import('../views/HashTool.vue'),
  ExifTool: () => import('../views/ExifTool.vue'),
  VideoPrivacy: () => import('../views/VideoPrivacy.vue'),
  TextTool: () => import('../views/TextTool.vue'),
  OcrTool: () => import('../views/OcrTool.vue'),
  SvgTool: () => import('../views/SvgTool.vue'),
  CssReference: () => import('../views/CssReference.vue'),
  Dictionary: () => import('../views/Dictionary.vue'),

  Classics: () => import('../views/Classics.vue'),
  TcmChants: () => import('../views/TcmChants.vue'),
  Bencao: () => import('../views/Bencao.vue'),
  TcmBooks: () => import('../views/TcmBooks.vue'),
  About: () => import('../views/About.vue'),
  Privacy: () => import('../views/Privacy.vue'),
  Terms: () => import('../views/Terms.vue'),
  GrammarWorkspace: () => import('../views/GrammarWorkspace.vue'),
  MediaWorkspace: () => import('../views/MediaWorkspace.vue'),
  UnlockWorkspace: () => import('../views/UnlockWorkspace.vue'),
  PdfWorkspace: () => import('../views/PdfWorkspace.vue'),
  OfficeWorkspace: () => import('../views/OfficeWorkspace.vue'),
  OfficeSlim: () => import('../views/OfficeSlim.vue'),
  OfficeTable: () => import('../views/OfficeTable.vue'),
  PdfSign: () => import('../views/PdfSign.vue'),
  PdfRedact: () => import('../views/PdfRedact.vue'),
  PdfImpose: () => import('../views/PdfImpose.vue'),
  ImageCrop: () => import('../views/ImageCrop.vue'),
  ImageWatermark: () => import('../views/ImageWatermark.vue'),
  ImageResize: () => import('../views/ImageResize.vue'),
  ImageIdPhoto: () => import('../views/ImageIdPhoto.vue'),
  ArchiveWorkspace: () => import('../views/ArchiveWorkspace.vue'),
  MeterWorkspace: () => import('../views/MeterWorkspace.vue'),
  MeView: () => import('../views/MeView.vue'),
  NotFound: () => import('../views/NotFound.vue'),
}

// 视图文件名 -> 路由 path（与 NAV + SelfTestPanel 的 VIEW_ROUTES 保持一致）
const fileToPath = {
  'Home.vue': '/',

  'ArchiveWorkspace.vue': '/archive',
  'MediaWorkspace.vue': '/media',

  'MediaFetch.vue': '/media-fetch',
  'ImageConvert.vue': '/image-convert',
  'AppIcon.vue': '/app-icon',
  'BatchQueue.vue': '/batch',
  'DocConvert.vue': '/doc-convert',
  'WechatArticle.vue': '/wechat-article',
  'WechatSearch.vue': '/wechat-search',
  'PdfWorkspace.vue': '/pdf',
  'OfficeWorkspace.vue': '/office',
  'OfficeSlim.vue': '/office-slim',
  'OfficeTable.vue': '/office-table',
  'PdfSign.vue': '/pdf-sign',
  'PdfRedact.vue': '/pdf-redact',
  'PdfImpose.vue': '/pdf-impose',
  'ImageCrop.vue': '/image-crop',
  'ImageWatermark.vue': '/image-watermark',
  'ImageResize.vue': '/image-resize',
  'ImageIdPhoto.vue': '/image-idphoto',

  'ShareFiles.vue': '/share-files',
  'UnlockWorkspace.vue': '/unlock',

  'QrCode.vue': '/qr-code',
  'HashTool.vue': '/hash',
  'ExifTool.vue': '/exif',
  'VideoPrivacy.vue': '/video-privacy',
  'TextTool.vue': '/text',
  'OcrTool.vue': '/ocr',
  'SvgTool.vue': '/svg-tool',
  'CssReference.vue': '/css-reference',
  'Dictionary.vue': '/dictionary',
  'GrammarWorkspace.vue': '/grammar',

  'MeterWorkspace.vue': '/meter',

  'Classics.vue': '/classics',
  'TcmChants.vue': '/chants',
  'Bencao.vue': '/bencao',
  'TcmBooks.vue': '/tcmbooks',
  'About.vue': '/about',
  'Privacy.vue': '/privacy',
  'Terms.vue': '/terms',
  'MeView.vue': '/me',
  'NotFound.vue': '/404',
}

// 路由 meta 的标题/图标/骨架由 Tool Registry 注入（单一事实来源）。
// 三套骨架：A 文件处理型（1120px）/ B 工作台型（铺满）/ C 沉浸阅读型（目录 + 72ch 正文）。
const navOf = (path) => getByRoute(path) || {}
const SKELETON_B = new Set([
  '/qr-code', '/wechat-article', '/wechat-search', '/svg-tool', '/text', '/css-reference',
])
const SKELETON_C = new Set([
  '/dictionary', '/meter', '/grammar', '/classics', '/chants', '/bencao', '/tcmbooks',
  '/about', '/privacy', '/terms', '/me',
])
const READER_ROUTES = new Set(['/classics', '/chants', '/bencao', '/tcmbooks'])
const skeletonOf = (path) => (SKELETON_B.has(path) ? 'B' : SKELETON_C.has(path) ? 'C' : 'A')

const routes = Object.entries(fileToPath).map(([file, path]) => ({
  path,
  name: path === '/' ? 'home' : path.slice(1),
  component: views[file.replace('.vue', '')],
  // 只存 key，真正的文案在渲染时按当前语言取（见 pageTitle）
  meta: { titleKey: navOf(path).titleKey || '', icon: navOf(path).icon || '', skeleton: skeletonOf(path), flush: new Set(['/text']).has(path), reading: READER_ROUTES.has(path) },
}))

// 页面标题按「当前语言」实时生成（保持旧导出兼容，实际以 seo.js 的完整元数据为准）
export function pageTitle(routeLike) {
  return buildSeoMeta((routeLike && routeLike.path) || '/', locale.value).title
}

// 旧「空间总览」URL 统一回落首页（一级空间已取消，分类在首页直接铺平），并保留 404 视图。
routes.push(
  { path: '/spaces/:id', redirect: '/' },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: views.NotFound, meta: { titleKey: 'shell.noResults', skeleton: 'A' } },
)

// 旧 URL 轻量跳转映射见 ../lib/legacy-routes.js（单一事实来源）
export { LEGACY_REDIRECTS, normalizeRoute, normalizeBasePath } from '../lib/legacy-routes.js'

const router = createRouter({
  history: createWebHistory('/'),
  routes,
  // 返回时恢复滚动位置（不把用户甩回列表顶部）；带 hash 的深链（如 /me#offline）
  // 目标视图是异步组件，需等元素挂载后再滚动，否则会停在页首。
  scrollBehavior: (to, from, savedPosition) => {
    // H-05：同一工作台内切 ?ws= Tab 时保留当前滚动位置，不把用户甩回页首
    if (to.path === from.path && to.query.ws !== from.query.ws) return false
    if (!to.hash) return savedPosition || { top: 0 }
    return new Promise((resolve) => {
      let tries = 0
      const tick = () => {
        const el = document.querySelector(to.hash)
        if (el) return resolve({ el: to.hash, top: 12 })
        if (tries++ < 60) { setTimeout(tick, 50); return }
        resolve(savedPosition || { top: 0 })
      }
      tick()
    })
  },
})

// 旧 URL 轻量跳转到高内聚工作区对应面板，保留其余 query 参数
router.beforeEach((to) => {
  const hit = LEGACY_REDIRECTS[to.path]
  if (hit) return { path: hit[0], query: { ...to.query, ws: hit[1] }, replace: true }
  // 页签 / 模式升格为独立路由后的旧 query 兼容（?ws= / ?tab= / ?mode=）
  const q = LEGACY_QUERY_REDIRECTS[to.path]
  if (q) {
    const v = to.query[q.key]
    const dest = typeof v === 'string' ? q.map[v] : null
    if (dest) {
      const rest = { ...to.query }
      delete rest[q.key]
      return { path: dest, query: rest, replace: true }
    }
  }
  return true
})

// 每次导航同步标题 / 描述 / 关键词 / canonical / Open Graph / JSON-LD
router.afterEach((to) => {
  applySeo(to.path)
})

// SPA 内切换语言不会触发导航，这里补一次元数据同步（afterEach 只在路由变化时跑）
watch(locale, () => {
  applySeo(router.currentRoute.value.path)
})

export default router
