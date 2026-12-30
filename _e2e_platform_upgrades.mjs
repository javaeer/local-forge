// 平台升级 e2e：图片工坊七模式（改尺寸/水印/裁剪/去 EXIF）与批处理归位（输出格式 / 投递任务中心 / NextSteps）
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

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
})
try {
  const page = await browser.newPage()
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch {} })
  await page.setViewport({ width: 1280, height: 1000 })
  const external = []
  page.on('request', (r) => { const u = r.url(); if (/^https?:\/\//i.test(u) && !u.startsWith(BASE.replace(/\/$/, ''))) external.push(u) })

  /* ---------------- 图片工坊（主入口收敛为三模式，四种模式升格独立路由） ---------------- */
  async function uploadSample() {
    await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
    await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 200; c.height = 120
      const ctx = c.getContext('2d'); ctx.fillStyle = '#38bdf8'; ctx.fillRect(0, 0, 200, 120)
      const blob = await new Promise((res) => c.toBlob((b) => res(b), 'image/png'))
      const file = new File([blob], 'sample.png', { type: 'image/png' })
      const input = document.querySelector('.dropzone input[type=file]')
      const dt = new DataTransfer(); dt.items.add(file)
      input.files = dt.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await wait(500)
  }

  await page.goto(BASE + 'image-convert', { waitUntil: 'networkidle0' })
  await uploadSample()

  const opts = await page.evaluate(() => {
    const sel = [...document.querySelectorAll('.panel select')].find((s) => [...s.options].some((o) => /转换|转换格式/.test(o.textContent)))
    return sel ? [...sel.options].map((o) => o.value) : []
  })
  const kept = ['convert', 'compress', 'exif']
  const moved = ['resize', 'watermark', 'crop', 'idphoto']
  check('U1：主入口图片工坊只保留转换/压缩/去 EXIF，四种模式不再塞在下拉',
    kept.every((m) => opts.includes(m)) && !moved.some((m) => opts.includes(m)), opts.join(','))

  await page.goto(BASE + 'image-resize', { waitUntil: 'networkidle0' })
  await uploadSample()
  const resizeUi = await page.evaluate(() => ({
    num: !!document.querySelector('.panel input[type=number]'),
    title: (document.querySelector('h1.page-title') || {}).textContent || '',
    noSelect: ![...document.querySelectorAll('.panel select')].some((s) => [...s.options].some((o) => o.value === 'resize')),
  }))
  check('U2：改尺寸独立页（/image-resize）渲染最长边输入与独立标题', resizeUi.num && /尺寸/.test(resizeUi.title) && resizeUi.noSelect, JSON.stringify(resizeUi))

  // 改尺寸真实运行：maxEdge=48 → 结果可下载
  await page.evaluate(() => {
    const inp = document.querySelector('.panel input[type=number]')
    if (inp) { inp.value = '48'; inp.dispatchEvent(new Event('input', { bubbles: true })) }
    const btn = [...document.querySelectorAll('.panel .btn')].find((b) => /^开始/.test(b.textContent.trim()))
    if (btn) btn.click()
  })
  await page.waitForFunction(() => !!document.querySelector('.panel .btn.green') || !!document.querySelector('.panel .msg.ok'), { timeout: 20000 })
  check('U3：改尺寸闭环产出可下载结果', true)

  await page.goto(BASE + 'image-watermark', { waitUntil: 'networkidle0' })
  await uploadSample()
  const wmUi = await page.evaluate(() => ({
    text: document.querySelectorAll('.panel input[type=text]').length,
    selects: [...document.querySelectorAll('.panel select')].length,
  }))
  check('U4：水印独立页（/image-watermark）渲染文字与位置控件', wmUi.text >= 1 && wmUi.selects >= 2, JSON.stringify(wmUi))

  await page.goto(BASE + 'image-crop', { waitUntil: 'networkidle0' })
  await uploadSample()
  await page.waitForFunction(() => !!document.querySelector('canvas.crop-box'), { timeout: 15000 })
  check('U5：裁剪独立页（/image-crop）渲染可交互 CropBox', true)

  await page.goto(BASE + 'image-convert', { waitUntil: 'networkidle0' })
  await page.waitForSelector('.panel select', { timeout: 15000 })
  await page.evaluate(() => {
    const sel = [...document.querySelectorAll('.panel select')].find((el) => [...el.options].some((o) => o.value === 'exif'))
    if (sel) { sel.value = 'exif'; sel.dispatchEvent(new Event('change', { bubbles: true })) }
  })
  await page.waitForSelector('.panel .hint', { timeout: 15000 })
  const exifHint = await page.evaluate(() => (document.querySelector('.panel .hint') || {}).textContent || '')
  check('U6：去 EXIF 模式（主入口下拉切换）给出无损/格式说明', exifHint.length > 0, exifHint.slice(0, 24))

  /* ---------------- 批处理归位 ---------------- */
  await page.goto(BASE + 'batch', { waitUntil: 'networkidle0' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  await page.evaluate(async () => {
    const png = await new Promise((res) => {
      const c = document.createElement('canvas'); c.width = 60; c.height = 60
      c.getContext('2d').fillRect(0, 0, 60, 60); c.toBlob((b) => res(b), 'image/png')
    })
    const files = [new File([png], 'b1.png', { type: 'image/png' }), new File([png], 'b2.png', { type: 'image/png' })]
    const input = document.querySelector('.dropzone input[type=file]')
    const dt = new DataTransfer(); files.forEach((f) => dt.items.add(f))
    input.files = dt.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await wait(400)

  const outFmt = await page.evaluate(() => {
    const sel = [...document.querySelectorAll('.panel select')].find((s) => {
      const texts = [...s.options].map((o) => o.textContent.trim().toUpperCase())
      return texts.includes('JPG') && texts.includes('PNG') && texts.includes('WEBP')
    })
    return sel ? [...sel.options].map((o) => o.textContent.trim()) : []
  })
  check('U7：批处理支持输出格式选择（JPG/PNG/WEBP）', outFmt.length >= 3 && outFmt.some((x) => /WEBP/i.test(x)), outFmt.join(','))

  // 投递任务中心
  await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="batch-add-queue"]')
    if (btn) btn.click()
  })
  await wait(300)
  await page.evaluate(() => {
    const t = document.querySelector('[data-testid="task-center-toggle"]')
    if (t) t.click()
  })
  await wait(400)
  const tc = await page.evaluate(() => ({
    items: document.querySelectorAll('.tc-item').length,
    text: (document.querySelector('.tc-panel') || {}).textContent || '',
  }))
  check('U8：批处理可投递到任务中心并出现在抽屉', tc.items >= 1, `items=${tc.items}`)
  await page.evaluate(() => {
    const t = document.querySelector('[data-testid="task-center-toggle"]')
    if (t) t.click()
  })
  await wait(200)

  // 跑批处理 → 结果接 NextSteps
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.panel .btn')].find((b) => /开始批处理/.test(b.textContent))
    if (btn) btn.click()
  })
  await page.waitForFunction(() => {
    const items = [...document.querySelectorAll('.qitem')]
    return items.length > 0 && items.every((i) => /done|error/.test(i.className)) && !!document.querySelector('.next-steps')
  }, { timeout: 30000, polling: 200 })
  const flows = await page.evaluate(() => [...document.querySelectorAll('.next-steps .ns-btn')].length)
  check('U9：批处理结果接 NextSteps 可续接下游工具', flows >= 1, `flows=${flows}`)

  check('U10：全流程零跨域请求', external.length === 0, external.slice(0, 3).join(' , '))
} finally {
  await browser.close()
}
console.log(`\n${failed ? '✗' : '✓'} 平台升级：${results.length - failed}/${results.length} 通过`)
process.exit(failed ? 1 : 0)
