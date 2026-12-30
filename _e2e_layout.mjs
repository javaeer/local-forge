// 布局 / 导航 e2e（F1 形态）：
// 无侧栏、无一级空间（面包屑仅工具名）、顶栏品牌 + 居中搜索 + 右上「语言→主题→任务中心→PRO」、
// 首页最近使用 + 常用工具 + 13 类铺平、移动 3 格底栏 + 右上任务中心（PRO 收入「我的」）。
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
  const noOverflow = async () => {
    const r = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, w: window.innerWidth }))
    return r.s <= r.w + 1 ? null : `scrollW=${r.s} win=${r.w}`
  }

  // ---------- 桌面：无侧栏 + 顶栏三段式 ----------
  await page.setViewport({ width: 1360, height: 900 })
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(400)
  const d = await page.evaluate(() => {
    const s = document.querySelector('.sidebar')
    const ctx = document.querySelector('.ctxbar')
    const brand = document.querySelector('.ctx-brand')
    const right = document.querySelector('.ctx-right')
    const order = right ? [...right.children].map((x) => x.id || x.getAttribute('data-testid') || x.className) : []
    return {
      sb: s ? getComputedStyle(s).display : 'none',
      ctxH: ctx ? Math.round(ctx.getBoundingClientRect().height) : 0,
      brand: (document.querySelector('.ctx-word') || brand)?.textContent.replace(/\s+/g, '') || '',
      brandClipped: brand ? brand.scrollWidth > brand.clientWidth + 1 : true,
      search: !!document.querySelector('.shell-search'),
      searchText: (document.querySelector('.shell-search span') || {}).textContent || '',
      order,
      homeBlocks: [...document.querySelectorAll('.home-f1 > *')].map((x) => x.className || x.id),
      pins: document.querySelectorAll('.pin-card').length,
      cats: document.querySelectorAll('.cat').length,
      cards: document.querySelectorAll('.t-card').length,
      taskCards: document.querySelectorAll('.task-card').length,
      spaceCards: document.querySelectorAll('.space-card').length,
      anchors: document.querySelectorAll('.cat-anchors button').length,
      hasLayoutToggle: !!document.querySelector('[data-testid=layout-toggle]'),
      lfLayout: localStorage.getItem('lf-layout'),
      tabbar: document.querySelector('.tabbar') ? getComputedStyle(document.querySelector('.tabbar')).display : 'none',
    }
  })
  check('桌面：无侧栏', d.sb === 'none', d.sb)
  check('桌面：顶栏品牌字标完整', d.brand === 'LocalForge' && !d.brandClipped, JSON.stringify({ brand: d.brand, clipped: d.brandClipped }))
  check('桌面：顶栏含居中搜索入口', d.search && !!d.searchText, d.searchText)
  check('桌面：右上顺序为 语言 → 主题 → 任务中心（Pro 追加 PRO）',
    d.order[0] === 'locale-wrap' && d.order[1] === 'theme-toggle' && d.order.length >= 3, d.order.join(' '))
  check('桌面：首页无旧任务卡 / 空间卡，常用 7 项', d.taskCards === 0 && d.spaceCards === 0 && d.pins === 7, JSON.stringify({ pins: d.pins, task: d.taskCards, space: d.spaceCards }))
  check('桌面：13 类 72 道工序铺平 + 分类锚点', d.cats === 13 && d.cards === 72 && d.anchors === 13, JSON.stringify({ cats: d.cats, cards: d.cards, anchors: d.anchors }))
  check('桌面：首页区块顺序（最近使用 → 常用工具 → 分类）',
    d.homeBlocks.includes('recent-hero') && d.homeBlocks.indexOf('recent-hero') < d.homeBlocks.indexOf('pinned-section') &&
    d.homeBlocks.indexOf('pinned-section') < d.homeBlocks.indexOf('cats'), d.homeBlocks.join(' > '))
  check('桌面：极简顶栏不折行（≤60px）', d.ctxH > 0 && d.ctxH <= 60, `ctxH=${d.ctxH}`)
  check('桌面：无旧布局开关与 lf-layout 偏好', !d.hasLayoutToggle && d.lfLayout === null, `toggle=${d.hasLayoutToggle} ls=${d.lfLayout}`)
  check('桌面：无底部标签栏', d.tabbar === 'none', d.tabbar)
  check('桌面：零横向溢出', !(await noOverflow()), await noOverflow())

  // 顶栏搜索打开命令面板，键盘导航不跳步
  await page.click('.shell-search')
  await wait(250)
  check('命令面板：点击顶栏搜索打开', await page.evaluate(() => !!document.querySelector('.palette')))
  const idxOf = () => page.evaluate(() => [...document.querySelectorAll('.p-item')].findIndex((e) => e.classList.contains('active')))
  const step0 = await idxOf()
  await page.keyboard.press('ArrowDown')
  await wait(150)
  const step1 = await idxOf()
  check('命令面板：一次 ArrowDown 只前进 1 项', step1 - step0 === 1, `${step0} → ${step1}`)
  await page.type('.p-input input', '媒体'); await wait(200)
  const spHit = await page.evaluate(() => document.querySelectorAll('.p-item').length)
  check('命令面板：分类/工具名「媒体」可检索命中', spHit > 0, `hits=${spHit}`)
  await page.type('.p-input input', '工坊'); await wait(200)
  const legacyHit = await page.evaluate(() => [...document.querySelectorAll('.p-item .p-title')].map((e) => e.textContent.trim()))
  check('命令面板：已取消的一级空间名「工坊」不再作为匹配源', !legacyHit.some((t) => /工坊/.test(t)), `hits=${legacyHit.length}`)
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control')
  await page.keyboard.press('Backspace')
  await page.type('.p-input input', 'ocr'); await wait(200)
  const hit = await page.evaluate(() => (document.querySelector('.p-item .p-title') || {}).textContent || '')
  check('命令面板：搜索 ocr 命中', /OCR/i.test(hit), `首条="${hit}"`)
  await page.keyboard.press('Escape')
  await wait(200)
  check('命令面板：Esc 关闭', await page.evaluate(() => !document.querySelector('.palette')))

  // 快捷键 ⌘K 打开
  await page.keyboard.down('Control'); await page.keyboard.press('KeyK'); await page.keyboard.up('Control')
  await wait(220)
  check('命令面板：⌘K 打开', await page.evaluate(() => !!document.querySelector('.palette')))
  await page.keyboard.press('Escape')
  await wait(150)

  // 主题切换（顶栏按钮）
  const t0 = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
  await wait(250)
  await page.click('[data-testid="theme-toggle"]')
  await wait(350)
  const t1 = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
  check('主题：切换生效', t0 !== t1, `${t0} → ${t1}`)

  // 一级空间已取消：旧 /spaces/:id 链接回落首页
  for (const sp of ['files', 'studio', 'library']) {
    await page.goto(new URL('/spaces/' + sp, BASE).href, { waitUntil: 'networkidle0' })
    await wait(260)
    const info = await page.evaluate(() => ({
      path: location.pathname,
      home: !!document.querySelector('.home-f1'),
      cards: document.querySelectorAll('.t-card').length,
    }))
    check(`旧空间总览 /spaces/${sp}：重定向首页并铺平分类`, info.path === '/' && info.home && info.cards >= 60, JSON.stringify(info))
  }

  // 工具页面包屑只显示工具名，不再出现一级空间前缀
  await page.goto(new URL('/media', BASE).href, { waitUntil: 'networkidle0' })
  await wait(240)
  const crumb = await page.evaluate(() => ({
    title: (document.querySelector('.ctxbar .crumb-title') || {}).textContent.trim() || '',
    old: !!document.querySelector('.ctxbar .crumb, .ctxbar .crumb-sep'),
    ctx: (document.querySelector('.ctxbar') || {}).textContent || '',
  }))
  check('桌面工具页：面包屑仅工具名（无「工坊 /」前缀）',
    !!crumb.title && !crumb.old && !/工坊|创作|书斋/.test(crumb.ctx), JSON.stringify(crumb))

  // ---------- 平板 768×1024：无侧栏、无底栏 ----------
  await page.setViewport({ width: 768, height: 1024 })
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(250)
  const tbl = await page.evaluate(() => ({
    sb: document.querySelector('.sidebar') ? getComputedStyle(document.querySelector('.sidebar')).display : 'none',
    tabbar: document.querySelector('.tabbar') ? getComputedStyle(document.querySelector('.tabbar')).display : 'none',
    brand: ((document.querySelector('.ctx-word') || document.querySelector('.ctx-brand') || {}).textContent || '').replace(/\s+/g, ''),
    search: !!document.querySelector('.shell-search'),
  }))
  check('平板 768×1024：无侧栏且不显示手机底栏', tbl.sb === 'none' && tbl.tabbar === 'none', JSON.stringify(tbl))
  check('平板 768：品牌字标完整 + 顶栏搜索存在', tbl.brand === 'LocalForge' && tbl.search, JSON.stringify(tbl))
  check('平板：零横向溢出', !(await noOverflow()), await noOverflow())

  // ---------- 手机 360×780：3 格底栏 + 顶栏右上任务中心（PRO 收入我的） ----------
  await page.setViewport({ width: 360, height: 780, isMobile: true, hasTouch: true })
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(300)
  const m = await page.evaluate(() => ({
    tabs: document.querySelectorAll('.tabbar .tab').length,
    active: [...document.querySelectorAll('.tabbar .tab.active')].map((e) => e.getAttribute('href')),
    tabSearch: !!document.querySelector('.tabbar [data-testid="tabbar-search"]'),
    ctxH: Math.round(document.querySelector('.ctxbar').getBoundingClientRect().height),
    mark: (document.querySelector('.ctx-mark') || {}).textContent.trim(),
    themeShown: !!document.querySelector('[data-testid="theme-toggle"]')?.offsetParent,
    langShown: !!document.querySelector('[data-testid="locale-toggle"]')?.offsetParent,
    tcShown: !!document.querySelector('[data-testid="task-center-toggle"]')?.offsetParent,
    tcH: Math.round((document.querySelector('[data-testid="task-center-toggle"]') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height),
    tcRight: document.querySelector('[data-testid="task-center-toggle"]')?.closest('.ctx-right') !== null,
    proShown: !!document.querySelector('[data-testid="pro-entry"]')?.offsetParent,
  }))
  check('手机：底栏 3 格（首页 / 搜索 / 我的）且首页高亮',
    m.tabs === 3 && m.tabSearch && m.active.length === 1 && m.active[0] === '/', JSON.stringify(m))
  check('手机：顶栏右上为任务中心（语言/主题隐藏，热区 ≥44px）',
    !m.themeShown && !m.langShown && m.tcShown && m.tcRight && m.tcH >= 44, JSON.stringify(m))
  check('手机：右上角不再常驻 PRO（已移入「我的」）', !m.proShown)
  check('手机：首页显示 LF 徽标', m.mark === 'LF', m.mark)
  check('手机：顶栏不折行（≤52px）', m.ctxH <= 52, `ctxH=${m.ctxH}`)
  check('手机：零横向溢出', !(await noOverflow()), await noOverflow())

  // 顶栏任务中心与底栏搜索格
  await page.evaluate(() => document.querySelector('[data-testid="task-center-toggle"]').click())
  await wait(250)
  check('手机：右上任务中心打开抽屉', await page.evaluate(() => !!document.querySelector('.tc-panel')))
  await page.keyboard.press('Escape')
  await wait(150)
  await page.evaluate(() => document.querySelector('[data-testid="tabbar-search"]').click())
  await wait(250)
  check('手机：底栏搜索格打开命令面板', await page.evaluate(() => !!document.querySelector('.palette')))
  const touchPal = await page.evaluate(() => ({
    path: getComputedStyle(document.querySelector('.palette .p-path') || document.body).display,
    foot: getComputedStyle(document.querySelector('.palette .p-foot') || document.body).display,
    font: getComputedStyle(document.querySelector('.palette input')).fontSize,
  }))
  check('手机：命令面板为触屏形态（无路径/键盘提示、输入 16px）',
    touchPal.path === 'none' && touchPal.foot === 'none' && parseFloat(touchPal.font) >= 16, JSON.stringify(touchPal))
  await page.keyboard.press('Escape')
  await wait(150)

  // 手机「我的」页：偏好设置（主题 + 五语芯片）
  await page.goto(new URL('/me', BASE).href, { waitUntil: 'networkidle0' })
  await wait(250)
  const me = await page.evaluate(() => ({
    tabs: document.querySelectorAll('.tabbar .tab').length,
    active: [...document.querySelectorAll('.tabbar .tab.active')].map((e) => e.getAttribute('href')),
    prefTheme: !!document.querySelector('[data-testid="me-theme-toggle"]'),
    chips: document.querySelectorAll('.lang-chip').length,
    offline: !!document.querySelector('.offline'),
  }))
  check('手机我的页：偏好设置含主题与五语切换 + 离线内核',
    me.tabs === 3 && me.active.length === 1 && me.active[0] === '/me' && me.prefTheme && me.chips === 5 && me.offline, JSON.stringify(me))
  const mePro = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="me-pro-entry"]')
    return el ? { shown: !!el.offsetParent, href: el.getAttribute('href') } : null
  })
  if (mePro) check('手机我的页：Pro 入口已移入「我的」（可见且指向流水线）', mePro.shown && mePro.href === '/recipe-pro', JSON.stringify(mePro))

  const samples = ['/zip-compress', '/image-convert', '/pdf-tools', '/text', '/dictionary', '/qr-code', '/hash', '/wechat-article']
  for (const path of samples) {
    await page.goto(new URL(path, BASE).href, { waitUntil: 'networkidle0' })
    await wait(160)
    const r = await page.evaluate(() => ({
      tabbar: document.querySelector('.tabbar') ? getComputedStyle(document.querySelector('.tabbar')).display : 'none',
      inputFont: [...document.querySelectorAll('.content input[type="text"], .content input:not([type]), .content textarea')]
        .map((e) => parseFloat(getComputedStyle(e).fontSize)),
      back: !!document.querySelector('.ctx-back'),
    }))
    check(`手机 ${path}：内页隐藏底栏、顶栏返回`, r.tabbar === 'none' && r.back, JSON.stringify(r))
    check(`手机 ${path}：输入字号 ≥16px（防 iOS 缩放）`, r.inputFont.every((n) => n >= 16), JSON.stringify(r.inputFont))
  }

  // ---------- 1100px 顶栏不折行 / 1920px 内容宽度释放 ----------
  await page.setViewport({ width: 1100, height: 800 })
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(220)
  const w1100 = await page.evaluate(() => Math.round(document.querySelector('.ctxbar').getBoundingClientRect().height))
  check('1100px：顶栏不折行（≤60px）', w1100 <= 60, `ctxH=${w1100}`)
  await page.setViewport({ width: 1920, height: 1080 })
  await wait(200)
  const w1920 = await page.evaluate(() => Math.round(document.querySelector('.content').getBoundingClientRect().width))
  check('1920px：内容区释放至 1200px（不再锁死 1080）', w1920 > 1080, `contentW=${w1920}`)
} finally {
  await browser.close()
}

console.log(`\n布局 / 导航 e2e：${results.length - failed}/${results.length} 通过`)
process.exit(failed ? 1 : 0)
