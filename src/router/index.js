import { watch } from 'vue'

// hash 路由兼容层：历史深链 /xxx 自动转为 /#/xxx。
// 作用：老书签、外部链接、以及 e2e 里 page.goto(BASE+'tool') 这类无 hash 深链，
// 在带 SPA fallback 的主机（vite preview / Netlify 等）上仍能正确落到对应工具，
// 而不是匹配到首页。纯前端处理，无需服务端参与。
// 注意：若服务端对 /xxx 直接 404（如本项目的 nginx），此层救不了——那是切 hash 的根本原因，
// 新标签统一走 /#/xxx 后服务端只收到 /，从源头规避。
// 注意：createWebHashHistory 创建时会把空 hash 规范化成 '#/'，故 '#/' 也要当作「无有效 hash 路由」。
// 只要 pathname 非根，且 hash 为空或 '#/'，就把历史深链规范成 /#/path 交给 router。
// 必须在 createRouter 之前执行，否则 router 已锁定初始路由为 '/'，后续 replaceState 不会被识别。
if (typeof window !== 'undefined' && window.location.pathname !== '/' && (!window.location.hash || window.location.hash === '#/')) {
  const target = window.location.pathname + window.location.search
  window.history.replaceState(null, '', '/#' + target)
}

import { createRouter, createWebHashHistory } from 'vue-router'
import { getByRoute } from '../lib/tool-registry.js'
import { T } from '../lib/i18n.dev.js'
import { locale } from '../lib/i18n.js'

// 路由级懒加载：各视图改为动态 import，首屏只加载 Home，
// ffmpeg / OCR 等重量视图在用户真正进入时才按需拉取，显著降低首屏 JS 体积。
const views = {
  Home: () => import('../views/Home.vue'),
  ZipCompress: () => import('../views/ZipCompress.vue'),
  ZipExtract: () => import('../views/ZipExtract.vue'),
  ArchiveTool: () => import('../views/ArchiveTool.vue'),
  MediaConvert: () => import('../views/MediaConvert.vue'),
  MediaPro: () => import('../views/MediaPro.vue'),
  MediaFetch: () => import('../views/MediaFetch.vue'),
  ImageConvert: () => import('../views/ImageConvert.vue'),
  AppIcon: () => import('../views/AppIcon.vue'),
  BatchQueue: () => import('../views/BatchQueue.vue'),
  DocConvert: () => import('../views/DocConvert.vue'),
  WechatArticle: () => import('../views/WechatArticle.vue'),
  WechatSearch: () => import('../views/WechatSearch.vue'),
  PdfTools: () => import('../views/PdfTools.vue'),
  PdfPro: () => import('../views/PdfPro.vue'),
  ShareFiles: () => import('../views/ShareFiles.vue'),
  PasswordRecovery: () => import('../views/PasswordRecovery.vue'),
  DocUnlock: () => import('../views/DocUnlock.vue'),
  Repair: () => import('../views/Repair.vue'),
  QrCode: () => import('../views/QrCode.vue'),
  HashTool: () => import('../views/HashTool.vue'),
  ExifTool: () => import('../views/ExifTool.vue'),
  VideoPrivacy: () => import('../views/VideoPrivacy.vue'),
  TextTool: () => import('../views/TextTool.vue'),
  OcrTool: () => import('../views/OcrTool.vue'),
  SvgTool: () => import('../views/SvgTool.vue'),
  CssReference: () => import('../views/CssReference.vue'),
  Dictionary: () => import('../views/Dictionary.vue'),
  PoemMeter: () => import('../views/PoemMeter.vue'),
  CiMeter: () => import('../views/CiMeter.vue'),
  Classics: () => import('../views/Classics.vue'),
  TcmChants: () => import('../views/TcmChants.vue'),
  Bencao: () => import('../views/Bencao.vue'),
  TcmBooks: () => import('../views/TcmBooks.vue'),
  About: () => import('../views/About.vue'),
  Privacy: () => import('../views/Privacy.vue'),
  Terms: () => import('../views/Terms.vue'),
}

// 视图文件名 -> 路由 path（与 NAV + SelfTestPanel 的 VIEW_ROUTES 保持一致）
const fileToPath = {
  'Home.vue': '/',
  'ZipCompress.vue': '/zip-compress',
  'ZipExtract.vue': '/zip-extract',
  'ArchiveTool.vue': '/archive',
  'MediaConvert.vue': '/media-convert',
  'MediaPro.vue': '/media-pro',
  'MediaFetch.vue': '/media-fetch',
  'ImageConvert.vue': '/image-convert',
  'AppIcon.vue': '/app-icon',
  'BatchQueue.vue': '/batch',
  'DocConvert.vue': '/doc-convert',
  'WechatArticle.vue': '/wechat-article',
  'WechatSearch.vue': '/wechat-search',
  'PdfTools.vue': '/pdf-tools',
  'PdfPro.vue': '/pdf-pro',
  'ShareFiles.vue': '/share-files',
  'PasswordRecovery.vue': '/password-recovery',
  'DocUnlock.vue': '/doc-unlock',
  'Repair.vue': '/repair',
  'QrCode.vue': '/qr-code',
  'HashTool.vue': '/hash',
  'ExifTool.vue': '/exif',
  'VideoPrivacy.vue': '/video-privacy',
  'TextTool.vue': '/text',
  'OcrTool.vue': '/ocr',
  'SvgTool.vue': '/svg-tool',
  'CssReference.vue': '/css-reference',
  'Dictionary.vue': '/dictionary',
  'PoemMeter.vue': '/poem-meter',
  'CiMeter.vue': '/ci-meter',
  'Classics.vue': '/classics',
  'TcmChants.vue': '/chants',
  'Bencao.vue': '/bencao',
  'TcmBooks.vue': '/tcmbooks',
  'About.vue': '/about',
  'Privacy.vue': '/privacy',
  'Terms.vue': '/terms',
}

// 路由 meta 的标题/图标由 Tool Registry 注入（单一事实来源）。
const navOf = (path) => getByRoute(path) || {}

const routes = Object.entries(fileToPath).map(([file, path]) => ({
  path,
  name: path === '/' ? 'home' : path.slice(1),
  component: views[file.replace('.vue', '')],
  // 只存 key，真正的文案在渲染时按当前语言取（见 pageTitle）
  meta: { titleKey: navOf(path).titleKey || '', icon: navOf(path).icon || '' },
}))

// 页面标题按「当前语言」实时生成：LocalForge · <本地化标题>
export function pageTitle(routeLike) {
  const n = navOf((routeLike && routeLike.path) || '/')
  const label = n.titleKey ? T(n.titleKey) : (n.title || '')
  return label ? `LocalForge · ${label}` : 'LocalForge'
}

const router = createRouter({
  history: createWebHashHistory('/'),
  routes,
  scrollBehavior: () => ({ top: 0 }),
})

// 同步页面标题（导航时按当前语言渲染）
router.afterEach((to) => {
  document.title = pageTitle(to)
})

// SPA 内切换语言不会触发导航，这里补一次标题同步（afterEach 只在路由变化时跑）
watch(locale, () => {
  document.title = pageTitle(router.currentRoute.value)
})

export default router
