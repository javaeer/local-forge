// SEO e2e：静态产物（构建后 dist 下的逐路由 HTML / robots / sitemap / llms）+
// 运行时元数据（history 路由深链、SPA 导航、多语言切换、旧 #/ 链接兼容）。
import puppeteer from 'puppeteer-core'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const BASE = process.env.BASE || 'http://127.0.0.1:4173/'
const ROOT = process.cwd()
const results = []
let failed = 0
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

function read(rel) {
  const p = join(ROOT, rel)
  return existsSync(p) ? readFileSync(p, 'utf8') : ''
}

/* ---------- 1. 构建期静态产物 ---------- */
const zipHtml = read('dist/zip-compress/index.html')
check('dist/zip-compress/index.html 已生成', zipHtml.length > 1000)
check('静态页标题为该工具专属', zipHtml.includes('<title>压缩为 ZIP · LocalForge 本地工坊</title>'), (zipHtml.match(/<title>([^<]*)/) || [])[1])
check('静态页含专属 description（非首页文案）', /name="description" content="多文件\/文件夹打包/.test(zipHtml))
check('静态页含 canonical', zipHtml.includes('<link rel="canonical" href="https://lf.yunlou.net.cn/zip-compress" />'))
check('静态页含 Open Graph 与 JSON-LD', zipHtml.includes('property="og:title"') && zipHtml.includes('application/ld+json'))
check('静态页内嵌无 JS 可读的语义外壳', zipHtml.includes('id="seo-shell"') && zipHtml.includes('<h1>压缩为 ZIP</h1>'))
check('静态外壳含全站工具内链', zipHtml.includes('href="/ocr"') && zipHtml.includes('href="/bencao"'))

const homeHtml = read('dist/index.html')
check('首页静态标题已更新', homeHtml.includes('LocalForge 本地工坊 · 纯浏览器本地文件工具箱'))

const robots = read('dist/robots.txt')
check('robots.txt 已产出并声明 sitemap', robots.includes('User-agent: *') && robots.includes('Sitemap: https://lf.yunlou.net.cn/sitemap.xml'))
const sitemap = read('dist/sitemap.xml')
const locCount = (sitemap.match(/<loc>/g) || []).length
check('sitemap.xml 覆盖全部路由', locCount >= 37 && sitemap.includes('<loc>https://lf.yunlou.net.cn/doc-unlock</loc>'), `loc=${locCount}`)
check('sitemap.xml 不含 hash 链接', !sitemap.includes('#/'))
const llms = read('dist/llms.txt')
check('llms.txt 已产出', llms.includes('# LocalForge') && llms.includes('/zip-compress'))

/* ---------- 2. 浏览器运行时 ---------- */
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
})
try {
  const page = await browser.newPage()
  await page.evaluateOnNewDocument(() => { try { if (!localStorage.getItem('lf-locale')) localStorage.setItem('lf-locale', 'zh-CN') } catch {} })

  const metaOf = () => page.evaluate(() => ({
    path: location.pathname + location.hash,
    title: document.title,
    desc: (document.head.querySelector('meta[name="description"]') || {}).content || '',
    keywords: (document.head.querySelector('meta[name="keywords"]') || {}).content || '',
    canonical: (document.head.querySelector('link[rel="canonical"]') || {}).href || '',
    ogUrl: (document.head.querySelector('meta[property="og:url"]') || {}).content || '',
    ld: (() => { try { return JSON.parse(document.getElementById('lf-jsonld').textContent) } catch { return null } })(),
    shell: !!document.getElementById('seo-shell'),
  }))

  await page.goto(BASE + 'zip-compress', { waitUntil: 'networkidle0' })
  await wait(400)
  const a = await metaOf()
  check('深链 /zip-compress 直达工具页', a.path === '/zip-compress', a.path)
  check('运行时标题为该工具中文标题', a.title === '压缩为 ZIP · LocalForge 本地工坊', a.title)
  check('运行时 description / keywords 已按路由更新', a.desc.includes('打包') && a.keywords.includes('zip'), a.desc.slice(0, 40))
  check('canonical 与 og:url 一致', a.canonical === 'https://lf.yunlou.net.cn/zip-compress' && a.ogUrl === a.canonical, a.canonical)
  check('JSON-LD 为 WebApplication + BreadcrumbList', !!a.ld && a.ld['@graph'].some((x) => x['@type'] === 'BreadcrumbList'))
  check('Vue 挂载后静态外壳已移除（无重复内容）', a.shell === false)

  // SPA 导航（不刷新页面）也应更新 head
  await page.evaluate(() => {
    history.pushState({}, '', '/doc-unlock')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await wait(600)
  const b = await metaOf()
  check('SPA 切换后标题/描述/canonical 同步', b.path === '/doc-unlock' && b.title.includes('文档解锁') && b.desc.includes('文档保护') && b.canonical.endsWith('/doc-unlock'), `${b.title} | ${b.canonical}`)

  // 切换语言：标题随语言变化、canonical 不变
  await page.evaluate(() => {
    localStorage.setItem('lf-locale', 'en')
  })
  await page.reload({ waitUntil: 'networkidle0' })
  await wait(500)
  const c = await metaOf()
  check('英文环境下标题本地化且无中文', c.title.includes('Document Unlock') && !/[\u4e00-\u9fff]/.test(c.title), c.title)
  check('英文环境下 description 本地化', c.desc.includes('browser') && !/[\u4e00-\u9fff]/.test(c.desc), c.desc.slice(0, 60))
  check('英文环境下 canonical 保持', c.canonical === 'https://lf.yunlou.net.cn/doc-unlock', c.canonical)

  // 旧 hash 深链兼容：/#/ocr → /ocr
  await page.goto(BASE + '#/ocr', { waitUntil: 'networkidle0' })
  await wait(400)
  const d = await metaOf()
  check('旧 #/ 深链自动改写为干净路径', d.path === '/ocr' && d.canonical === 'https://lf.yunlou.net.cn/ocr', d.path)
  check('旧 #/ 深链落到正确页面', /OCR/i.test(d.title), d.title)

  // 首页
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(400)
  const e = await metaOf()
  check('首页 canonical 指向根路径', e.canonical === 'https://lf.yunlou.net.cn/', e.canonical)
  check('首页 JSON-LD 含 WebSite + WebApplication', !!e.ld && e.ld['@graph'].some((x) => x['@type'] === 'WebSite') && e.ld['@graph'].some((x) => x['@type'] === 'WebApplication'))
} finally {
  await browser.close()
}

if (failed) {
  console.error(`\nSEO e2e 失败 ${failed} 项`)
  process.exit(1)
}
console.log(`\nSEO e2e 全部通过（${results.length} 项）`)
