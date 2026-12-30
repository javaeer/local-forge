// 切片二：三套骨架（A 文件处理 / B 工作台 / C 沉浸阅读）桌面与移动端验收。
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
  const goto = async (path, waitUntil = 'networkidle0') => {
    await page.goto(new URL(path, BASE).href, { waitUntil, timeout: 60000 })
    await wait(180)
  }

  // ---------- 骨架 A：1120px 左右分栏、空状态禁用主按钮、移动参数抽屉 + 吸底主操作 ----------
  await page.setViewport({ width: 1440, height: 900 })
  for (const path of ['/zip-compress', '/pdf-compress', '/image-convert']) {
    await goto(path)
    const a = await page.evaluate(() => {
      const grid = document.querySelector('.content.sk-A .a-grid')
      const submit = document.querySelector('.content.sk-A .a-submit')
      return {
        grid: !!grid,
        cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0,
        disabled: submit ? submit.disabled : null,
        empty: !!document.querySelector('.content.sk-A .empty-state'),
      }
    })
    check(`A 骨架桌面 ${path}：两栏 + 空状态禁用主按钮`,
      a.grid && a.cols === 2 && a.disabled === true && a.empty, JSON.stringify(a))
  }
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  for (const path of ['/zip-compress', '/pdf-compress', '/image-convert']) {
    await goto(path)
    const m = await page.evaluate(() => ({
      params: getComputedStyle(document.querySelector('.a-params')).display,
      summary: getComputedStyle(document.querySelector('.param-summary')).display,
      sticky: getComputedStyle(document.querySelector('.sticky-action')).display,
    }))
    check(`A 骨架手机 ${path}：参数收起 + 吸底主操作`,
      m.params === 'none' && m.summary === 'flex' && m.sticky === 'flex', JSON.stringify(m))
  }
  await goto('/zip-compress')
  await page.evaluate(() => document.querySelector('.param-summary').click())
  await wait(120)
  const sheetOpen = await page.evaluate(() => !!document.querySelector('.mobile-sheet-mask'))
  check('A 骨架手机：参数 Bottom Sheet 可打开', sheetOpen)
  await page.keyboard.press('Escape')
  await wait(120)
  check('A 骨架手机：Bottom Sheet Esc 关闭', await page.evaluate(() => !document.querySelector('.mobile-sheet-mask')))

  // ---------- 骨架 B：铺满主区、平板两栏、手机 Segmented 切换 ----------
  await page.setViewport({ width: 1440, height: 900 })
  for (const path of ['/wechat-article', '/text', '/qr-code']) {
    await goto(path)
    const b = await page.evaluate(() => {
      const c = document.querySelector('.content.sk-B')
      return { has: !!c, pad: c ? getComputedStyle(c).padding : '', flush: c ? c.classList.contains('content--flush') : false }
    })
    check(`B 骨架桌面 ${path}：铺满无 1080px 死锁`, b.has && (b.flush ? b.pad === '0px' : true), JSON.stringify(b))
  }
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  for (const path of ['/wechat-article', '/text', '/qr-code']) {
    await goto(path)
    const info = await page.evaluate(() => {
      const bar = document.querySelector('.b-pane-tabs')
      return {
        tabs: bar ? getComputedStyle(bar).display : 'none',
        count: bar ? bar.querySelectorAll('.seg button').length : 0,
        labels: bar ? [...bar.querySelectorAll('.seg button')].map((b) => b.textContent.trim()) : [],
      }
    })
    await page.evaluate(() => document.querySelector('.b-pane-tabs .seg button:nth-child(2)').click())
    await wait(120)
    const pane = await page.evaluate(() => {
      const el = document.querySelector('.content.sk-B')
      const shown = [...document.querySelectorAll('.content.sk-B .split > .pane, .content.sk-B .qr-grid > .panel, .content.sk-B .io > .field')]
        .filter((x) => getComputedStyle(x).display !== 'none')
      return { pane: el?.dataset.pane, shown: shown.length, h: shown.reduce((m, x) => Math.max(m, x.getBoundingClientRect().height), 0) }
    })
    check(`B 骨架手机 ${path}：只有真实存在的分栏 Tab（无空白属性 Tab）`,
      info.tabs === 'flex' && info.count === 2, JSON.stringify(info))
    check(`B 骨架手机 ${path}：Segmented 切换后分栏有内容`,
      pane.pane === 'preview' && pane.shown === 1 && pane.h > 40, JSON.stringify(pane))
  }

  // ---------- 骨架 C：目录 + 36em 正文、行高 1.85、吸顶工具条、移动目录抽屉（不隐藏正文）、偏好持久化 ----------
  await page.setViewport({ width: 1440, height: 900 })
  for (const path of ['/bencao', '/classics', '/tcmbooks']) {
    await goto(path, 'domcontentloaded')
    // 阅读页数据异步载入：显式等正文渲染，避免 CI 慢机上取到空壳（cols/lh 为 0）
    await page.waitForSelector('.content.sk-C .reader', { timeout: 15000 }).catch(() => {})
    await page.waitForFunction(() => !!document.querySelector('.content.sk-C .piece-body'), { timeout: 15000 }).catch(() => {})
    const c = await page.evaluate(() => {
      const reader = document.querySelector('.content.sk-C .reader')
      const body = document.querySelector('.content.sk-C .piece-body')
      const before = getComputedStyle(document.body, '::before')
      const bar = document.querySelector('.content.sk-C .reader-toolbar')
      return {
        cols: reader ? getComputedStyle(reader).gridTemplateColumns.split(' ').length : 0,
        lh: body ? parseFloat(getComputedStyle(body).lineHeight) / parseFloat(getComputedStyle(body).fontSize) : 0,
        aurora: before.content,
        hasBar: !!bar,
        sticky: bar ? getComputedStyle(bar).position : '',
      }
    })
    check(`C 骨架桌面 ${path}：目录 + 正文 + 1.85 行高 + 吸顶工具条 + 无极光/网格伪元素`,
      c.cols === 2 && c.lh >= 1.84 && (c.aurora === 'none' || c.aurora === 'normal') && c.hasBar && c.sticky === 'sticky', JSON.stringify(c))
  }
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await goto('/bencao', 'domcontentloaded')
  await page.waitForSelector('.content.sk-C .piece-body', { timeout: 15000 }).catch(() => {})
  const c0 = await page.evaluate(() => ({
    toggle: getComputedStyle(document.querySelector('.reader-toolbar .c-toc-toggle')).display,
    toc: getComputedStyle(document.querySelector('.reader .toc')).display,
    piece: getComputedStyle(document.querySelector('.reader .piece')).display,
    pieceH: document.querySelector('.reader .piece')?.getBoundingClientRect().height || 0,
  }))
  check('C 骨架手机：目录默认收起、首屏直读正文', c0.toggle === 'flex' && c0.toc === 'none' && c0.pieceH > 200, JSON.stringify(c0))
  await page.evaluate(() => document.querySelector('.reader-toolbar .c-toc-toggle').click())
  await wait(200)
  const c1 = await page.evaluate(() => {
    const sheet = document.querySelector('[data-testid="reader-toc-sheet"]')
    const piece = document.querySelector('.reader .piece')
    return {
      open: !!sheet,
      tocSheet: !!sheet && sheet.querySelectorAll('.toc-item').length > 0,
      pieceVisible: !!piece && getComputedStyle(piece).display !== 'none' && piece.getBoundingClientRect().height > 200,
    }
  })
  check('C 骨架手机：目录抽屉可打开（独立 Bottom Sheet），正文留在底层不隐藏', c1.open && c1.tocSheet && c1.pieceVisible, JSON.stringify(c1))
  await page.keyboard.press('Escape')
  await wait(200)
  check('C 骨架手机：目录抽屉 Esc 关闭', await page.evaluate(() => !document.querySelector('[data-testid="reader-toc-sheet"]')))

  // Aa 设置面板：字号与字体同样走移动抽屉，改动写入根级并持久化
  await page.evaluate(() => document.querySelector('.reader-toolbar [data-testid="reader-prefs-btn"]').click())
  await wait(200)
  const cPrefs = await page.evaluate(() => ({
    open: !!document.querySelector('[data-testid="reader-prefs-sheet"]'),
    size: parseFloat(document.documentElement.style.getPropertyValue('--reader-size')) || 0,
  }))
  check('C 骨架手机：Aa 设置抽屉可打开', cPrefs.open && cPrefs.size === 17, JSON.stringify(cPrefs))
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('[data-testid="reader-prefs-sheet"] .rp-step')].find((b) => b.textContent.trim() === 'A+')
    btn?.click()
  })
  await wait(120)
  const c2 = await page.evaluate(() => document.documentElement.style.getPropertyValue('--reader-size'))
  check('C 骨架手机：A+ 字号生效（17 → 18）', cPrefs.size === 17 && c2 === '18px', `${cPrefs.size}px → ${c2}`)
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('[data-testid="reader-prefs-sheet"] .rp-seg button')].find((b) => /宋/.test(b.textContent))
    btn?.click()
  })
  await wait(120)
  check('C 骨架：衬线切换生效', await page.evaluate(() => document.documentElement.getAttribute('data-reader-font') === 'serif'))
  await page.evaluate(() => document.querySelector('[data-testid="reader-prefs-sheet"] .sheet-close')?.click())
  await wait(150)

  // 跨路由：不再清理阅读偏好（应保留），但目录抽屉等瞬时状态不泄漏到下一页
  await goto('/me')
  const leaked = await page.evaluate(() => {
    const el = document.querySelector('.content')
    return {
      toc: el.classList.contains('c-toc-open'),
      sheet: !!document.querySelector('[data-testid="reader-toc-sheet"]'),
      size: document.documentElement.style.getPropertyValue('--reader-size'),
      font: document.documentElement.getAttribute('data-reader-font'),
      pane: el.dataset.pane || '',
      bodyH: document.body.scrollHeight,
    }
  })
  check('跨路由：阅读偏好保留、抽屉不泄漏、正文正常',
    !leaked.toc && !leaked.sheet && leaked.size === '18px' && leaked.font === 'serif' && !leaked.pane && leaked.bodyH > 200, JSON.stringify(leaked))
  // 还原默认偏好，避免影响后续套件
  await page.evaluate(() => { try { localStorage.removeItem('lf-reader-prefs-v1'); localStorage.removeItem('lf-reader-memory-v1'); localStorage.removeItem('lf-reader-notes-v1') } catch {} })
  await page.reload({ waitUntil: 'domcontentloaded' })

  // 复现评审 P0：B 骨架切到「预览」后跳到非 B 页，data-pane 不得残留
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await goto('/qr-code')
  await page.evaluate(() => document.querySelector('.b-pane-tabs .seg button:nth-child(2)').click())
  await wait(120)
  await goto('/me')
  check('跨路由状态复位：B 骨架 data-pane 不残留',
    await page.evaluate(() => !document.querySelector('.content').dataset.pane))

  console.log(`\n结果：${results.length - failed}/${results.length} 通过`)
  if (failed) process.exitCode = 1
} finally {
  await browser.close()
}
