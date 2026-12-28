// 布局 / 导航 e2e（A+C 形态）：
// 单一可折叠侧栏（首页 + 常用固定 + 最近使用）、极简上下文顶栏、3 格底栏、⌘K 命令面板、平台底线。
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

  // ---------- 桌面：单一侧栏默认展开带文字 ----------
  await page.setViewport({ width: 1360, height: 900 })
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(400)
  const d = await page.evaluate(() => {
    const s = document.querySelector('.sidebar')
    const ctx = document.querySelector('.ctxbar')
    const brand = s ? s.querySelector('.sb-head .brand') : null
    const ctxBrand = document.querySelector('.ctx-brand')
    const nav = s ? s.querySelector('.sb-nav') : null
    return {
      sbW: s ? Math.round(s.getBoundingClientRect().width) : 0,
      sbText: s ? getComputedStyle(s.querySelector('.sb-text')).display : 'none',
      spaceBtns: document.querySelectorAll('.sb-space-btn').length,
      sbLinks: document.querySelectorAll('.sb-link').length,
      ctxH: ctx ? Math.round(ctx.getBoundingClientRect().height) : 0,
      hasLayoutToggle: !!document.querySelector('[data-testid=layout-toggle]'),
      lfLayout: localStorage.getItem('lf-layout'),
      tabbar: document.querySelector('.tabbar') ? getComputedStyle(document.querySelector('.tabbar')).display : 'none',
      brand: brand ? brand.textContent.replace(/\s+/g, '') : '',
      brandClipped: brand ? brand.scrollWidth > brand.clientWidth + 1 : true,
      ctxBrandDisplay: ctxBrand ? getComputedStyle(ctxBrand).display : 'none',
      homeFirst: nav ? !!nav.firstElementChild && nav.firstElementChild.classList.contains('sb-home') : false,
      homeInSpace: [...document.querySelectorAll('.sb-space-body a')].some((a) => a.getAttribute('href') === '/'),
      pinnedCap: (document.querySelector('.sb-nav .sb-group') || {}).textContent || '',
      pinnedPaths: [...document.querySelectorAll('.sb-nav .sb-link')].map((a) => a.getAttribute('href')),
      spaceCrumb: !!document.querySelector('.crumbs .crumb'),
      crumbTitle: (document.querySelector('.crumbs .crumb-title') || {}).textContent || '',
    }
  })
  check('桌面：唯一侧栏默认展开 220px 带文字', d.sbW >= 200 && d.sbW <= 240 && d.sbText !== 'none', JSON.stringify(d))
  check('桌面：常用固定 7 项 + 无空间树', d.spaceBtns === 0 && d.sbLinks === 7 && d.pinnedCap === '常用工具' && d.pinnedPaths.includes('/hash'),
    `spaces=${d.spaceBtns} links=${d.sbLinks} cap=${d.pinnedCap} paths=${d.pinnedPaths.join(',')}`)
  check('桌面：品牌字标完整（折叠按钮纯图标，不再挤断成 Loc）', d.brand === 'LocalForge' && !d.brandClipped, JSON.stringify({ brand: d.brand, clipped: d.brandClipped }))
  check('桌面：不重复 logo（LF 徽标仅在手机侧栏隐藏时出现）', d.ctxBrandDisplay === 'none', d.ctxBrandDisplay)
  check('桌面：首页为一级入口（侧栏首位、不挂在工坊分组下、面包屑无「工坊 /」）',
    d.homeFirst && !d.homeInSpace && !d.spaceCrumb && d.crumbTitle === '首页',
    JSON.stringify({ homeFirst: d.homeFirst, homeInSpace: d.homeInSpace, spaceCrumb: d.spaceCrumb, crumbTitle: d.crumbTitle }))
  check('桌面：极简顶栏不折行（≤52px）', d.ctxH > 0 && d.ctxH <= 52, `ctxH=${d.ctxH}`)
  check('桌面：无旧布局开关与 lf-layout 偏好', !d.hasLayoutToggle && d.lfLayout === null, `toggle=${d.hasLayoutToggle} ls=${d.lfLayout}`)
  check('桌面：无底部标签栏', d.tabbar === 'none', d.tabbar)
  check('桌面：零横向溢出', !(await noOverflow()), await noOverflow())

  // 折叠态：64px，仅 7 常用图标 + 搜索，文案隐藏
  await page.click('[data-testid="sidebar-collapse"]')
  await wait(250)
  const c = await page.evaluate(() => {
    const s = document.querySelector('.sidebar')
    const btn = document.querySelector('[data-testid="sidebar-collapse"]')
    const icons = [...document.querySelectorAll('.sb-link > i:first-child')]
      .filter((x) => getComputedStyle(x).display !== 'none')
    return {
      w: Math.round(s.getBoundingClientRect().width),
      txt: getComputedStyle(s.querySelector('.sb-text')).display,
      icons: icons.length,
      links: document.querySelectorAll('.sb-link').length,
      btnW: Math.round(btn.getBoundingClientRect().width),
      btnH: Math.round(btn.getBoundingClientRect().height),
      title: btn.getAttribute('title'),
      allTextHidden: [...s.querySelectorAll('.sb-text')].every((el) => getComputedStyle(el).display === 'none'),
      sbScrollW: s.scrollWidth, sbClientW: s.clientWidth,
    }
  })
  check('折叠态：64px 且文案隐藏', c.w <= 66 && c.txt === 'none', JSON.stringify(c))
  check('折叠态：保留 7 常用图标且文案隐藏', c.icons === 7 && c.links === 7, JSON.stringify(c))
  check('折叠态：展开按钮 ≥44×44 且含 title', c.btnW >= 44 && c.btnH >= 44 && !!c.title, JSON.stringify(c))
  check('折叠态：全部文案隐藏（含首页 / PRO 卡片）且侧栏无横向溢出',
    c.allTextHidden && c.sbScrollW <= c.sbClientW + 1, JSON.stringify({ allTextHidden: c.allTextHidden, scrollW: c.sbScrollW, clientW: c.sbClientW }))
  const head = await page.evaluate(() => {
    const h = document.querySelector('.sb-head')
    return {
      scrollW: h.scrollWidth, clientW: h.clientWidth,
      kids: [...h.children].map((k) => Math.round(k.getBoundingClientRect().width)),
      sidebarW: Math.round(document.querySelector('.sidebar').getBoundingClientRect().width),
    }
  })
  check('折叠态：sb-head 不横向溢出（品牌 44 + 折叠按钮 44 纵向堆叠）',
    head.scrollW <= head.clientW + 1 && head.kids.every((w) => w <= 44) && head.sidebarW <= 66, JSON.stringify(head))
  await page.keyboard.press('BracketLeft')
  await wait(250)
  check('折叠态：[ 键可展开侧栏', await page.evaluate(() => document.querySelector('.sidebar').getBoundingClientRect().width > 200))

  // 命令面板：⌘K 唯一入口，键盘导航不跳步
  await page.keyboard.down('Control'); await page.keyboard.press('KeyK'); await page.keyboard.up('Control')
  await wait(250)
  check('命令面板：⌘K 打开', await page.evaluate(() => !!document.querySelector('.palette')))
  const idxOf = () => page.evaluate(() => [...document.querySelectorAll('.p-item')].findIndex((e) => e.classList.contains('active')))
  const step0 = await idxOf()
  await page.keyboard.press('ArrowDown')
  await wait(150)
  const step1 = await idxOf()
  check('命令面板：一次 ArrowDown 只前进 1 项', step1 - step0 === 1, `${step0} → ${step1}`)
  await page.type('.p-input input', '工坊'); await wait(200)
  const spHit = await page.evaluate(() => document.querySelectorAll('.p-item').length)
  check('命令面板：空间名「工坊」可检索命中', spHit > 0, `hits=${spHit}`)
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control')
  await page.keyboard.press('Backspace')
  await page.type('.p-input input', 'ocr'); await wait(200)
  const hit = await page.evaluate(() => (document.querySelector('.p-item .p-title') || {}).textContent || '')
  check('命令面板：搜索 ocr 命中', /OCR/i.test(hit), `首条="${hit}"`)
  await page.keyboard.press('Escape')
  await wait(200)
  check('命令面板：Esc 关闭', await page.evaluate(() => !document.querySelector('.palette')))

  // 主题切换（侧栏按钮）
  const t0 = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
  await page.click('[data-testid="theme-toggle"]')
  await wait(150)
  const t1 = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
  check('主题：切换生效', t0 !== t1, `${t0} → ${t1}`)

  // 三个空间总览页
  for (const sp of ['files', 'studio', 'library']) {
    await page.goto(new URL('/spaces/' + sp, BASE).href, { waitUntil: 'networkidle0' })
    await wait(220)
    const info = await page.evaluate(() => ({
      h1: (document.querySelector('h1.page-title') || {}).textContent.trim(),
      cards: document.querySelectorAll('.tool-card').length,
    }))
    check(`空间总览 /spaces/${sp}：有标题与工具卡片`, !!info.h1 && info.cards > 0, JSON.stringify(info))
  }

  // ---------- 平板 768×1024：侧栏，无底栏 ----------
  await page.setViewport({ width: 768, height: 1024 })
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(250)
  const tbl = await page.evaluate(() => ({
    sb: getComputedStyle(document.querySelector('.sidebar')).display,
    tabbar: document.querySelector('.tabbar') ? getComputedStyle(document.querySelector('.tabbar')).display : 'none',
    sbW: Math.round(document.querySelector('.sidebar').getBoundingClientRect().width),
    brand: (() => { const b = document.querySelector('.sb-head .brand'); return b ? b.textContent.replace(/\s+/g, '') : '' })(),
    brandClipped: (() => { const b = document.querySelector('.sb-head .brand'); return b ? b.scrollWidth > b.clientWidth + 1 : true })(),
  }))
  check('平板 768×1024：走窄侧栏而非手机底栏', tbl.sb !== 'none' && tbl.tabbar === 'none', JSON.stringify(tbl))
  check('平板 768：窄侧栏 200px 仍能装下完整字标', tbl.sbW >= 190 && tbl.brand === 'LocalForge' && !tbl.brandClipped, JSON.stringify({ sbW: tbl.sbW, brand: tbl.brand, clipped: tbl.brandClipped }))
  check('平板：零横向溢出', !(await noOverflow()), await noOverflow())

  // ---------- 手机 360×780：极简底栏 3 格 + 唯一高亮 + 平台底线 ----------
  await page.setViewport({ width: 360, height: 780, isMobile: true, hasTouch: true })
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(300)
  const m = await page.evaluate(() => ({
    tabs: document.querySelectorAll('.tabbar .tab').length,
    active: [...document.querySelectorAll('.tabbar .tab.active')].map((e) => e.getAttribute('href')),
    tabSearch: !!document.querySelector('.tabbar [data-testid="tabbar-search"]'),
    search: !!document.querySelector('.ctxbar [data-testid="mobile-search"]'),
    more: !!document.querySelector('[data-testid="more-toggle"]'),
    ctxH: Math.round(document.querySelector('.ctxbar').getBoundingClientRect().height),
    brand: (document.querySelector('.ctx-brand') || {}).textContent.trim(),
    brandShown: (() => { const b = document.querySelector('.ctx-brand'); return b ? getComputedStyle(b).display !== 'none' : false })(),
  }))
  check('手机：底栏 3 格极简导航（首页唯一高亮 + 搜索格）', m.tabs === 3 && m.tabSearch && m.active.length === 1 && m.active[0] === '/', JSON.stringify(m))
  check('手机：顶栏含搜索与更多入口、首页显示 LF', m.search && m.more && m.brand === 'LF', JSON.stringify(m))
  check('手机：侧栏隐藏时 LF 徽标作为唯一品牌可见', m.brandShown, JSON.stringify({ brandShown: m.brandShown }))
  check('手机：顶栏不折行（≤52px）', m.ctxH <= 52, `ctxH=${m.ctxH}`)
  check('手机：零横向溢出', !(await noOverflow()), await noOverflow())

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

  // 更多抽屉与移动端搜索
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(200)
  await page.evaluate(() => document.querySelector('[data-testid="more-toggle"]').click())
  await wait(200)
  check('手机：更多抽屉含搜索/语言/主题', await page.evaluate(() =>
    !!document.querySelector('.more-sheet') && document.querySelectorAll('.more-sheet .sheet-item').length >= 4 &&
    document.querySelectorAll('.more-sheet .sheet-langs button').length === 5))
  await page.keyboard.press('Escape')
  await wait(150)
  await page.evaluate(() => document.querySelector('[data-testid="mobile-search"]').click())
  await wait(200)
  check('手机：顶栏搜索打开命令面板', await page.evaluate(() => !!document.querySelector('.palette')))
  await page.keyboard.press('Escape')
  await wait(150)
  await page.evaluate(() => document.querySelector('[data-testid="tabbar-search"]').click())
  await wait(200)
  check('手机：底栏搜索格打开命令面板', await page.evaluate(() => !!document.querySelector('.palette')))
  const touchPal = await page.evaluate(() => ({
    path: getComputedStyle(document.querySelector('.palette .p-path') || document.body).display,
    foot: getComputedStyle(document.querySelector('.palette .p-foot') || document.body).display,
    font: getComputedStyle(document.querySelector('.palette input')).fontSize,
  }))
  check('手机：命令面板为触屏形态（无路径/键盘提示、输入 16px）',
    touchPal.path === 'none' && touchPal.foot === 'none' && parseFloat(touchPal.font) >= 16, JSON.stringify(touchPal))
  await page.keyboard.press('Escape')

  // ---------- 1100px 顶栏不折行 / 1920px 内容宽度释放 ----------
  await page.setViewport({ width: 1100, height: 800 })
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(220)
  const w1100 = await page.evaluate(() => Math.round(document.querySelector('.ctxbar').getBoundingClientRect().height))
  check('1100px：顶栏不折行（≤52px）', w1100 <= 52, `ctxH=${w1100}`)
  await page.setViewport({ width: 1920, height: 1080 })
  await wait(200)
  const w1920 = await page.evaluate(() => Math.round(document.querySelector('.content').getBoundingClientRect().width))
  check('1920px：内容区释放至 1200px（不再锁死 1080）', w1920 > 1080, `contentW=${w1920}`)
} finally {
  await browser.close()
}

console.log(`\n布局 / 导航 e2e：${results.length - failed}/${results.length} 通过`)
process.exit(failed ? 1 : 0)
