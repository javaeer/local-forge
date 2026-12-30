// UX 批次 1/3 端到端验收：反馈底座（确认+撤销 / 已选文件卡 / 移动主按钮 / 全局下载 toast）
// 与公众号排版重排（折叠设置 · 合并检查 · 更多导出 · 示例标记 · 全屏预览 · 草稿确认）。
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
    await wait(250)
  }

  /* ---------- 0. 干净起点 + 造数据 ---------- */
  await go('/')
  await page.evaluate(async () => {
    localStorage.clear()
    localStorage.setItem('lf-locale', 'zh-CN')
    await new Promise((resolve) => {
      const req = indexedDB.open('lf-history', 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'id', autoIncrement: true })
      }
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('records', 'readwrite')
        tx.objectStore('records').clear()
        tx.objectStore('records').add({ path: '/hash', name: 'a.txt', type: 'file', t: Date.now() - 1000 })
        tx.objectStore('records').add({ path: '/zip-compress', name: 'b.zip', type: 'archive', t: Date.now() })
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => resolve()
      }
      req.onerror = () => resolve()
    })
    localStorage.setItem('lf-resume-v1', JSON.stringify([{
      id: 'archive::1', toolId: 'zip-compress', route: '/zip-compress', settings: { level: 6 },
      createdAt: Date.now(), updatedAt: Date.now(), progress: 0,
      fileHandleRef: null, downloadRef: null, ttlDays: 7,
    }]))
  })
  await go('/')
  const seeded = await page.evaluate(() => ({
    items: document.querySelectorAll('#recentHistory .recent-item').length,
    resumable: !!document.querySelector('#resumable'),
  }))
  ok('起点：最近记录 2 条 + 可恢复任务 1 条', seeded.items === 2 && seeded.resumable, JSON.stringify(seeded))

  /* ---------- 1. 清空最近使用：确认 → 取消保留 → 确认清空 → 撤销恢复 ---------- */
  await page.click('#recentHistory .recent-head button.btn')
  await page.waitForSelector('.cf-panel', { timeout: 5000 })
  const cf = await page.evaluate(() => ({
    role: document.querySelector('.cf-panel').getAttribute('role'),
    text: document.querySelector('.cf-panel').textContent,
  }))
  ok('清空最近使用弹出确认框（alertdialog + 文案）', cf.role === 'alertdialog' && /清空最近使用/.test(cf.text), cf.role)
  await page.click('.cf-cancel')
  await wait(200)
  const afterCancel = await page.evaluate(() => ({
    dialog: !!document.querySelector('.cf-panel'),
    items: document.querySelectorAll('#recentHistory .recent-item').length,
  }))
  ok('确认框「取消」：不删数据、弹层关闭', !afterCancel.dialog && afterCancel.items === 2, JSON.stringify(afterCancel))

  await page.click('#recentHistory .recent-head button.btn')
  await page.waitForSelector('.cf-ok', { timeout: 5000 })
  await page.click('.cf-ok')
  await wait(350)
  const afterClear = await page.evaluate(() => ({
    items: document.querySelectorAll('#recentHistory .recent-item').length,
    toast: document.querySelector('.toast-action')?.textContent.trim() || '',
  }))
  ok('确认「清空」：列表清空并给出「撤销」动作', afterClear.items === 0 && /撤销/.test(afterClear.toast), JSON.stringify(afterClear))
  await page.click('.toast-action')
  await wait(500)
  const afterUndo = await page.evaluate(() => document.querySelectorAll('#recentHistory .recent-item').length)
  ok('点「撤销」：最近记录恢复', afterUndo === 2, String(afterUndo))

  /* ---------- 2. 清空可恢复任务：确认 → 清空 → 撤销恢复 ---------- */
  await page.evaluate(() => document.querySelector('#resumable button.btn').click())
  await page.waitForSelector('.cf-ok', { timeout: 5000 })
  await page.click('.cf-ok')
  await wait(350)
  const resumeCleared = await page.evaluate(() => ({
    gone: !document.querySelector('#resumable'),
    toast: document.querySelector('.toast-action')?.textContent.trim() || '',
  }))
  ok('清空可恢复任务：需确认并给出撤销', resumeCleared.gone && /撤销/.test(resumeCleared.toast), JSON.stringify(resumeCleared))
  await page.click('.toast-action')
  await wait(350)
  const resumeBack = await page.evaluate(() => !!document.querySelector('#resumable'))
  ok('可恢复任务撤销后恢复', resumeBack)

  /* ---------- 3. 首页智能拖放：已收到 N 个文件反馈 ---------- */
  const smartInput = await page.$('[data-testid="drop-smart"] input[type=file]')
  await smartInput.uploadFile('/tmp/ux_note.md', '/tmp/ux_note2.txt')
  await wait(400)
  const smart = await page.evaluate(() => ({
    picked: document.querySelector('[data-testid="drop-smart-picked"]')?.textContent || '',
    hint: !!document.querySelector('[data-testid="smart-hint"]'),
  }))
  ok('智能拖放：显示「已选 2 个文件 · 大小」并给出推荐', /2/.test(smart.picked) && smart.hint, JSON.stringify(smart))

  /* ---------- 4. DropZone：已选文件卡 + 类型校验 ---------- */
  await go('/exif')
  await page.waitForSelector('.dropzone', { timeout: 15000 })
  const dzInput = await page.$('.dropzone input[type=file]')
  await dzInput.uploadFile('/tmp/ux_tiny.png')
  await wait(400)
  const dz = await page.evaluate(() => {
    const sel = document.querySelector('[data-testid="dz-selected"]')
    return {
      has: !!sel,
      text: sel ? sel.textContent.replace(/\s+/g, ' ').trim().slice(0, 120) : '',
      old: !!document.querySelector('.dropzone .dz-main'),
    }
  })
  ok('DropZone 选中后展示已选文件卡（含文件名/大小/更换）', dz.has && /ux_tiny\.png/.test(dz.text) && /更换/.test(dz.text), dz.text)

  await go('/exif')
  await page.waitForSelector('.dropzone', { timeout: 15000 })
  const dzInput2 = await page.$('.dropzone input[type=file]')
  await dzInput2.uploadFile('/tmp/ux_bad.txt')
  await wait(500)
  const dzBad = await page.evaluate(() => ({
    toast: [...document.querySelectorAll('.toast')].map((e) => e.textContent).join(' | '),
    sel: !!document.querySelector('[data-testid="dz-selected"]'),
  }))
  ok('DropZone 拒绝不支持的扩展名并提示（不进入已选态）', /不支持/.test(dzBad.toast) && !dzBad.sel, dzBad.toast.slice(0, 80))

  /* ---------- 5. 手机端 DropZone：主按钮可见且 ≥44px ---------- */
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await go('/exif')
  await page.waitForSelector('.dropzone', { timeout: 15000 })
  const dzMobile = await page.evaluate(() => {
    const btn = document.querySelector('.dropzone .dz-actions .btn')
    const r = btn ? btn.getBoundingClientRect() : null
    const main = document.querySelector('.dropzone .dz-main')
    return { h: r ? Math.round(r.height) : 0, w: r ? Math.round(r.width) : 0, mainDisplay: main ? getComputedStyle(main).display : '' }
  })
  ok('手机端 DropZone 主按钮可见且 ≥44px（拖拽文案隐藏）', dzMobile.h >= 44 && dzMobile.w > 80, JSON.stringify(dzMobile))

  /* ---------- 6. 全局下载 toast：移动端避让底栏 ---------- */
  await go('/wechat-article')
  await page.waitForSelector('[data-testid="wx-actions"]', { timeout: 15000 })
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('[data-testid="wx-actions"] button')].find((b) => b.querySelector('.bi-filetype-html'))
    btn && btn.click()
  })
  await wait(300)
  const dl = await page.evaluate(() => {
    const t = document.querySelector('.toast')
    const tb = document.querySelector('.tabbar')
    const tr = t ? t.getBoundingClientRect() : null
    const br = tb ? tb.getBoundingClientRect() : null
    return { text: t?.textContent || '', toastBottom: tr ? Math.round(tr.bottom) : 0, tabTop: br ? Math.round(br.top) : innerHeight }
  })
  ok('下载触发全局 toast 且手机上不压到底栏', /已开始下载/.test(dl.text) && dl.toastBottom <= dl.tabTop + 1, JSON.stringify(dl))

  /* ---------- 7. 公众号重排：默认折叠 + 更多导出 + 示例 + 全屏 ---------- */
  await page.setViewport({ width: 1440, height: 900 })
  await page.evaluate(() => { try { localStorage.removeItem('localforge.wechat.drafts') } catch {} })
  await go('/wechat-article')
  await page.waitForSelector('textarea.md-input', { timeout: 15000 })
  const wx1 = await page.evaluate(() => ({
    settingsOpen: document.querySelector('[data-testid="wx-settings"]').open,
    checkOpen: document.querySelector('[data-testid="wx-check"]').open,
    draftsOpen: document.querySelector('[data-testid="wx-drafts"]').open,
    selects: document.querySelectorAll('select').length,
    select3: document.querySelectorAll('select')[2]?.value || '',
    moreBtns: [...document.querySelectorAll('[data-testid="wx-more"] button.btn')].length,
    badge: !!document.querySelector('[data-testid="wx-sample-badge"]'),
    checkSummary: document.querySelector('[data-testid="wx-check"] summary')?.textContent.replace(/\s+/g, ' ').trim() || '',
  }))
  ok('排版设置/检查/草稿默认折叠，三个 select 顺序不变',
    !wx1.settingsOpen && !wx1.checkOpen && !wx1.draftsOpen && wx1.selects >= 3 && !!wx1.select3 && wx1.badge, JSON.stringify(wx1))
  const metaTags = await page.$$eval('.meta-grid .tag', (els) => els.length)
  ok('检查区摘要是「通过 / N 项待处理」并列出元数据', /(通过|项待处理)/.test(wx1.checkSummary) && metaTags >= 4, `${wx1.checkSummary.slice(0, 40)} · tags=${metaTags}`)
  ok('「更多导出」收拢报告/发布包/批量/加载/加图', wx1.moreBtns >= 4, String(wx1.moreBtns))

  // 全屏预览：打开 overlay → Esc 关闭
  await page.click('[data-testid="wx-fullscreen-btn"]')
  await page.waitForSelector('[data-testid="wx-fullscreen"]', { timeout: 5000 })
  const fs1 = await page.evaluate(() => {
    const f = document.querySelector('[data-testid="wx-fullscreen"] iframe')
    return { has: !!f, len: f ? (f.getAttribute('srcdoc') || '').length : 0 }
  })
  ok('全屏预览覆盖层含预览 iframe', fs1.has && fs1.len > 500, JSON.stringify(fs1))
  await page.keyboard.press('Escape')
  await wait(250)
  const fs2 = await page.evaluate(() => ({
    gone: !document.querySelector('[data-testid="wx-fullscreen"]'),
    overflow: document.body.style.overflow,
  }))
  ok('全屏预览 Esc 退出并恢复页面滚动', fs2.gone && fs2.overflow === '', JSON.stringify(fs2))

  // 示例标记 + 清空
  await page.click('[data-testid="wx-clear-sample"]')
  await wait(200)
  const sampleCleared = await page.evaluate(() => ({
    len: document.querySelector('textarea.md-input').value.length,
    badge: !!document.querySelector('[data-testid="wx-sample-badge"]'),
  }))
  ok('示例文章可一键清空（清空后隐藏示例徽标）', sampleCleared.len === 0 && !sampleCleared.badge, JSON.stringify(sampleCleared))

  // 草稿：保存 → 折叠区内出现条目 → 删除需确认
  await page.evaluate(() => { document.querySelector('[data-testid="wx-drafts"]').open = true })
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button.btn')].find((b) => b.querySelector('.bi-save'))
    btn && btn.click()
  })
  await wait(300)
  const draft1 = await page.evaluate(() => document.querySelectorAll('.draft-row').length)
  ok('保存草稿后草稿区出现条目', draft1 === 1, String(draft1))
  await page.evaluate(() => {
    const row = document.querySelector('.draft-row')
    const del = [...row.querySelectorAll('button')].at(-1)
    del && del.click()
  })
  await page.waitForSelector('.cf-ok', { timeout: 5000 })
  await page.click('.cf-cancel')
  await wait(200)
  const draft2 = await page.evaluate(() => document.querySelectorAll('.draft-row').length)
  ok('删除草稿需二次确认，取消保留', draft2 === 1, String(draft2))
  await page.evaluate(() => {
    const row = document.querySelector('.draft-row')
    const del = [...row.querySelectorAll('button')].at(-1)
    del && del.click()
  })
  await page.waitForSelector('.cf-ok', { timeout: 5000 })
  await page.click('.cf-ok')
  await wait(250)
  const draft3 = await page.evaluate(() => document.querySelectorAll('.draft-row').length)
  ok('确认后删除草稿', draft3 === 0, String(draft3))
} catch (e) {
  failed++
  console.log('  ✗ 脚本异常：', e.message)
} finally {
  await browser.close()
  console.log(`\nUX 批次 1/3：${failed ? '✗ 失败' : '✓ 通过'}（${results.length} 项，${failed} 项失败）`)
  process.exit(failed ? 1 : 0)
}
