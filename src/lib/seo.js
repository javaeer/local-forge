// SEO 元数据单一事实来源：运行时（路由切换 / 切换语言）与构建期静态预渲染共用。
//
// 背景：站点是 SPA，且此前的 hash 路由让 30+ 个工具页共用同一个 URL（/=首页），
// 搜索引擎只能收录首页，站长工具里收录量长期为 4、关键词为 0。
// 本模块把「每个路由自己的 title / description / keywords / canonical / OG / JSON-LD」
// 收敛为一套纯函数：router 导航时调用 applySeo() 实时更新；构建后脚本
// scripts/generate-seo.mjs 用同一套函数生成静态 HTML 与 sitemap，做到所见即所爬。
import { getByRoute, RAW_TOOLS } from './tool-registry.js'
import { tFor } from './i18n.dev.js'
import { locale } from './i18n.js'
import { PROCESS_COUNT } from './formats.js'

export const SITE_ORIGIN = 'https://lf.yunlou.net.cn'
export const SITE_NAME = 'LocalForge · 本地工坊'
export const SITE_DESC = `LocalForge · 纯浏览器端的本地工坊：文件、数据与知识皆是原料，${PROCESS_COUNT} 道工序在本地锤炼成可用成果，全程不出设备。压缩、解压、转码、PDF、OCR、离线词典、诗词格律、中医经典一应俱全。`
export const SITE_KEYWORDS = 'LocalForge,本地工坊,在线工具,本地处理,离线工具,文件压缩,解压,格式转换,PDF,图片压缩,OCR,二维码,哈希校验,离线词典,诗词格律,中医经典,隐私安全,零上传'
export const SITE_IMAGE = SITE_ORIGIN + '/og/og-1200x630.png'

// 少数路由在 Tool Registry 里没有 descKey（首页/批处理/文档转换/公众号检索/关于/隐私/条款），
// 这里给它们补上独立描述，避免所有页面共用同一段 description。
const FALLBACK_DESC = {
  'zh-CN': {
    '/': SITE_DESC,
    '/batch': '多文件批处理队列：一次拖入多个任务，按预设自动排队处理，进度集中查看。',
    '/doc-convert': 'Markdown / HTML / PDF 文档互转与导出，纯本地渲染排版。',
    '/wechat-search': '按公众号检索文章列表与合集，筛选整理后导出，纯本地处理不落库。',
    '/about': 'LocalForge 本地工坊的定位、技术栈与开源说明：所有文件处理都在浏览器本地完成。',
    '/privacy': '本地工坊隐私说明：文件数据全程留在你的设备上，零上传、零跟踪。',
    '/terms': 'LocalForge 本地工坊使用条款与开源许可说明。',
    '/recipe-pro': '多工序流水线配方：把压缩、转换、OCR 等工具串联成可复用的本地自动化流程，全程在浏览器内执行。',
  },
  en: {
    '/': `LocalForge · a local workshop in your browser: ${PROCESS_COUNT} processes for compression, conversion, PDF, OCR, dictionaries, poetry and Chinese medicine — files never leave your device.`,
    '/batch': 'Batch queue for multiple files: drop several tasks at once and process them with presets locally.',
    '/doc-convert': 'Convert and export Markdown / HTML / PDF documents with local rendering.',
    '/wechat-search': 'Search WeChat official account articles and albums, filter and export locally.',
    '/about': 'About LocalForge: positioning, tech stack and open-source notes — all processing happens in your browser.',
    '/privacy': 'LocalForge privacy notice: your files stay on your device, no uploads and no tracking.',
    '/terms': 'LocalForge terms of use and open-source licenses.',
    '/recipe-pro': 'Multi-step recipe pipeline: chain compression, conversion, OCR and other tools into a reusable local automation flow.',
  },
  'ja-JP': {
    '/': `LocalForge · ブラウザ内で完結するローカル工房：圧縮・変換・PDF・OCR・辞書・詩詞・中医など ${PROCESS_COUNT} の工程を端末内で処理します。`,
    '/batch': '複数ファイルのバッチキュー。まとめて投入し、プリセットでローカル処理します。',
    '/doc-convert': 'Markdown / HTML / PDF 文書の相互変換と書き出しをローカルで実行します。',
    '/wechat-search': 'WeChat 公式アカウントの記事とアルバムを検索・整理・書き出しします。',
    '/about': 'LocalForge の位置づけ、技術スタック、オープンソースについて。',
    '/privacy': 'LocalForge のプライバシー説明：ファイルは端末から出ません。',
    '/terms': 'LocalForge の利用規約とオープンソースライセンス。',
    '/recipe-pro': '複数工程のレシピパイプライン：圧縮・変換・OCR などを連結し、ブラウザ内で再利用できる自動フローにします。',
  },
  'ko-KR': {
    '/': `LocalForge · 브라우저 안에서 끝나는 로컬 공방: 압축·변환·PDF·OCR·사전·시·중의학 등 ${PROCESS_COUNT}개 공정을 기기 안에서 처리합니다.`,
    '/batch': '여러 파일을 한 번에 넣고 프리셋으로 로컬 일괄 처리하는 배치 큐.',
    '/doc-convert': 'Markdown / HTML / PDF 문서 변환과 내보내기를 로컬에서 처리합니다.',
    '/wechat-search': '위챗 공중호 글과 앨범을 검색·정리·내보내기 합니다.',
    '/about': 'LocalForge 소개: 포지셔닝, 기술 스택, 오픈소스 안내.',
    '/privacy': 'LocalForge 개인정보 안내: 파일은 기기를 떠나지 않습니다.',
    '/terms': 'LocalForge 이용 약관 및 오픈소스 라이선스.',
    '/recipe-pro': '다단계 레시피 파이프라인: 압축·변환·OCR 등을 연결해 브라우저 안에서 재사용 가능한 자동화 흐름을 만듭니다.',
  },
  'es-ES': {
    '/': `LocalForge · un taller local en tu navegador: ${PROCESS_COUNT} procesos de compresión, conversión, PDF, OCR, diccionarios, poesía y medicina china, sin subir archivos.`,
    '/batch': 'Cola por lotes para varios archivos: suelta varias tareas y procésalas localmente con preajustes.',
    '/doc-convert': 'Convierte y exporta documentos Markdown / HTML / PDF con renderizado local.',
    '/wechat-search': 'Busca artículos y colecciones de cuentas oficiales de WeChat, filtra y exporta en local.',
    '/about': 'Sobre LocalForge: enfoque, tecnologías y notas de código abierto.',
    '/privacy': 'Aviso de privacidad de LocalForge: tus archivos se quedan en tu dispositivo.',
    '/terms': 'Términos de uso y licencias de código abierto de LocalForge.',
    '/recipe-pro': 'Flujo de recetas multipaso: encadena compresión, conversión, OCR y más en un flujo local reutilizable.',
  },
}

const HOME_TITLE = {
  'zh-CN': `LocalForge 本地工坊 · 纯浏览器本地文件工具箱（${PROCESS_COUNT} 道工序，零上传）`,
  en: `LocalForge · ${PROCESS_COUNT} offline file & knowledge tools in your browser`,
  'ja-JP': `LocalForge ローカル工房 · ブラウザ内で完結する ${PROCESS_COUNT} のオフラインツール`,
  'ko-KR': `LocalForge · 브라우저에서 실행되는 ${PROCESS_COUNT}개 오프라인 도구`,
  'es-ES': `LocalForge · ${PROCESS_COUNT} herramientas offline de archivos y conocimiento en tu navegador`,
}

const TITLE_SUFFIX = {
  'zh-CN': 'LocalForge 本地工坊',
  en: 'LocalForge',
  'ja-JP': 'LocalForge ローカル工房',
  'ko-KR': 'LocalForge 로컬 공방',
  'es-ES': 'LocalForge Taller Local',
}

// 未注册进 Tool Registry 的静态页（目前只有条款页）补充本地化标题
const PAGE_TITLES = {
  'zh-CN': { '/terms': '使用条款' },
  en: { '/terms': 'Terms of Use' },
  'ja-JP': { '/terms': '利用規約' },
  'ko-KR': { '/terms': '이용 약관' },
  'es-ES': { '/terms': 'Términos de uso' },
}

const DESC_SUFFIX = {
  'zh-CN': '全程在浏览器本地处理，文件不上传服务器，离线可用。',
  en: 'Runs entirely in your browser — files never leave your device and it works offline.',
  'ja-JP': 'すべてブラウザ内で処理し、ファイルは端末から出ません。オフラインでも使えます。',
  'ko-KR': '모든 처리는 브라우저 안에서 이뤄지며 파일은 기기를 떠나지 않습니다. 오프라인도 지원합니다.',
  'es-ES': 'Todo se procesa en tu navegador: los archivos nunca salen de tu dispositivo y funciona sin conexión.',
}

const LANG_TAG = { 'zh-CN': 'zh-CN', en: 'en', 'ja-JP': 'ja', 'ko-KR': 'ko', 'es-ES': 'es' }
const LOCALES = ['zh-CN', 'en', 'ja-JP', 'ko-KR', 'es-ES']

export function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function safeJson(value) {
  // 防止描述里出现 </script> 或 HTML 注释提前闭合脚本块
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
}

function stripTrailingPunct(s) {
  return String(s || '').trim().replace(/[。.!！?？]+$/u, '')
}

// 规范路径：去掉 query / hash，确保以 / 开头且无末尾斜杠（根路径除外）
export function normalizePath(path) {
  let p = String(path || '/').split('?')[0].split('#')[0] || '/'
  if (!p.startsWith('/')) p = '/' + p
  if (p.length > 1) p = p.replace(/\/+$/, '')
  return p || '/'
}

function localizedLabel(tool, loc) {
  if (!tool) return ''
  if (tool.titleKey) {
    const v = tFor(tool.titleKey, loc)
    if (v && v !== tool.titleKey) return v
  }
  return tool.title || ''
}

// 所有可被收录的路由（顺序即 Registry 工作区顺序 + 关于页）
export function seoRoutes() {
  const routes = RAW_TOOLS.map((t) => t.route)
  if (!routes.includes('/terms')) routes.push('/terms')
  return routes
}

export function buildSeoMeta(path, loc = locale.value || 'zh-CN') {
  const l = LOCALES.includes(loc) ? loc : 'zh-CN'
  const p = normalizePath(path)
  const tool = getByRoute(p)
  const isHome = p === '/'
  const label = isHome ? SITE_NAME : (localizedLabel(tool, l) || (PAGE_TITLES[l] && PAGE_TITLES[l][p]) || p)

  let desc = ''
  const fb = FALLBACK_DESC[l] || FALLBACK_DESC['zh-CN']
  if (tool && tool.descKey) {
    const v = tFor(tool.descKey, l)
    if (v && v !== tool.descKey) desc = v
  }
  if (!desc) desc = fb[p] || (isHome ? SITE_DESC : `${localizedLabel(tool, l) || p}`)
  // 只有工具页追加「本地处理」卖点；关于/隐私/条款等说明页保持原描述
  const isToolPage = !!(tool && tool.workspace && tool.workspace !== 'about')
  if (!isHome && isToolPage && desc) {
    const base = stripTrailingPunct(desc)
    const suffix = DESC_SUFFIX[l] || DESC_SUFFIX['zh-CN']
    const sep = l === 'zh-CN' || l === 'ja-JP' ? '。' : '. '
    desc = `${base}${sep}${suffix}`
  }
  if (desc.length > 300) desc = desc.slice(0, 297) + '…'

  let title
  if (isHome) title = HOME_TITLE[l] || HOME_TITLE['zh-CN']
  else title = `${label || p} · ${TITLE_SUFFIX[l] || TITLE_SUFFIX['zh-CN']}`

  const keywords = isHome
    ? SITE_KEYWORDS
    : [tool?.keywords || '', 'LocalForge', '本地处理', '离线', '不上传', '浏览器工具'].filter(Boolean).join(',')

  const canonical = SITE_ORIGIN + (isHome ? '/' : p)
  const appName = isHome ? SITE_NAME : `${label} · LocalForge`
  const features = isHome
    ? RAW_TOOLS.filter((t) => t.route !== '/' && t.route !== '/about' && t.route !== '/privacy')
        .slice(0, 16)
        .map((t) => localizedLabel(t, l) || t.title)
    : undefined

  const jsonLd = isHome
    ? {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebSite',
            '@id': SITE_ORIGIN + '/#website',
            url: SITE_ORIGIN + '/',
            name: SITE_NAME,
            description: desc,
            inLanguage: LANG_TAG[l] || 'zh-CN',
            publisher: { '@type': 'Organization', name: 'LocalForge' },
          },
          {
            '@type': 'WebApplication',
            '@id': SITE_ORIGIN + '/#webapp',
            name: SITE_NAME,
            url: SITE_ORIGIN + '/',
            description: desc,
            applicationCategory: 'UtilitiesApplication',
            operatingSystem: 'Any (modern browser)',
            browserRequirements: 'Requires JavaScript and WebAssembly',
            offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
            featureList: features,
          },
        ],
      }
    : {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebApplication',
            name: appName,
            url: canonical,
            description: desc,
            applicationCategory: 'UtilitiesApplication',
            operatingSystem: 'Any (modern browser)',
            browserRequirements: 'Requires JavaScript and WebAssembly',
            offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
            isPartOf: {
              '@type': 'WebSite',
              '@id': SITE_ORIGIN + '/#website',
              name: SITE_NAME,
              url: SITE_ORIGIN + '/',
            },
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: SITE_NAME, item: SITE_ORIGIN + '/' },
              { '@type': 'ListItem', position: 2, name: label || p, item: canonical },
            ],
          },
        ],
      }

  return { path: p, locale: l, label, title, description: desc, keywords, canonical, image: SITE_IMAGE, jsonLd }
}

// 生成 <head> 内的 SEO 块（index.html 中以 <!--seo:start--> / <!--seo:end--> 为界）
export function renderSeoHead(meta) {
  const t = escapeHtml(meta.title)
  const d = escapeHtml(meta.description)
  const k = escapeHtml(meta.keywords)
  const u = escapeHtml(meta.canonical)
  const img = escapeHtml(meta.image)
  return [
    '<!--seo:start-->',
    `<title>${t}</title>`,
    `<meta name="description" content="${d}" />`,
    `<meta name="keywords" content="${k}" />`,
    '<meta name="robots" content="index,follow,max-image-preview:large" />',
    `<link rel="canonical" href="${u}" />`,
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="LocalForge · 本地工坊" />',
    `<meta property="og:title" content="${t}" />`,
    `<meta property="og:description" content="${d}" />`,
    `<meta property="og:url" content="${u}" />`,
    `<meta property="og:image" content="${img}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${t}" />`,
    `<meta name="twitter:description" content="${d}" />`,
    `<meta name="twitter:image" content="${img}" />`,
    `<script type="application/ld+json" id="lf-jsonld">${safeJson(meta.jsonLd)}</script>`,
    '<!--seo:end-->',
  ].join('\n    ')
}

// 静态预渲染外壳：直接写进 <div id="app">，无 JS 的爬虫也能读到标题、描述与全站内链；
// Vue 挂载后由 main.js 移除（见 removeSeoShell），不会与真实界面重复。
export function renderSeoShell(meta, loc = 'zh-CN') {
  const links = RAW_TOOLS.filter((t) => t.route !== '/' && t.route !== '/about' && t.route !== '/privacy')
    .map((t) => {
      const label = localizedLabel(t, loc) || t.title
      return `<li><a href="${escapeHtml(t.route)}">${escapeHtml(label)}</a></li>`
    })
    .join('')
  const homeLabel = loc === 'zh-CN' ? 'LocalForge 本地工坊' : 'LocalForge'
  const h1 = meta.path === '/' ? (loc === 'zh-CN' ? 'LocalForge 本地工坊' : 'LocalForge') : escapeHtml(meta.label)
  const intro = meta.path === '/' ? escapeHtml(meta.description) : escapeHtml(meta.description)
  const back = meta.path === '/' ? '' : `<p><a href="/">${escapeHtml(homeLabel)}</a> / <span>${escapeHtml(meta.label)}</span></p>`
  return [
    '<div id="seo-shell">',
    `<header><a href="/"><strong>${escapeHtml(homeLabel)}</strong></a></header>`,
    '<main>',
    back,
    `<h1>${h1}</h1>`,
    `<p>${intro}</p>`,
    '<nav aria-label="工具导航">',
    `<h2>${loc === 'zh-CN' ? '全部本地工具' : 'All local tools'}</h2>`,
    `<ul>${links}</ul>`,
    '</nav>',
    '</main>',
    '<footer><p>LocalForge · 纯浏览器本地处理，文件不上传服务器。</p></footer>',
    '</div>',
  ].join('')
}

function setMetaTag(attr, key, content) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function setLinkTag(rel, href) {
  let el = document.head.querySelector(`link[rel="${rel}"]`)
  if (!el) {
    el = document.createElement('link')
    el.setAttribute('rel', rel)
    document.head.appendChild(el)
  }
  el.setAttribute('href', href)
}

function setJsonLd(data) {
  let el = document.getElementById('lf-jsonld')
  if (!el) {
    el = document.createElement('script')
    el.type = 'application/ld+json'
    el.id = 'lf-jsonld'
    document.head.appendChild(el)
  }
  el.textContent = safeJson(data)
}

// 运行时同步 head：路由切换 / 切换语言时调用（router.afterEach + watch(locale)）
export function applySeo(path, loc = locale.value) {
  if (typeof document === 'undefined') return
  const meta = buildSeoMeta(path, loc)
  document.title = meta.title
  setMetaTag('name', 'description', meta.description)
  setMetaTag('name', 'keywords', meta.keywords)
  setMetaTag('name', 'robots', 'index,follow,max-image-preview:large')
  setMetaTag('property', 'og:title', meta.title)
  setMetaTag('property', 'og:description', meta.description)
  setMetaTag('property', 'og:url', meta.canonical)
  setMetaTag('property', 'og:image', meta.image)
  setMetaTag('name', 'twitter:title', meta.title)
  setMetaTag('name', 'twitter:description', meta.description)
  setMetaTag('name', 'twitter:image', meta.image)
  setLinkTag('canonical', meta.canonical)
  setJsonLd(meta.jsonLd)
  return meta
}

// 静态外壳清理：Vue 首次挂载后移除，避免界面里残留一份重复内容
export function removeSeoShell() {
  if (typeof document === 'undefined') return
  const el = document.getElementById('seo-shell')
  if (el && el.parentNode) el.parentNode.removeChild(el)
}
