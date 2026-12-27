// 构建后静态 SEO 生成器（pnpm build 的最后一步，零额外依赖）。
//
// 做四件事：
//  1. 为每个路由生成独立目录 `dist/<route>/index.html`：注入该页专属
//     title / description / keywords / canonical / OG / Twitter / JSON-LD，
//     并在 <div id="app"> 里写入静态语义外壳（标题、描述、全站工具内链），
//     让不执行 JS 的爬虫（百度、必应抓取）也能读到完整内容与内链。
//  2. 首页 dist/index.html 同样写入外壳与完整头部。
//  3. 生成 dist/sitemap.xml（全部路由）。
//  4. 生成 dist/llms.txt（给 AI 搜索/助手的站点说明）。
//
// 路由表以 src/router/index.js 的 fileToPath 为唯一来源（与 check-consistency 一致），
// 文案与运行时共用 src/lib/seo.js，避免「爬虫看到的」和「用户看到的」不一致。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  SITE_ORIGIN, buildSeoMeta, renderSeoHead, renderSeoShell, seoRoutes, normalizePath, escapeHtml,
} from '../src/lib/seo.js'
import { PROCESS_COUNT } from '../src/lib/formats.js'
import { LEGACY_REDIRECTS } from '../src/lib/legacy-routes.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const indexFile = path.join(dist, 'index.html')

if (!fs.existsSync(indexFile)) {
  console.error('[seo] 找不到 dist/index.html，请先执行 vite build')
  process.exit(1)
}

const tpl = fs.readFileSync(indexFile, 'utf8')
if (!/<!--seo:start-->[\s\S]*?<!--seo:end-->/.test(tpl)) {
  console.error('[seo] dist/index.html 缺少 <!--seo:start--> / <!--seo:end--> 标记')
  process.exit(1)
}

// 路由表：解析 router 的 fileToPath（与一致性护栏同一方式），再并上 Registry 里的全部路由
const routerSrc = fs.readFileSync(path.join(root, 'src/router/index.js'), 'utf8')
const routerPaths = [...routerSrc.matchAll(/'([A-Za-z0-9_]+\.vue)':\s*'(\/[^']*)'/g)].map((m) => m[2])
const allRoutes = [...new Set([...routerPaths.map(normalizePath), ...seoRoutes()])]
const missingInRouter = allRoutes.filter((p) => p !== '/' && !routerPaths.map(normalizePath).includes(p))

// 旧重叠路由：只生成 meta refresh 过渡页（不进 sitemap/llms），保留一个发布周期后移除。
const legacyRedirects = Object.fromEntries(
  Object.entries(LEGACY_REDIRECTS).map(([oldPath, [newPath, ws]]) => [oldPath, `${newPath}?ws=${ws}`]),
)

const shellRe = /<div id="app"><\/div>/
if (!shellRe.test(tpl)) {
  console.error('[seo] dist/index.html 找不到空的 <div id="app"></div>')
  process.exit(1)
}

const LOC = 'zh-CN'
let pages = 0
for (const routePath of allRoutes) {
  const meta = buildSeoMeta(routePath, LOC)
  const headBlock = '    ' + renderSeoHead(meta)
  const shell = renderSeoShell(meta, LOC)
  let html = tpl
    .replace(/[ \t]*<!--seo:start-->[\s\S]*?<!--seo:end-->/, () => headBlock)
    .replace(shellRe, () => `<div id="app">${shell}</div>`)
  const outFile = routePath === '/'
    ? indexFile
    : path.join(dist, routePath.slice(1), 'index.html')
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, html)
  pages += 1
}

// 旧 URL 过渡页：不参与 SEO 收录，仅把老书签/外链平滑带到新工作区对应面板
for (const [oldPath, target] of Object.entries(legacyRedirects)) {
  const outFile = path.join(dist, oldPath.slice(1), 'index.html')
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>页面已迁移</title><meta http-equiv="refresh" content="0;url=${escapeHtml(target)}"><link rel="canonical" href="${escapeHtml(SITE_ORIGIN + target)}"></head><body><p>此工具已并入新的工作区，正在前往 <a href="${escapeHtml(target)}">${escapeHtml(target)}</a> …</p></body></html>\n`
  fs.writeFileSync(outFile, html)
  pages += 1
}

// sitemap.xml
const today = new Date().toISOString().slice(0, 10)
const urlEntries = allRoutes
  .map((p) => {
    const meta = buildSeoMeta(p, LOC)
    const priority = p === '/' ? '1.0' : (['/about', '/privacy', '/terms'].includes(p) ? '0.3' : '0.8')
    const changefreq = p === '/' ? 'weekly' : (p === '/about' || p === '/privacy' || p === '/terms' ? 'yearly' : 'monthly')
    return [
      '  <url>',
      `    <loc>${escapeHtml(meta.canonical)}</loc>`,
      `    <lastmod>${today}</lastmod>`,
      `    <changefreq>${changefreq}</changefreq>`,
      `    <priority>${priority}</priority>`,
      '  </url>',
    ].join('\n')
  })
  .join('\n')
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries}\n</urlset>\n`
fs.writeFileSync(path.join(dist, 'sitemap.xml'), sitemap)

// llms.txt：给 AI 搜索 / 助手一份纯文本站点地图
const toolLines = allRoutes
  .filter((p) => p !== '/')
  .map((p) => {
    const meta = buildSeoMeta(p, LOC)
    return `- [${meta.label}](${meta.canonical}): ${meta.description}`
  })
  .join('\n')
const llms = [
  '# LocalForge · 本地工坊',
  '',
  `> 纯浏览器端的本地文件与知识工具箱：压缩、解压、格式转换、PDF、图片、OCR、离线词典、诗词格律、中医经典等 ${PROCESS_COUNT} 道工序全部在设备本地完成，文件不上传服务器，可离线使用。`,
  '',
  `站点地址：${SITE_ORIGIN}/`,
  `站点地图：${SITE_ORIGIN}/sitemap.xml`,
  '',
  '## 工具',
  '',
  toolLines,
  '',
].join('\n')
fs.writeFileSync(path.join(dist, 'llms.txt'), llms)

console.log(`[seo] 生成 ${pages} 个静态页面（含 ${Object.keys(legacyRedirects).length} 个旧 URL 过渡页）+ sitemap.xml（${allRoutes.length} 条 URL） + llms.txt`)
if (missingInRouter.length) {
  console.warn('[seo] 以下 Registry 路由不在 router 中：', missingInRouter.join(', '))
}
