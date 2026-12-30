// M4 二批端到端：B3 PDF 签名 · C3 拼版打印 · C2 证件照预设 · B4 永久涂黑（dev 服务：模块级 + UI 冒烟）。
// 模块级负责「产物字节 / 像素 / 文本层」的硬断言；UI 段只验收入口、交互与成功提示（下载由模块级字节覆盖）。
import puppeteer from 'puppeteer-core'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { writeFileSync } from 'node:fs'

const BASE = (process.env.BASE_URL || 'http://localhost:5173').replace(/\/+$/, '')
const results = []
let failed = 0
function check(name, ok, detail = '') {
  results.push({ name, ok })
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}
const b64 = (u8) => Buffer.from(u8).toString('base64')

// 1) Node 侧造 PDF 夹具：两页空白 PDF（签名用）与两页带文字的 PDF（涂黑用）
const sigDoc = await PDFDocument.create()
sigDoc.addPage([300, 400])
sigDoc.addPage([300, 400])
const sigPdfBytes = await sigDoc.save({ useObjectStreams: false })
writeFileSync('/tmp/lf-m4-sign.pdf', sigPdfBytes)

const redactDoc = await PDFDocument.create()
const font = await redactDoc.embedFont(StandardFonts.Helvetica)
const rp1 = redactDoc.addPage([300, 400])
rp1.drawText('SECRET-TEXT', { x: 60, y: 200, size: 24, font })
const rp2 = redactDoc.addPage([300, 400])
rp2.drawText('KEEP-TEXT', { x: 60, y: 200, size: 24, font })
const redactBytes = await redactDoc.save({ useObjectStreams: false })
writeFileSync('/tmp/lf-m4-redact.pdf', redactBytes)

const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--enable-features=SharedArrayBuffer'],
})
try {
  const page = await browser.newPage()
  const consoleErrors = []
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
  page.on('pageerror', (e) => consoleErrors.push('PAGEERR ' + e.message))
  await page.setViewport({ width: 1280, height: 900 })
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch { /* ignore */ } })
  await page.goto(BASE + '/', { waitUntil: 'networkidle2' })

  // 2) 浏览器内生成 PNG 夹具（签名图 / 证件照源图 / 拼版图），落盘供 UI 上传
  const pngs = await page.evaluate(async () => {
    async function mk(w, h, color) {
      const c = document.createElement('canvas')
      c.width = w; c.height = h
      const ctx = c.getContext('2d')
      ctx.fillStyle = color
      ctx.fillRect(0, 0, w, h)
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
      const buf = new Uint8Array(await blob.arrayBuffer())
      let s = ''
      for (const b of buf) s += String.fromCharCode(b)
      return btoa(s)
    }
    return {
      sig: await mk(120, 60, 'rgb(30, 120, 220)'),
      photo: await mk(420, 600, 'rgb(90, 160, 200)'),
      img1: await mk(200, 100, 'rgb(200, 60, 50)'),
      img2: await mk(200, 100, 'rgb(60, 140, 80)'),
    }
  })
  writeFileSync('/tmp/lf-m4-sig.png', Buffer.from(pngs.sig, 'base64'))
  writeFileSync('/tmp/lf-m4-photo.png', Buffer.from(pngs.photo, 'base64'))
  writeFileSync('/tmp/lf-m4-img1.png', Buffer.from(pngs.img1, 'base64'))
  writeFileSync('/tmp/lf-m4-img2.png', Buffer.from(pngs.img2, 'base64'))

  /* ---------------- B3：PDF 签名（模块级 + UI） ---------------- */
  const sigMod = await page.evaluate(async ({ pdfB64, sigB64 }) => {
    const { placeSignature } = await import('/src/lib/pdfsign.js')
    const { pdfjs, ensurePdfWorker } = await import('/src/lib/pdfworker.js')
    const dec = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
    const pdfB = dec(pdfB64)
    const sigB = dec(sigB64)
    const out = await placeSignature(pdfB, sigB, {
      kind: 'png', pageIndices: [1], rect: { x: 0.5, y: 0.6, w: 0.25, h: 0.1875 },
    })
    await ensurePdfWorker()
    const doc = await pdfjs.getDocument({ data: out.slice(), isEvalSupported: false }).promise
    async function sample(pageNo, x, y) {
      const p = await doc.getPage(pageNo)
      const vp = p.getViewport({ scale: 1 })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height)
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = 'rgb(255,255,255)'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await p.render({ canvasContext: ctx, viewport: vp }).promise
      return [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3)
    }
    return {
      pages: doc.numPages,
      bigger: out.length > pdfB.length,
      p2sig: await sample(2, 187, 277),
      p2blank: await sample(2, 40, 40),
      p1sig: await sample(1, 187, 277),
    }
  }, { pdfB64: b64(sigPdfBytes), sigB64: pngs.sig })
  check('B3 模块：签名只落在指定页的目标位置（像素蓝、未签名页白）',
    sigMod.pages === 2 && sigMod.bigger &&
    sigMod.p2sig[2] > 150 && sigMod.p2sig[0] < 120 &&
    sigMod.p2blank.every((v) => v > 230) && sigMod.p1sig.every((v) => v > 230),
    JSON.stringify(sigMod))

  await page.goto(BASE + '/pdf-sign', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  let inputs = await page.$$('.dropzone input[type=file]')
  await inputs[0].uploadFile('/tmp/lf-m4-sign.pdf')
  await page.waitForSelector('[data-testid=sign-stage] canvas', { timeout: 15000 })
  await page.waitForFunction(() => {
    const c = document.querySelector('[data-testid=sign-stage] canvas')
    return !!(c && c.width > 10)
  }, { timeout: 15000 })
  inputs = await page.$$('.dropzone input[type=file]')
  await inputs[1].uploadFile('/tmp/lf-m4-sig.png')
  await page.waitForSelector('[data-testid=sign-sig]', { timeout: 15000 })
  const sigBefore = await page.$eval('[data-testid=sign-sig]', (el) => el.style.left + '|' + el.style.top)
  const sigBox = await (await page.$('[data-testid=sign-sig]')).boundingBox()
  await page.mouse.move(sigBox.x + sigBox.width / 2, sigBox.y + sigBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(sigBox.x + sigBox.width / 2 - 60, sigBox.y + sigBox.height / 2 - 40, { steps: 5 })
  await page.mouse.up()
  const sigAfter = await page.$eval('[data-testid=sign-sig]', (el) => el.style.left + '|' + el.style.top)
  check('B3 UI：签名预览可拖动改变位置', sigBefore !== sigAfter, `${sigBefore} → ${sigAfter}`)
  await page.click('[data-testid=pdf-sign-run]')
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.ok')].some((el) => /签名/.test(el.textContent)), { timeout: 20000 })
  check('B3 UI：点击签名出现成功提示', true)

  /* ---------------- C3：拼版打印（模块级 + UI） ---------------- */
  const impMod = await page.evaluate(async (onePngB64) => {
    const { imposeImages } = await import('/src/lib/impose.js')
    const { pdfjs, ensurePdfWorker } = await import('/src/lib/pdfworker.js')
    const bytes = Uint8Array.from(atob(onePngB64), (c) => c.charCodeAt(0))
    const r6 = await imposeImages(Array.from({ length: 6 }, () => ({ bytes, kind: 'png' })), { preset: '4x6-6' })
    const r9 = await imposeImages(Array.from({ length: 9 }, () => ({ bytes, kind: 'png' })), { preset: 'a4-8' })
    await ensurePdfWorker()
    const d1 = await pdfjs.getDocument({ data: r6.bytes.slice(), isEvalSupported: false }).promise
    const vp6 = (await d1.getPage(1)).getViewport({ scale: 1 })
    const d2 = await pdfjs.getDocument({ data: r9.bytes.slice(), isEvalSupported: false }).promise
    return { p6: r6.pages, p9: r9.pages, w6: vp6.width, h6: vp6.height, pages9: d2.numPages }
  }, PNG_1X1)
  check('C3 模块：6 图 4×6 1 页（页面 288×432pt），9 图 A4 8 格 2 页',
    impMod.p6 === 1 && impMod.p9 === 2 && impMod.pages9 === 2 &&
    Math.abs(impMod.w6 - 288) < 0.5 && Math.abs(impMod.h6 - 432) < 0.5,
    JSON.stringify(impMod))

  await page.goto(BASE + '/pdf-impose', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const impInput = await page.$('.dropzone input[type=file]')
  await impInput.uploadFile('/tmp/lf-m4-img1.png', '/tmp/lf-m4-img2.png')
  await page.evaluate(() => {
    const sel = document.querySelector('[data-testid=impose-preset]')
    if (sel) { sel.value = '4x6-6'; sel.dispatchEvent(new Event('change', { bubbles: true })) }
  })
  const impNums = await page.evaluate(() => [...document.querySelectorAll('.panel input[type=number]')].map((i) => i.value))
  check('C3 UI：切换 4×6 预设后页边距/格间距自动回到默认值（2/1mm）', impNums.includes('2') && impNums.includes('1'), impNums.join(','))
  await page.click('[data-testid=pdf-impose-run]')
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.ok')].some((el) => /拼版/.test(el.textContent)), { timeout: 20000 })
  check('C3 UI：拼版闭环出现成功提示', true)

  /* ---------------- C2：证件照尺寸预设（模块级 + UI） ---------------- */
  const idMod = await page.evaluate(async () => {
    const { IDPHOTO_PRESETS, idPhotoRatio } = await import('/src/lib/idphoto.js')
    const { planCrop } = await import('/src/lib/crop.js')
    const { encodeIdPhoto } = await import('/src/lib/idphoto-render.js')
    const c = document.createElement('canvas')
    c.width = 600; c.height = 600
    const ctx = c.getContext('2d')
    ctx.fillStyle = 'rgb(90, 160, 200)'
    ctx.fillRect(0, 0, 600, 600)
    const img = ctx.getImageData(0, 0, 600, 600)
    const ratio = idPhotoRatio('one')
    const plan = planCrop(img, { ratio, location: 'anchor', anchor: 'center', safeArea: 0.08 })
    const out = await encodeIdPhoto(img, plan.rect, { id: 'one', px: [295, 413] }, { outMime: 'image/jpeg', quality: 0.92 })
    const url = URL.createObjectURL(out.blob)
    const el = new Image()
    await new Promise((res, rej) => { el.onload = res; el.onerror = rej; el.src = url })
    return {
      count: IDPHOTO_PRESETS.length, ratio,
      w: el.naturalWidth, h: el.naturalHeight,
      pw: out.width, ph: out.height, type: out.blob.type, size: out.blob.size,
    }
  })
  check('C2 模块：6 档预设；一寸按 5:7 裁剪并精确导出 295×413 JPEG',
    idMod.count === 6 && idMod.ratio === '5:7' && idMod.w === 295 && idMod.h === 413 &&
    idMod.pw === 295 && idMod.ph === 413 && idMod.type === 'image/jpeg' && idMod.size > 1000,
    JSON.stringify(idMod))

  await page.goto(BASE + '/image-idphoto', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const idInput = await page.$('.dropzone input[type=file]')
  await idInput.uploadFile('/tmp/lf-m4-photo.png')
  await page.waitForSelector('[data-testid=idphoto-preset]', { timeout: 15000 })
  await page.waitForSelector('.crop-single', { timeout: 15000 })
  const idOpts = await page.$$eval('[data-testid=idphoto-preset] option', (els) => els.map((e) => e.value))
  check('C2 UI：证件照模式出现尺寸预设（6 档）与裁剪框', idOpts.length === 6 && idOpts.includes('us-visa'), idOpts.join(','))
  const queueBtn = await page.$('[data-testid=image-add-queue]')
  check('C2 UI：证件照模式不提供「加入队列」（精确像素走本页导出）', !queueBtn)
  await page.click('.panel .btn.a-submit')
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.ok')].some((el) => /证件照/.test(el.textContent)), { timeout: 20000 })
  const idDl = await page.evaluate(() => {
    const b = document.querySelector('.panel .btn.green')
    return b ? b.textContent.trim() : ''
  })
  check('C2 UI：导出成功并给出 exact 尺寸下载按钮', /-idphoto-one\.jpg/.test(idDl), idDl.slice(0, 60))

  /* ---------------- B4：PDF 永久涂黑（模块级 + UI） ---------------- */
  const rdMod = await page.evaluate(async (pdfB64) => {
    const { redactPdf } = await import('/src/lib/pdfredact.js')
    const { pdfjs, ensurePdfWorker } = await import('/src/lib/pdfworker.js')
    const srcBytes = Uint8Array.from(atob(pdfB64), (c) => c.charCodeAt(0))
    const file = new File([srcBytes], 'secret.pdf', { type: 'application/pdf' })
    const res = await redactPdf(file, { marks: { 0: [{ x: 0.05, y: 0.38, w: 0.9, h: 0.2 }] } })
    await ensurePdfWorker()
    const doc = await pdfjs.getDocument({ data: res.bytes.slice(), isEvalSupported: false }).promise
    const p1 = await doc.getPage(1)
    const t1 = (await p1.getTextContent()).items.map((it) => it.str || '').join('')
    const p2 = await doc.getPage(2)
    const t2 = (await p2.getTextContent()).items.map((it) => it.str || '').join('')
    const vp = p1.getViewport({ scale: 1 })
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = 'rgb(255,255,255)'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await p1.render({ canvasContext: ctx, viewport: vp }).promise
    const inside = [...ctx.getImageData(150, 192, 1, 1).data].slice(0, 3)
    const outside = [...ctx.getImageData(150, 40, 1, 1).data].slice(0, 3)
    return {
      pages: res.pages, redacted: res.redactedPages,
      p1text: t1, p2text: t2, inside, outside,
      changed: res.bytes.length !== srcBytes.length,
    }
  }, b64(redactBytes))
  check('B4 模块：涂黑页文字层消失（不可再提取），遮挡区像素为黑、未遮挡区为白',
    rdMod.pages === 2 && rdMod.redacted === 1 &&
    !/SECRET/.test(rdMod.p1text) && /KEEP/.test(rdMod.p2text) &&
    rdMod.inside.every((v) => v < 90) && rdMod.outside.every((v) => v > 220),
    JSON.stringify(rdMod))

  await page.goto(BASE + '/pdf-redact', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const rdWarn = await page.$eval('[data-testid=redact-warn]', (el) => el.textContent)
  check('B4 UI：页面显著提示「文字不可再复制/搜索」与未标注页保持原样',
    /文字/.test(rdWarn) && /不可再复制|不可/.test(rdWarn) && /未标注/.test(rdWarn), rdWarn.slice(0, 80))
  const rdInput = await page.$('.dropzone input[type=file]')
  await rdInput.uploadFile('/tmp/lf-m4-redact.pdf')
  await page.waitForSelector('[data-testid=redact-stage] canvas', { timeout: 15000 })
  await page.waitForFunction(() => {
    const c = document.querySelector('[data-testid=redact-stage] canvas')
    return !!(c && c.width > 10)
  }, { timeout: 15000 })
  const rdDisabledBefore = await page.$eval('[data-testid=pdf-redact-run]', (b) => b.disabled)
  const stageBox = await (await page.$('[data-testid=redact-stage]')).boundingBox()
  await page.mouse.move(stageBox.x + stageBox.width * 0.08, stageBox.y + stageBox.height * 0.40)
  await page.mouse.down()
  await page.mouse.move(stageBox.x + stageBox.width * 0.92, stageBox.y + stageBox.height * 0.60, { steps: 6 })
  await page.mouse.up()
  const rdRects = await page.$$eval('[data-testid=redact-rect]', (els) => els.length)
  check('B4 UI：未画框时按钮禁用；拖拽后在预览上出现 1 个黑框并解锁按钮',
    rdDisabledBefore === true && rdRects === 1 && (await page.$eval('[data-testid=pdf-redact-run]', (b) => b.disabled)) === false,
    `rects=${rdRects}`)
  await page.click('[data-testid=redact-next]')
  await page.waitForFunction(() => /2 \/ 2/.test((document.querySelector('[data-testid=redact-page]') || {}).textContent || ''), { timeout: 10000 })
  const page2Count = await page.$eval('[data-testid=redact-count]', (el) => el.textContent)
  check('B4 UI：翻到第 2 页黑框计数为 0（按页隔离）', /0/.test(page2Count), page2Count)
  await page.click('[data-testid=redact-prev]')
  await page.click('[data-testid=pdf-redact-run]')
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.ok')].some((el) => /涂黑/.test(el.textContent)), { timeout: 30000 })
  check('B4 UI：生成涂黑 PDF 成功提示', true)

  const crossOrigin = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => !n.startsWith(location.origin)).length)
  // 旧地址不再兼容：/pdf?ws=pro&tab=sign 不跳转，落到 404 视图
  await page.goto(BASE + '/pdf?ws=pro&tab=sign', { waitUntil: 'networkidle2' })
  await page.waitForFunction(() => (document.querySelector('h1.page-title') || {}).textContent === '404', { timeout: 10000 })
  const oldPdf = await page.evaluate(() => ({ path: location.pathname, h1: (document.querySelector('h1.page-title') || {}).textContent.trim() }))
  check('旧地址 /pdf?ws=pro&tab=sign 不再跳转，落到 404 视图', oldPdf.path === '/pdf' && oldPdf.h1 === '404', JSON.stringify(oldPdf))
  await page.goto(BASE + '/image-convert?mode=idphoto', { waitUntil: 'networkidle2' })
  await page.waitForFunction(() => (document.querySelector('h1.page-title') || {}).textContent.length > 0, { timeout: 10000 })
  const oldImg = await page.evaluate(() => ({ path: location.pathname, h1: (document.querySelector('h1.page-title') || {}).textContent.trim() }))
  check('旧参数 /image-convert?mode=idphoto 不跳转（停留主入口）', oldImg.path === '/image-convert' && oldImg.h1 !== '404', JSON.stringify(oldImg))

  check('零跨域请求', crossOrigin === 0, String(crossOrigin))
} finally {
  await browser.close()
}

console.log(`\n结果：${results.length - failed}/${results.length} 通过`)
if (failed) process.exit(1)
