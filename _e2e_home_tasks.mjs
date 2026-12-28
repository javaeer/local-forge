// 首页结构 e2e（F1）：本地工坊标识 / 最近使用 / 常用 7 项 / 13 类 63 卡铺平 /
// 分类锚点 / 五语本地化 / 零跨域。
import puppeteer from 'puppeteer-core'
import { TOOL_COUNT } from './src/lib/formats.js'

const BASE = process.env.BASE || 'http://127.0.0.1:4173/'
const ORIGIN = new URL(BASE).origin
const RE_KEY_LEAK = /\b(shell|task|home|ui)\.[a-z]/i
const results = []
let failed = 0
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
})
try {
  const page = await browser.newPage()
  try { await page.setBypassServiceWorker(true) } catch { /* 老版本 Puppeteer 不提供 */ }
  await page.setViewport({ width: 1360, height: 1000 })
  const crossOrigin = []
  page.on('request', (req) => {
    try {
      const u = new URL(req.url())
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        if (u.origin !== ORIGIN) crossOrigin.push(u.href)
      }
    } catch { /* data/blob/about 忽略 */ }
  })

  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await page.evaluate(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch {} })
  await page.reload({ waitUntil: 'networkidle0' })
  await wait(450)

  /* 1) 首屏区块与标识 */
  const home = await page.evaluate(() => ({
    mark: (document.querySelector('.workshop-mark') || {}).textContent.trim() || '',
    blocks: [...document.querySelectorAll('.home-f1 > *')].map((x) => x.className || x.id),
    pins: [...document.querySelectorAll('.pinned-section .pin-card')].map((a) => a.getAttribute('href')),
    pinTitles: [...document.querySelectorAll('.pinned-section .pin-card b')].map((b) => b.textContent.trim()),
    cats: document.querySelectorAll('#cats .cat').length,
    cards: document.querySelectorAll('#cats .t-card').length,
    anchors: document.querySelectorAll('.cat-anchors button').length,
    taskboard: document.querySelectorAll('.task-board, .task-card, .space-card').length,
  }))
  check('首页：本地工坊标识存在且强化', /本地工坊/.test(home.mark) && /100%/.test(home.mark), home.mark)
  check('首页：最近使用位于常用工具之前', home.blocks.includes('recent-hero') &&
    home.blocks.indexOf('recent-hero') < home.blocks.indexOf('pinned-section'), home.blocks.join(' > '))
  check('首页：常用 7 项且含批处理工作台', home.pins.length === 7 &&
    home.pins.some((h) => h && h.startsWith('/batch')) && home.pinTitles.every((t) => !RE_KEY_LEAK.test(t)),
    home.pins.join(' | '))
  check(`首页：13 类 ${TOOL_COUNT} 张工序卡全部铺平`, home.cats === 13 && home.cards === TOOL_COUNT && home.anchors === 13,
    `cats=${home.cats} cards=${home.cards} anchors=${home.anchors}`)
  check('首页：旧任务卡与空间卡已移除', home.taskboard === 0, `legacy=${home.taskboard}`)

  /* 2) 常用工具卡直达路由 */
  await page.evaluate(() => document.querySelector('.pinned-section .pin-card').click())
  await wait(500)
  const routed = await page.evaluate(() => ((location.hash && location.hash !== '#/') ? location.hash.replace(/^#/, '').split('?')[0] : location.pathname))
  check('首页：点击常用工具卡直达工具', routed === '/batch', routed)

  /* 3) 分类锚点跳转 */
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(300)
  const beforeY = await page.evaluate(() => window.scrollY)
  await page.evaluate(() => document.querySelector('.cat-anchors button').click())
  await wait(600)
  const anchorOk = await page.evaluate((y0) => window.scrollY > y0 || document.querySelector('#cats').getBoundingClientRect().top < 200, beforeY)
  check('首页：分类锚点可跳转', anchorOk, `scrollY ${beforeY} → ${await page.evaluate(() => window.scrollY)}`)

  /* 4) 五语切换：首页标识 / 区段标题 / 卡片标题本地化 */
  const cases = [
    { loc: 'zh-CN', name: '中文', mark: /本地工坊/, pinned: /常用工具/ },
    { loc: 'en', name: 'English', mark: /Local Workshop/, pinned: /Pinned tools/ },
    { loc: 'ja-JP', name: '日本語', mark: /ローカル工房/, pinned: /よく使うツール/ },
    { loc: 'ko-KR', name: '한국어', mark: /로컬 공방/, pinned: /자주 쓰는 도구/ },
    { loc: 'es-ES', name: 'Español', mark: /Taller local/, pinned: /Herramientas fijas/ },
  ]
  for (const c of cases) {
    await page.evaluate((l) => localStorage.setItem('lf-locale', l), c.loc)
    await page.reload({ waitUntil: 'networkidle0' })
    await wait(350)
    const got = await page.evaluate(() => ({
      lang: document.documentElement.getAttribute('lang'),
      mark: (document.querySelector('.workshop-mark') || {}).textContent.trim() || '',
      pinned: (document.querySelector('.pinned-section .sec-head h2') || {}).textContent.trim() || '',
      cards: [...document.querySelectorAll('#cats .t-card h3')].map((e) => e.textContent.trim()),
      search: (document.querySelector('.shell-search span') || {}).textContent.trim() || '',
    }))
    check(`首页：${c.name} 语言生效`, got.lang === c.loc, got.lang)
    check(`首页：${c.name} 标识与常用工具标题本地化`, c.mark.test(got.mark) && c.pinned.test(got.pinned), `${got.mark} / ${got.pinned}`)
    check(`首页：${c.name} 无 key 泄漏`, !RE_KEY_LEAK.test([got.mark, got.pinned, got.search, ...got.cards].join(' ')),
      [got.mark, got.pinned, got.search].join(' | '))
  }

  /* 5) 零跨域 */
  const externals = [...new Set(crossOrigin)]
  check('首页：零跨域请求', externals.length === 0, externals.slice(0, 3).join(' '))
} finally {
  await browser.close()
}

console.log(`\n===== 首页结构 e2e：${results.length - failed}/${results.length} 通过 =====`)
if (failed) { console.log(`失败 ${failed} 项`); process.exit(1) }
