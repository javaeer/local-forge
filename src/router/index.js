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
import { T } from '../lib/i18n.dev.js'
import { locale } from '../lib/i18n.js'
import { applySeo, buildSeoMeta } from '../lib/seo.js'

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
  GrammarWorkbench: () => import('../views/GrammarWorkbench.vue'),
  ChineseGrammarWorkbench: () => import('../views/ChineseGrammarWorkbench.vue'),
  ClassicalChineseWorkbench: () => import('../views/ClassicalChineseWorkbench.vue'),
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
  'GrammarWorkbench.vue': '/grammar-workbench',
  'ChineseGrammarWorkbench.vue': '/zh-grammar-workbench',
  'ClassicalChineseWorkbench.vue': '/classical-chinese-workbench',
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

// 页面标题按「当前语言」实时生成（保持旧导出兼容，实际以 seo.js 的完整元数据为准）
export function pageTitle(routeLike) {
  return buildSeoMeta((routeLike && routeLike.path) || '/', locale.value).title
}

const router = createRouter({
  history: createWebHistory('/'),
  routes,
  scrollBehavior: (to) => (to.hash ? { el: to.hash, top: 12 } : { top: 0 }),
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
