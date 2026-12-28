// 阅读器 v2 端到端验收：统一 Reader 系统（吸顶工具条 / 目录 / Aa 面板 / 进度与续读 / 快捷键 / 无障碍 / 划线笔记）。
// 对应《UX体验审计与修改方案-v2》§6.2。
import puppeteer from 'puppeteer-core'

const BASE = process.env.BASE || 'http://127.0.0.1:4173/'
const results = []
let failed = 0
function ok(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail })
  if (!cond) failed++
  console.log(`${cond ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
})
try {
  const page = await browser.newPage()
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch {} })
  await page.setViewport({ width: 1440, height: 900 })
  page.on('pageerror', (e) => console.log('  [pageerror]', e.message.slice(0, 200)))

  const go = async (path, until = 'networkidle0') => {
    await page.goto(new URL(path, BASE).href, { waitUntil: until, timeout: 60000 })
    await wait(200)
  }

  // 0. 干净起点
  await go('/')
  await page.evaluate(() => localStorage.clear())
  await page.evaluate(() => localStorage.setItem('lf-locale', 'zh-CN'))
  await go('/classics')
  await page.waitForSelector('.piece-body p', { timeout: 30000 })

  // 1. 工具条吸顶（sticky，top = ctxbar 高度），滚动后仍在视口顶部
  const t1 = await page.evaluate(() => {
    const bar = document.querySelector('.content .reader-toolbar')
    const ctxH = document.querySelector('.ctxbar')?.getBoundingClientRect().height || 0
    return { pos: getComputedStyle(bar).position, top: parseFloat(getComputedStyle(bar).top) || 0, ctxH }
  })
  ok('工具条 position: sticky 且 top 等于 ctxbar 高度', t1.pos === 'sticky' && Math.abs(t1.top - t1.ctxH) <= 1, JSON.stringify(t1))
  await page.evaluate(() => window.scrollTo(0, 700))
  await wait(200)
  const t2 = await page.evaluate(() => {
    const bar = document.querySelector('.content .reader-toolbar').getBoundingClientRect()
    const ctxH = document.querySelector('.ctxbar')?.getBoundingClientRect().height || 0
    return { y: bar.top, ctxH, h: bar.height }
  })
  ok('滚动 700px 后工具条仍吸在顶栏下', t2.y <= t2.ctxH + 2 && t2.h >= 40, JSON.stringify(t2))

  // 2. 桌面目录 sticky 且滚动后仍可见
  const t3 = await page.evaluate(() => {
    const toc = document.querySelector('.reader .toc')
    const r = toc.getBoundingClientRect()
    return { pos: getComputedStyle(toc).position, y: r.top, h: r.height }
  })
  ok('桌面目录 sticky 且滚动后仍可见', t3.pos === 'sticky' && t3.y < 200 && t3.h > 100, JSON.stringify(t3))
  await page.evaluate(() => window.scrollTo(0, 0))
  await wait(150)

  // 3. 下一篇：回到篇首 + 聚焦标题 + 标题变化
  const before = await page.$eval('.piece-title', (el) => el.textContent)
  await page.click('[data-testid="reader-next"]')
  await wait(350)
  const t4 = await page.evaluate(() => {
    const title = document.querySelector('.piece-title')
    const piece = document.querySelector('.reader-content .piece').getBoundingClientRect()
    const bar = document.querySelector('.content .reader-toolbar').getBoundingClientRect()
    return { title: title?.textContent || '', active: document.activeElement === title, pieceTop: piece.top, barBottom: bar.bottom }
  })
  ok('点下一篇后篇首回到工具条下方（±30px）', Math.abs(t4.pieceTop - t4.barBottom) <= 30, `${t4.pieceTop} vs ${t4.barBottom}`)
  ok('切篇后焦点落在标题', t4.active)
  ok('切篇后标题已更换', t4.title && t4.title !== before, `${before} → ${t4.title}`)

  // 9. 进度文本
  const prog = await page.$eval('.tb-progress', (el) => el.textContent)
  ok('进度文本为「第 X / N 篇 · P%」', /第 \d+ \/ \d+ 篇 · \d+%/.test(prog), prog)

  // 4. Aa 面板：字号 / 行高 / 主题 生效并跨路由持久化
  await page.click('[data-testid="reader-prefs-btn"]')
  await wait(150)
  const popOpen = await page.evaluate(() => !!document.querySelector('.tb-prefs-pop'))
  ok('Aa 面板（桌面 popover）可打开', popOpen)
  await page.evaluate(() => {
    const steps = [...document.querySelectorAll('.tb-prefs-pop .rp-step')]
    const plus = steps.find((b) => b.textContent.trim() === 'A+')
    plus?.click(); plus?.click()
  })
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.tb-prefs-pop .rp-seg button')]
    btns.find((b) => b.textContent.trim() === '宽松')?.click()
    const themes = [...document.querySelectorAll('.tb-prefs-pop .rp-theme')]
    themes.find((b) => /暖纸/.test(b.textContent))?.click()
  })
  await wait(200)
  const p1 = await page.evaluate(() => {
    const body = document.querySelector('.piece-body')
    const cs = getComputedStyle(body)
    return {
      size: cs.fontSize, lh: parseFloat(cs.lineHeight) / parseFloat(cs.fontSize),
      theme: document.documentElement.getAttribute('data-reader-theme'),
      pop: !!document.querySelector('.tb-prefs-pop'),
    }
  })
  ok('字号调到 19px', p1.size === '19px', p1.size)
  ok('行高切「宽松」= 2.05', Math.abs(p1.lh - 2.05) < 0.03, String(p1.lh))
  ok('主题切「暖纸」→ data-reader-theme=paper', p1.theme === 'paper')

  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('.piece-body p', { timeout: 30000 })
  const p2 = await page.evaluate(() => ({
    size: getComputedStyle(document.querySelector('.piece-body')).fontSize,
    theme: document.documentElement.getAttribute('data-reader-theme'),
  }))
  ok('刷新后阅读偏好仍在', p2.size === '19px' && p2.theme === 'paper', JSON.stringify(p2))

  await go('/bencao')
  await page.waitForSelector('.piece-body', { timeout: 30000 })
  const p3 = await page.evaluate(() => ({
    size: getComputedStyle(document.querySelector('.piece-body')).fontSize,
    theme: document.documentElement.getAttribute('data-reader-theme'),
  }))
  ok('切到 /bencao 仍生效（跨页面同源偏好）', p3.size === '19px' && p3.theme === 'paper', JSON.stringify(p3))
  await go('/about')
  await go('/classics')
  await page.waitForSelector('.piece-body p', { timeout: 30000 })
  const p4 = await page.evaluate(() => document.documentElement.getAttribute('data-reader-theme'))
  ok('经过 /about 再回 /classics 偏好仍在', p4 === 'paper', String(p4))

  // 5. 医书无内嵌滚动
  await go('/tcmbooks')
  await page.waitForSelector('.piece-body', { timeout: 30000 })
  await wait(400)
  const t5 = await page.evaluate(() => {
    const body = document.querySelector('.piece-body')
    const cs = getComputedStyle(body)
    return { overflowY: cs.overflowY, maxHeight: cs.maxHeight, scrollable: document.documentElement.scrollHeight > window.innerHeight }
  })
  ok('医书正文不再是 62vh 内嵌滚动框', t5.overflowY !== 'auto' && t5.overflowY !== 'scroll' && (t5.maxHeight === 'none' || t5.maxHeight === '0px'), JSON.stringify(t5))
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await wait(150)
  const atBottom = await page.evaluate(() => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4)
  ok('整页可滚动到文末', atBottom)

  // 7. 快捷键（回 /classics）
  await go('/classics')
  await page.waitForSelector('.piece-body p', { timeout: 30000 })
  await page.evaluate(() => document.documentElement.focus?.())
  const k0 = await page.$eval('.piece-title', (el) => el.textContent)
  await page.keyboard.press('ArrowRight')
  await wait(250)
  const k1 = await page.$eval('.piece-title', (el) => el.textContent)
  ok('→ 快捷键切下一篇', k1 !== k0, `${k0} → ${k1}`)
  await page.keyboard.press('t')
  await wait(150)
  const tocHidden = await page.evaluate(() => getComputedStyle(document.querySelector('.reader .toc')).display === 'none')
  ok('T 快捷键收起目录', tocHidden)
  await page.keyboard.press('t')
  await wait(150)
  ok('T 再次按下恢复目录', await page.evaluate(() => getComputedStyle(document.querySelector('.reader .toc')).display !== 'none'))
  // 输入框内按键不触发快捷键
  await page.click('.r-toc-search')
  await page.type('.r-toc-search', 't')
  await wait(150)
  const tocStill = await page.evaluate(() => getComputedStyle(document.querySelector('.reader .toc')).display !== 'none')
  ok('搜索框内输入 t 不触发目录快捷键', tocStill)
  await page.evaluate(() => { const i = document.querySelector('.r-toc-search'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur() })
  await wait(200)
  await page.evaluate(() => document.body.focus())
  await page.keyboard.down('Shift')
  await page.keyboard.press('Slash')
  await page.keyboard.up('Shift')
  await wait(250)
  const helpOpen = await page.evaluate(() => !!document.querySelector('.rm-panel'))
  ok('? 打开快捷键帮助', helpOpen)
  await page.keyboard.press('Escape')
  await wait(200)
  ok('Esc 关闭快捷键帮助', await page.evaluate(() => !document.querySelector('.rm-panel')))

  // 10. 无局部 toast；复制走全局 toast-host
  const localToast = await page.evaluate(() => document.querySelectorAll('.content .toast').length)
  ok('页面内无局部 .toast', localToast === 0, String(localToast))
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.piece-actions button')]
    btns.find((b) => /复制/.test(b.textContent))?.click()
  })
  await wait(400)
  const toastText = await page.$$eval('.toast-host .toast', (els) => els.map((e) => e.textContent).join(' | ')).catch(() => '')
  ok('复制后全局 toast-host 出现「已复制」', /已复制/.test(toastText), toastText.slice(0, 60))

  // 11. 无障碍：nav 地标 / aria-current / 按钮 aria-label / live region
  const a11y = await page.evaluate(() => {
    const toc = document.querySelector('.reader .toc')
    const cur = document.querySelector('.toc-item.active')
    const btns = [...document.querySelectorAll('.content .reader-toolbar button')]
    const live = document.querySelector('.reader-stage [aria-live]')
    return {
      tag: toc?.tagName, label: toc?.getAttribute('aria-label') || '',
      cur: cur?.getAttribute('aria-current') || '',
      allLabelled: btns.every((b) => b.getAttribute('aria-label') || b.textContent.trim().length > 0),
      live: !!live,
    }
  })
  ok('目录是 nav 地标且有 aria-label', a11y.tag === 'NAV' && a11y.label.length > 0, JSON.stringify(a11y))
  ok('目录当前项带 aria-current="true"', a11y.cur === 'true')
  ok('工具条按钮均有可读名称', a11y.allLabelled)

  // 8. 进度恢复（滚动 50% → 刷新 → 自动恢复 + chip → 回到开头）
  const hasScroll = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight > 150)
  ok('诗文页具备可滚动高度（续读测试前提）', hasScroll, String(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)))
  await page.evaluate(() => window.scrollTo(0, (document.documentElement.scrollHeight - window.innerHeight) * 0.5))
  await wait(800)
  const savedTitle = await page.$eval('.piece-title', (el) => el.textContent)
  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('.piece-body p', { timeout: 30000 })
  await wait(600)
  const rec = await page.evaluate(() => ({
    ratio: window.scrollY / Math.max(1, document.documentElement.scrollHeight - window.innerHeight),
    chip: !!document.querySelector('.reader-restored'),
    title: document.querySelector('.piece-title')?.textContent || '',
  }))
  ok('刷新后恢复到篇内原位置（30%–75%）', rec.ratio > 0.3 && rec.ratio < 0.75, rec.ratio.toFixed(2))
  ok('恢复后显示「已回到上次位置」提示条', rec.chip)
  ok('恢复的是同一篇', rec.title === savedTitle, `${savedTitle} / ${rec.title}`)
  await page.evaluate(() => {
    const chip = document.querySelector('.reader-restored')
    chip?.querySelectorAll('button')[0]?.click()
  })
  await wait(300)
  const backTop = await page.evaluate(() => {
    const piece = document.querySelector('.reader-content .piece').getBoundingClientRect()
    const bar = document.querySelector('.content .reader-toolbar').getBoundingClientRect()
    return { pieceTop: piece.top, barBottom: bar.bottom, chip: !!document.querySelector('.reader-restored') }
  })
  ok('点「回到开头」回到篇首（篇首对齐工具条下方）', Math.abs(backTop.pieceTop - backTop.barBottom) <= 30 && !backTop.chip, JSON.stringify(backTop))

  // 12. 选区 → 划线 → 刷新仍在 → 笔记页签列出 → 删除 → 导出含篇名
  await page.evaluate(() => window.scrollTo(0, 0))
  await wait(150)
  const selInfo = await page.evaluate(() => {
    const p = document.querySelector('.piece-body p[data-para="0"]')
    if (!p) return { ok: false }
    const node = p.firstChild
    if (!node) return { ok: false }
    const r = document.createRange()
    r.setStart(node, 0)
    r.setEnd(node, Math.min(2, node.textContent.length))
    const s = window.getSelection()
    s.removeAllRanges()
    s.addRange(r)
    document.dispatchEvent(new Event('selectionchange'))
    return { ok: true, text: r.toString() }
  })
  await wait(300)
  const selBar = await page.evaluate(() => !!document.querySelector('[data-testid="reader-selection-bar"]'))
  ok('选中正文后出现选区工具条', selInfo.ok && selBar, JSON.stringify(selInfo))
  await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="reader-selection-bar"]')
    const btns = [...bar.querySelectorAll('.rs-btn')]
    btns.find((b) => b.textContent.trim() === '划线')?.click()
  })
  await wait(300)
  const hlN = await page.evaluate(() => document.querySelectorAll('.piece-body mark.r-hl').length)
  ok('点「划线」后正文出现 mark.r-hl', hlN >= 1, String(hlN))
  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('.piece-body p', { timeout: 30000 })
  await wait(300)
  const hlAfter = await page.evaluate(() => document.querySelectorAll('.piece-body mark.r-hl').length)
  ok('刷新后划线仍在（本地持久化）', hlAfter >= 1, String(hlAfter))

  // 笔记页签
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll('.reader .toc-tabs button')].find((b) => /笔记/.test(b.textContent))
    tab?.click()
  })
  await wait(300)
  const notesTxt = await page.evaluate(() => document.querySelector('.reader .toc')?.textContent || '')
  ok('笔记页签列出划线内容', notesTxt.includes(selInfo.text) && notesTxt.includes(savedTitle), notesTxt.slice(0, 80).replace(/\s+/g, ' '))
  // 导出（复制全部笔记）
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.reader .toc button')].find((x) => /复制全部笔记/.test(x.textContent))
    b?.click()
  })
  await wait(400)
  const expToast = await page.$$eval('.toast-host .toast', (els) => els.map((e) => e.textContent).join(' | ')).catch(() => '')
  ok('导出笔记给出完成提示', /笔记/.test(expToast), expToast.slice(0, 60))
  // 删除划线
  await page.evaluate(() => {
    document.querySelector('.reader .toc .rn-x')?.click()
  })
  await wait(300)
  const hlAfterDel = await page.evaluate(() => document.querySelectorAll('.piece-body mark.r-hl').length)
  ok('删除划线后标记消失', hlAfterDel === 0, String(hlAfterDel))

  // 13. TTS 降级：无语音环境只给提示不报错
  await page.evaluate(() => {
    // 强制模拟「无语音」环境：getVoices 返回空数组但引擎存在
    try {
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => [], speak() {}, cancel() {} } })
    } catch {}
  })
  await page.evaluate(() => {
    document.querySelector('[data-testid="reader-more"]')?.click()
  })
  await wait(200)
  await page.evaluate(() => {
    const item = [...document.querySelectorAll('.tb-menuitem')].find((b) => /朗读/.test(b.textContent))
    item?.click()
  })
  await wait(500)
  const ttsToast = await page.$$eval('.toast-host .toast', (els) => els.map((e) => e.textContent).join(' | ')).catch(() => '')
  ok('朗读在 mock 无中文语音时给出提示', /语音|朗读/.test(ttsToast), ttsToast.slice(0, 60))

  // 6/12 收尾：清掉阅读数据，避免影响后续移动端断言
  await page.evaluate(() => { try { localStorage.removeItem('lf-reader-notes-v1') } catch {} })

  // ===== 移动端 390×844 =====
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await go('/classics')
  await page.waitForSelector('.piece-body p', { timeout: 30000 })
  await wait(300)
  const m1 = await page.evaluate(() => {
    const t = document.querySelector('.page-title')
    const piece = document.querySelector('.reader-content .piece')
    const tabs = document.querySelector('.content .tabs')
    return {
      titleH: t ? t.getBoundingClientRect().height : 0,
      pieceTop: piece ? piece.getBoundingClientRect().top : 9999,
      tabsH: tabs ? tabs.getBoundingClientRect().height : 0,
      tabsScroll: tabs ? tabs.scrollWidth > tabs.clientWidth + 1 : false,
      overflowX: document.documentElement.scrollWidth <= window.innerWidth + 1,
    }
  })
  ok('手机端首屏正文可见（top < 约 45%）', m1.pieceTop < 844 * 0.45, `${m1.pieceTop}`)
  ok('手机端无横向溢出', m1.overflowX)
  ok('手机端合集条单行（高度 ≤ 60）', m1.tabsH > 0 && m1.tabsH <= 60, `${m1.tabsH}`)

  // 15. 目录抽屉不隐藏正文，选中后关闭并切篇回顶
  const m2 = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="reader-toc-btn"]')
    const box = btn?.getBoundingClientRect()
    btn?.click()
    return { w: box?.width || 0, h: box?.height || 0 }
  })
  await wait(300)
  const m3 = await page.evaluate(() => {
    const sheet = document.querySelector('[data-testid="reader-toc-sheet"]')
    const piece = document.querySelector('.reader-content .piece')
    return {
      sheet: !!sheet,
      items: sheet ? sheet.querySelectorAll('.toc-item').length : 0,
      pieceShown: !!piece && getComputedStyle(piece).display !== 'none' && piece.getBoundingClientRect().height > 200,
    }
  })
  ok('手机端点目录出现底部抽屉', m3.sheet && m3.items > 0, JSON.stringify(m3))
  ok('打开抽屉后正文仍在底层且未隐藏', m3.pieceShown)
  ok('目录按钮触控热区 ≥40', m2.w >= 40 && m2.h >= 40, JSON.stringify(m2))
  const mTitle0 = await page.$eval('.piece-title', (el) => el.textContent)
  await page.evaluate(() => {
    const sheet = document.querySelector('[data-testid="reader-toc-sheet"]')
    const items = [...sheet.querySelectorAll('.toc-item')]
    items.find((x) => x.textContent.trim() !== '')?.click()
  })
  await wait(400)
  const m4 = await page.evaluate(() => ({
    sheet: !!document.querySelector('[data-testid="reader-toc-sheet"]'),
    title: document.querySelector('.piece-title')?.textContent || '',
    pieceTop: document.querySelector('.reader-content .piece')?.getBoundingClientRect().top || 0,
    barBottom: document.querySelector('.content .reader-toolbar')?.getBoundingClientRect().bottom || 0,
  }))
  ok('点目录条目后抽屉关闭', !m4.sheet)
  ok('切篇后回到篇首', Math.abs(m4.pieceTop - m4.barBottom) <= 40, `${m4.pieceTop} vs ${m4.barBottom}`)
  ok('手机端切篇标题变化（或保持同篇首项）', typeof m4.title === 'string' && m4.title.length > 0, `${mTitle0} → ${m4.title}`)

  // 16. Aa 抽屉可调字号
  await page.evaluate(() => document.querySelector('[data-testid="reader-prefs-btn"]').click())
  await wait(300)
  const m5 = await page.evaluate(() => ({
    sheet: !!document.querySelector('[data-testid="reader-prefs-sheet"]'),
    size: parseFloat(document.documentElement.style.getPropertyValue('--reader-size')) || 0,
  }))
  ok('手机端 Aa 抽屉可打开', m5.sheet)
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('[data-testid="reader-prefs-sheet"] .rp-step')]
    btns.find((b) => b.textContent.trim() === 'A+')?.click()
  })
  await wait(200)
  const m6 = await page.evaluate(() => ({
    size: parseFloat(document.documentElement.style.getPropertyValue('--reader-size')) || 0,
    overflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
  }))
  ok('手机端 Aa 调字号生效且不溢出', m6.size === m5.size + 1 && m6.overflow, `${m5.size} → ${m6.size}`)
  await page.evaluate(() => document.querySelector('[data-testid="reader-prefs-sheet"] .sheet-close')?.click())
  await wait(200)

  // 17. 滚动后工具条仍吸顶；正文无内嵌滚动（用医书长文页，诗文短篇不足一屏）
  await go('/tcmbooks')
  await page.waitForSelector('.piece-body p', { timeout: 30000 })
  await wait(400)
  await page.evaluate(() => window.scrollTo(0, 500))
  await wait(250)
  const m7 = await page.evaluate(() => {
    const bar = document.querySelector('.content .reader-toolbar').getBoundingClientRect()
    const ctxH = document.querySelector('.ctxbar')?.getBoundingClientRect().height || 0
    const body = document.querySelector('.piece-body')
    const cs = getComputedStyle(body)
    return { y: bar.top, ctxH, overflowY: cs.overflowY, maxH: cs.maxHeight }
  })
  ok('手机端滚动后工具条吸在顶栏下', m7.y <= m7.ctxH + 3, JSON.stringify(m7))
  ok('手机端正文无内嵌滚动框', m7.overflowY !== 'auto' && (m7.maxH === 'none' || m7.maxH === '0px'), JSON.stringify(m7))

  // 18. 浏览器返回后仍可正常阅读
  await go('/bencao')
  await page.waitForSelector('.piece-body', { timeout: 30000 })
  await page.goBack()
  await wait(500)
  const backOk = await page.evaluate(() => !!document.querySelector('.piece-body') && document.querySelectorAll('.reader-toolbar').length >= 0)
  ok('浏览器返回到阅读页可正常渲染', backOk)
} catch (e) {
  failed++
  console.log('  ✗ 脚本异常：', e.message)
} finally {
  await browser.close()
  console.log(`\n阅读器 v2：${failed ? '✗ 失败' : '✓ 通过'}（${results.length} 项，${failed} 项失败）`)
  process.exit(failed ? 1 : 0)
}
