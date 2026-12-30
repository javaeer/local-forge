// SEO e2e：静态产物（构建后 dist 下的逐路由 HTML / robots / sitemap / llms）+
// 运行时元数据（history 路由深链、SPA 导航、多语言切换、旧地址不再兼容落 404）。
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
check('dist/zip-compress/index.html 已生成（工序独立静态路由）', zipHtml.length > 1000)
check('静态页标题为该工序专属', zipHtml.includes('<title>压缩为 ZIP · LocalForge 本地工坊</title>'), (zipHtml.match(/<title>([^<]*)/) || [])[1])
check('静态页含专属 description（非首页文案）', /name="description" content="多文件\/文件夹打包，支持 AES 密码、压缩级别/.test(zipHtml))
check('静态页含 canonical', zipHtml.includes('<link rel="canonical" href="https://lf.yunlou.net.cn/zip-compress" />'))
check('静态页含 Open Graph 与 JSON-LD', zipHtml.includes('property="og:title"') && zipHtml.includes('application/ld+json'))
check('静态页内嵌无 JS 可读的语义外壳', zipHtml.includes('id="seo-shell"') && zipHtml.includes('<h1>压缩为 ZIP</h1>'))
check('静态外壳含全站工具内链', zipHtml.includes('href="/ocr"') && zipHtml.includes('href="/bencao"'))
check('旧入口不再生成过渡页（兼容层已清理，仅剩独立工序静态页）',
  !existsSync(join(ROOT, 'dist/archive/index.html')) && !existsSync(join(ROOT, 'dist/pdf/index.html')) && !existsSync(join(ROOT, 'dist/unlock/index.html')))

const homeHtml = read('dist/index.html')
check('首页静态标题已更新', homeHtml.includes('LocalForge 本地工坊 · 纯浏览器本地文件工具箱'))

const robots = read('dist/robots.txt')
check('robots.txt 已产出并声明 sitemap', robots.includes('User-agent: *') && robots.includes('Sitemap: https://lf.yunlou.net.cn/sitemap.xml'))
const sitemap = read('dist/sitemap.xml')
const locCount = (sitemap.match(/<loc>/g) || []).length
check('sitemap.xml 收录全部独立工序路由（无旧工作区入口）', locCount >= 70 && sitemap.includes('<loc>https://lf.yunlou.net.cn/zip-compress</loc>') && sitemap.includes('<loc>https://lf.yunlou.net.cn/doc-unlock</loc>') && !sitemap.includes('<loc>https://lf.yunlou.net.cn/archive</loc>'), `loc=${locCount}`)
check('sitemap.xml 不含 hash 链接', !sitemap.includes('#/'))
check('旧工作区入口不进 sitemap', !sitemap.includes('<loc>https://lf.yunlou.net.cn/archive</loc>') && !sitemap.includes('<loc>https://lf.yunlou.net.cn/unlock</loc>') && !sitemap.includes('<loc>https://lf.yunlou.net.cn/grammar</loc>'))
const llms = read('dist/llms.txt')
check('llms.txt 已产出且只列独立工序 URL', llms.includes('# LocalForge') && llms.includes('/zip-compress') && !llms.includes('https://lf.yunlou.net.cn/archive)'))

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
  check('独立路由深链 /zip-compress 直达', a.path === '/zip-compress' && a.title.includes('压缩为 ZIP'), a.path)
  check('运行时标题为该工序中文标题', a.title === '压缩为 ZIP · LocalForge 本地工坊', a.title)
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

  // 旧地址不再兼容：/archive（原工作区入口）不跳转、不生成过渡页，直接落 404 视图
  await page.goto(BASE + 'archive', { waitUntil: 'networkidle0' })
  await wait(400)
  const d = await page.evaluate(() => ({
    path: location.pathname,
    h1: (document.querySelector('h1.page-title') || {}).textContent.trim(),
    home: !!document.querySelector('.home-f1'),
  }))
  check('旧工作区入口 /archive 不再跳转，落到 404 视图', d.path === '/archive' && d.h1 === '404' && !d.home, JSON.stringify(d))

  // 冷启动首帧：阻断入口脚本，停留在「HTML + 首帧样式已解析、Vue 尚未挂载」时刻
  // （浅色系统下此时不应再是暗色背景，SEO 外壳也不应以裸文本出现）
  {
    const slow = await browser.newPage()
    await slow.setBypassServiceWorker(true)
    await slow.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
    await slow.setRequestInterception(true)
    slow.on('request', (r) => {
      if (/\/assets\/index-[^/]+\.js$/.test(r.url())) r.abort().catch(() => {})
      else r.continue().catch(() => {})
    })
    await slow.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {})
    const pre = await slow.evaluate(() => {
      const shell = document.getElementById('seo-shell')
      return {
        theme: document.documentElement.getAttribute('data-theme'),
        htmlBg: getComputedStyle(document.documentElement).backgroundColor,
        bodyBg: getComputedStyle(document.body).backgroundColor,
        shellDisplay: shell ? getComputedStyle(shell).display : '',
        mounted: !!document.querySelector('.topbar'),
      }
    })
    check('首帧主题在入口脚本执行前已生效（浅色）', pre.theme === 'light' && !pre.mounted, JSON.stringify(pre))
    check('首帧背景为浅色而非暗色', pre.htmlBg === 'rgb(250, 246, 239)' && pre.bodyBg === 'rgb(250, 246, 239)', `${pre.htmlBg} / ${pre.bodyBg}`)
    check('首帧不显示 SEO 外壳裸文本（JS 环境隐藏，挂载后移除）', pre.shellDisplay === 'none', pre.shellDisplay)
    await slow.close()
  }

  // 无 JS 的爬虫视角：静态外壳仍可读、按系统浅色首帧排版
  {
    const nojs = await browser.newPage()
    await nojs.setBypassServiceWorker(true)
    await nojs.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
    await nojs.setJavaScriptEnabled(false)
    await nojs.goto(BASE, { waitUntil: 'networkidle0' })
    const raw = await nojs.evaluate(() => ({
      shell: !!document.getElementById('seo-shell'),
      h1: (document.querySelector('#seo-shell h1') || {}).textContent || '',
      display: getComputedStyle(document.getElementById('seo-shell')).display,
      bg: getComputedStyle(document.body).backgroundColor,
      color: getComputedStyle(document.body).color,
      hasJsClass: document.documentElement.classList.contains('has-js'),
    }))
    check('无 JS 爬虫仍能看到静态外壳与标题', raw.shell && raw.h1.includes('LocalForge') && raw.display !== 'none' && !raw.hasJsClass, JSON.stringify(raw))
    check('无 JS 时首帧背景随系统浅色', raw.bg === 'rgb(250, 246, 239)' && raw.color === 'rgb(42, 29, 18)', `${raw.bg} / ${raw.color}`)
    await nojs.close()
  }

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
