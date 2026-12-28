// 三项收尾验收：H-05 工作台 KeepAlive + 不回顶 · DropZone 22 页受控接入（含 PdfTools 主区文件卡）
// · TcmChants 清空背诵进度二次确认。
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'

const BASE = process.env.BASE || 'http://127.0.0.1:4173/'
const results = []
let failed = 0
function ok(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail })
  if (!cond) failed++
  console.log(`${cond ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// 最小可用 PDF（仅用于文件选择态，不触发解析）
fs.writeFileSync('/tmp/fu_tiny.pdf', '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')
fs.writeFileSync('/tmp/fu_note.txt', 'followup test\n')
fs.writeFileSync('/tmp/fu_note2.txt', 'followup test 2\n')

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
  const go = async (path) => {
    await page.goto(new URL(path, BASE).href, { waitUntil: 'networkidle0', timeout: 60000 })
    await wait(250)
  }
  const clickDzRemove = () => page.evaluate(() => {
    const btn = [...document.querySelectorAll('[data-testid="dz-selected"] .dz-actions button')]
      .find((b) => b.querySelector('.bi-x-lg'))
    btn && btn.click()
  })

  /* ---------- 1. H-05：工作台切 Tab 保留已选文件与滚动位置 ---------- */
  await go('/pdf')
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const dz = await page.$('.dropzone input[type=file]')
  await dz.uploadFile('/tmp/fu_tiny.pdf')
  await wait(350)
  const before = await page.evaluate(() => ({
    card: document.querySelector('.a-grid .panel [data-testid="dz-selected"]')?.textContent.replace(/\s+/g, ' ') || '',
    empty: !!document.querySelector('.a-grid .panel .empty-state'),
  }))
  ok('PdfTools 压缩模式主区出现已选文件卡（不再空白）',
    /fu_tiny\.pdf/.test(before.card) && !before.empty, JSON.stringify(before))

  await page.evaluate(() => window.scrollTo(0, 420))
  await wait(150)
  const yBefore = await page.evaluate(() => window.scrollY)
  // 切到 pro 再切回 tools
  await page.evaluate(() => document.querySelectorAll('.ws-tabs .seg button')[1].click())
  await wait(350)
  const onPro = await page.evaluate(() => ({
    ws: new URLSearchParams(location.search).get('ws'),
    hasPdfPro: !!document.querySelector('[data-testid="pdf-pro"]') || /PDF/.test(document.body.textContent),
  }))
  ok('工作台切到 Pro 面板', onPro.ws === 'pro', JSON.stringify(onPro))
  await page.evaluate(() => document.querySelectorAll('.ws-tabs .seg button')[0].click())
  await wait(350)
  const after = await page.evaluate(() => ({
    ws: new URLSearchParams(location.search).get('ws'),
    card: document.querySelector('.a-grid .panel [data-testid="dz-selected"]')?.textContent.replace(/\s+/g, ' ') || '',
    y: window.scrollY,
  }))
  ok('H-05 KeepAlive：切回原 Tab 已选文件仍在', after.ws === 'tools' && /fu_tiny\.pdf/.test(after.card), JSON.stringify(after))
  ok('H-05 切 Tab 不回顶（滚动位置保留）', Math.abs(after.y - yBefore) <= 40, `${yBefore} → ${after.y}`)

  // 移除后空态恢复（受控 @clear 生效）
  await clickDzRemove()
  await wait(250)
  const afterRemove = await page.evaluate(() => ({
    card: !!document.querySelector('[data-testid="dz-selected"]'),
    empty: !!document.querySelector('.a-grid .panel .empty-state'),
  }))
  ok('受控 @clear：移除已选文件后主区回到空态', !afterRemove.card && afterRemove.empty, JSON.stringify(afterRemove))

  /* ---------- 2. 受控 DropZone 跨页抽查 ---------- */
  await go('/exif')
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  await (await page.$('.dropzone input[type=file]')).uploadFile('/tmp/ux_tiny.png')
  await wait(300)
  const exifOn = await page.evaluate(() => document.querySelector('[data-testid="dz-selected"]')?.textContent || '')
  await clickDzRemove()
  await wait(250)
  const exifOff = await page.evaluate(() => ({
    card: !!document.querySelector('[data-testid="dz-selected"]'),
    hint: !!document.querySelector('.dropzone .dz-main'),
  }))
  ok('Exif 页受控选中与移除（父状态同步清空）', /ux_tiny\.png/.test(exifOn) && !exifOff.card && exifOff.hint, JSON.stringify(exifOff))

  await go('/hash')
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  await (await page.$('.dropzone input[type=file]')).uploadFile('/tmp/fu_note.txt', '/tmp/fu_note2.txt')
  await wait(300)
  const hashOn = await page.evaluate(() => document.querySelector('[data-testid="dz-selected"]')?.textContent || '')
  await clickDzRemove()
  await wait(250)
  const hashOff = await page.evaluate(() => !!document.querySelector('[data-testid="dz-selected"]'))
  ok('Hash 页多文件受控选择与清空', /2/.test(hashOn) && !hashOff, hashOn.slice(0, 60).replace(/\s+/g, ' '))

  await go('/zip-compress')
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  await (await page.$('.dropzone input[type=file]')).uploadFile('/tmp/fu_note.txt', '/tmp/fu_note2.txt')
  await wait(300)
  const zipOn = await page.evaluate(() => document.querySelector('[data-testid="dz-selected"]')?.textContent || '')
  await clickDzRemove()
  await wait(250)
  const zipOff = await page.evaluate(() => !!document.querySelector('[data-testid="dz-selected"]'))
  ok('ZipCompress 累积选择受控清空', /2/.test(zipOn) && !zipOff, zipOn.slice(0, 60).replace(/\s+/g, ' '))

  /* ---------- 3. TcmChants 清空背诵进度二次确认 ---------- */
  await go('/chants')
  await page.waitForSelector('.tabs button', { timeout: 15000 })
  await page.evaluate(() => [...document.querySelectorAll('.tabs button')].find((b) => /背诵/.test(b.textContent)).click())
  await wait(300)
  await page.evaluate(() => [...document.querySelectorAll('.piece-actions button')].find((b) => /已会/.test(b.textContent))?.click())
  await wait(250)
  const p1 = await page.$eval('.prog', (el) => el.textContent.trim())
  ok('背诵：先标记 1 条已会', /1 \/ \d+ 条已会/.test(p1), p1)

  await page.evaluate(() => document.querySelector('.recite-bar button.btn.ghost.icon').click())
  await page.waitForSelector('.cf-panel', { timeout: 5000 })
  const cfText = await page.$eval('.cf-panel', (el) => el.textContent)
  ok('清空背诵进度弹出二次确认', /清空背诵进度/.test(cfText), cfText.slice(0, 60).replace(/\s+/g, ' '))
  await page.click('.cf-cancel')
  await wait(200)
  const p2 = await page.$eval('.prog', (el) => el.textContent.trim())
  ok('取消确认：已会进度保留', /1 \/ \d+ 条已会/.test(p2), p2)

  await page.evaluate(() => document.querySelector('.recite-bar button.btn.ghost.icon').click())
  await page.waitForSelector('.cf-ok', { timeout: 5000 })
  await page.click('.cf-ok')
  await wait(250)
  const p3 = await page.evaluate(() => ({
    prog: document.querySelector('.prog')?.textContent.trim() || '',
    stored: localStorage.getItem('lf-chants-recited'),
  }))
  ok('确认后：已会进度清零并移除存储', /^0 \/ \d+ 条已会/.test(p3.prog) && !p3.stored, JSON.stringify(p3))
} catch (e) {
  failed++
  console.log('  ✗ 脚本异常：', e.message)
} finally {
  await browser.close()
  console.log(`\n三项收尾：${failed ? '✗ 失败' : '✓ 通过'}（${results.length} 项，${failed} 项失败）`)
  process.exit(failed ? 1 : 0)
}
