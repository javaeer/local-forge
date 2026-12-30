// 移动端与多视口底线 e2e：320–1920 零溢出、底栏唯一归属、16px 表单、44px 热区、
// 返回滚动恢复、404 <h1>、触屏 DropZone 与底部抽屉。
import puppeteer from 'puppeteer-core'

const BASE = process.env.BASE || 'http://127.0.0.1:4173/'
const results = []
let failed = 0
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/chromium', headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] })
try {
  const page = await browser.newPage()
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch {} })
  const overflow = async () => page.evaluate(() => ({
    s: document.documentElement.scrollWidth, w: document.documentElement.clientWidth,
  }))

  // 320 / 360 / 390 / 600 / 768 / 1024 / 1100 / 1440 / 1920 零横向溢出
  for (const w of [320, 360, 390, 600, 768, 1024, 1100, 1440, 1920]) {
    await page.setViewport({ width: w, height: 820, isMobile: w < 600, hasTouch: w < 600 })
    await page.goto(BASE, { waitUntil: 'networkidle0' })
    await wait(160)
    const r = await overflow()
    check(`${w}px 首页零横向溢出`, r.s <= r.w + 1, `scrollW=${r.s} clientW=${r.w}`)
  }

  // 320px 触屏热区与表单字号（表单页 /text 有真实输入控件）
  await page.setViewport({ width: 320, height: 700, isMobile: true, hasTouch: true })
  await page.goto(new URL('/text', BASE).href, { waitUntil: 'networkidle0' })
  await wait(300)
  const mini = await page.evaluate(() => ({
    fonts: [...document.querySelectorAll('.content input[type="text"], .content input:not([type]), .content textarea, .content select')]
      .map((e) => parseFloat(getComputedStyle(e).fontSize)),
    btns: [...document.querySelectorAll('.content .btn')].map((e) => Math.round(e.getBoundingClientRect().height)),
    ctxBtns: [...document.querySelectorAll('.ctxbar button, .ctxbar a')]
      .filter((e) => e.offsetParent !== null)
      .map((e) => Math.round(e.getBoundingClientRect().height)),
  }))
  check('320px：表单字号 ≥16px', mini.fonts.length > 0 && mini.fonts.every((n) => n >= 16), JSON.stringify(mini.fonts))
  check('320px：内容按钮与顶栏控件 ≥44px',
    mini.btns.every((n) => n >= 44) && mini.ctxBtns.every((n) => n >= 44), JSON.stringify({ btns: mini.btns, ctx: mini.ctxBtns }))
  await page.goto(new URL('/zip-compress', BASE).href, { waitUntil: 'networkidle0' })
  await wait(200)
  check('320px：DropZone 触屏隐藏拖拽文案',
    await page.evaluate(() => getComputedStyle(document.querySelector('.dropzone .dz-main')).display === 'none'))

  // 极简底栏高亮归属：3 格（首页 / 搜索 / 我的）、首页唯一高亮
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  for (const path of ['/']) {
    await page.goto(new URL(path, BASE).href, { waitUntil: 'networkidle0' })
    await wait(200)
    const got = await page.evaluate(() => ({
      path: location.pathname,
      tabs: document.querySelectorAll('.tabbar .tab').length,
      active: [...document.querySelectorAll('.tabbar .tab.active')].map((e) => e.getAttribute('href')),
      tabSearch: !!document.querySelector('.tabbar [data-testid="tabbar-search"]'),
      tabTc: !!document.querySelector('.tabbar [data-testid="tabbar-taskcenter"]'),
      tcTop: !!document.querySelector('.ctx-right [data-testid="task-center-toggle"]')?.offsetParent,
    }))
    check(`${path}：底栏 3 格、首页唯一高亮、任务中心在右上`,
      got.path === '/' && got.tabs === 3 && got.tabSearch && !got.tabTc && got.tcTop && got.active.length === 1 && got.active[0] === '/', JSON.stringify(got))
  }
  // 旧 /spaces 地址不再兼容：直接落 404 视图
  await page.goto(new URL('/spaces/files', BASE).href, { waitUntil: 'networkidle0' })
  await wait(200)
  const nf = await page.evaluate(() => ({ path: location.pathname, h1: (document.querySelector('h1.page-title') || {}).textContent.trim() }))
  check('/spaces/files：旧地址不再兼容，落到 404 视图', nf.path === '/spaces/files' && nf.h1 === '404', JSON.stringify(nf))

  // 工具内页隐藏底栏，顶栏仅显示工具名（无一级空间前缀）
  for (const [path, title] of [
    ['/media-convert', '音视频转换'], ['/hash', '文件哈希校验'], ['/qr-code', '二维码工具箱'],
    ['/text', '文本 / 编码工具箱'], ['/dictionary', '离线词典'], ['/classics', '诗文精选'],
  ]) {
    await page.goto(new URL(path, BASE).href, { waitUntil: 'networkidle0' })
    await wait(180)
    const got = await page.evaluate(() => ({
      tabbar: document.querySelector('.tabbar') ? getComputedStyle(document.querySelector('.tabbar')).display : 'none',
      title: (document.querySelector('.ctxbar .crumb-title') || {}).textContent.trim() || '',
      legacy: !!document.querySelector('.ctxbar .crumb, .ctxbar .crumb-sep'),
    }))
    check(`${path}：隐藏底栏且面包屑仅工具名「${title}」`, got.tabbar === 'none' && !got.legacy && got.title === title, JSON.stringify(got))
  }

  // 404 视图有 h1
  await page.goto(new URL('/nonexistent-xyz', BASE).href, { waitUntil: 'networkidle0' })
  await wait(200)
  check('404：有 h1 且非空白', await page.evaluate(() => {
    const h = document.querySelector('.content h1')
    return !!h && /404/.test(h.textContent)
  }))

  // 返回恢复滚动位置
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(300)
  await page.evaluate(() => window.scrollTo(0, 900))
  await wait(250)
  const before = await page.evaluate(() => window.scrollY)
  await page.evaluate(() => document.querySelector('.pinned-section a[href="/batch"], .pinned-section a').click())
  await wait(350)
  await page.goBack({ waitUntil: 'networkidle0' })
  await wait(350)
  const after = await page.evaluate(() => window.scrollY)
  check('返回首页恢复滚动位置', before > 300 && after > 300, `${before} → ${after}`)

  // 我的页：偏好设置（语言/主题从顶栏收入我的）
  await page.goto(new URL('/me', BASE).href, { waitUntil: 'networkidle0' })
  await wait(250)
  const me = await page.evaluate(() => ({
    prefTheme: !!document.querySelector('[data-testid="me-theme-toggle"]'),
    chips: document.querySelectorAll('.lang-chip').length,
    offline: !!document.querySelector('.offline'),
    crumb: (document.querySelector('.ctxbar .crumb-title') || {}).textContent.trim() || '',
  }))
  check('我的页：偏好设置含主题与五语 + 离线内核 + 顶栏标题为「我的」',
    me.prefTheme && me.chips === 5 && me.offline && me.crumb === '我的', JSON.stringify(me))
} finally {
  await browser.close()
}

console.log(`\n移动端与多视口 e2e：${results.length - failed}/${results.length} 通过`)
process.exit(failed ? 1 : 0)
