// 批量裁剪 e2e：验证 image-crop 在真实浏览器里跑通闭环。
//  - /batch 选择「批量裁剪」操作，出现比例 / 定位 / 预览墙
//  - 注入一张左红右蓝的 120x60 横图，选 1:1 + 正中锚点，跑队列
//  - 【关键】拦截下载产物、解码读真实像素尺寸，断言产物是 60x60 正方形且内容
//    来自裁剪区域（左红右蓝），防止「只改文件名、输出原图」的回归
//  - 预览墙画出裁剪框（canvas），手动框选可写回
//  - 结果可打包 ZIP
import puppeteer from 'puppeteer-core'

const BASE = process.env.BASE || 'http://127.0.0.1:4173/'
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const results = []
let failed = 0
function check(name, ok, detail = '') {
  results.push({ name, ok })
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
})
try {
  const page = await browser.newPage()
  await page.evaluateOnNewDocument(() => {
    try { localStorage.setItem('lf-locale', 'zh-CN') } catch {}
    // hook createObjectURL：捕获所有下载产物 Blob，供产物级尺寸/像素断言
    window.__blobs = []
    const orig = URL.createObjectURL.bind(URL)
    URL.createObjectURL = (obj) => { if (obj instanceof Blob) window.__blobs.push(obj); return orig(obj) }
  })
  await page.setViewport({ width: 1280, height: 1000 })
  const errs = []
  page.on('pageerror', (e) => errs.push(String(e)))
  await page.goto(BASE + 'batch', { waitUntil: 'networkidle0' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  await wait(300)

  // 注入 120x60 横图：左半(0-59)红、右半(60-119)蓝。1:1 正中裁剪应得 60x60 左红右蓝。
  const injected = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 120; c.height = 60
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#ff0000'; ctx.fillRect(0, 0, 60, 60)
    ctx.fillStyle = '#0000ff'; ctx.fillRect(60, 0, 60, 60)
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'))
    const file = new File([blob], 'wide.png', { type: 'image/png' })
    const input = document.querySelector('.dropzone input[type=file]')
    const dt = new DataTransfer(); dt.items.add(file); input.files = dt.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return 'ok'
  })
  check('注入横图', injected === 'ok')
  await wait(300)

  // 选批量裁剪操作
  const opPicked = await page.evaluate(() => {
    const sel = document.querySelector('.panel select')
    if (!sel) return 'no-select'
    const opt = Array.from(sel.options).find((o) => o.value === 'image-crop')
    if (!opt) return 'no-crop-op'
    sel.value = 'image-crop'
    sel.dispatchEvent(new Event('change', { bubbles: true }))
    return 'ok'
  })
  check('可选「批量裁剪」操作', opPicked === 'ok', opPicked)
  await wait(600)

  // 预览墙：出现裁剪框 canvas（裁剪比例 select + 预览 canvas）
  const preview = await page.evaluate(() => ({
    selects: document.querySelectorAll('.panel select').length,
    cropWall: !!document.querySelector('.crop-wall'),
    cropCanvas: document.querySelectorAll('.crop-wall canvas').length,
    ratioOpts: Array.from(document.querySelectorAll('.panel select')).map((s) => Array.from(s.options).map((o) => o.value)).find((a) => a.includes('1:1')) || [],
  }))
  check('预览墙出现', preview.cropWall, `canvas=${preview.cropCanvas}`)
  check('裁剪框 canvas 渲染', preview.cropCanvas >= 1)
  check('比例含 1:1/4:3/16:9/9:16', ['1:1', '4:3', '16:9', '9:16'].every((r) => preview.ratioOpts.includes(r)), preview.ratioOpts.join(','))

  // 设 1:1 + 正中锚点（内容可预测：产物应左红右蓝）
  await page.evaluate(() => {
    const sels = Array.from(document.querySelectorAll('.panel select'))
    const ratioSel = sels.find((s) => Array.from(s.options).some((o) => o.value === '1:1'))
    if (ratioSel) { ratioSel.value = '1:1'; ratioSel.dispatchEvent(new Event('change', { bubbles: true })) }
    const locSel = sels.find((s) => Array.from(s.options).some((o) => o.value === 'anchor'))
    if (locSel) { locSel.value = 'anchor'; locSel.dispatchEvent(new Event('change', { bubbles: true })) }
  })
  await wait(400)
  await page.evaluate(() => {
    const cells = document.querySelectorAll('.anchor-cell')
    if (cells[4]) cells[4].click() // middle-center
  })
  await wait(200)

  // 跑队列
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('.panel button.btn')).find((b) => /开始批处理/.test(b.textContent))
    if (btn) btn.click()
  })
  await wait(1500)

  const done = await page.evaluate(() => ({
    doneItems: document.querySelectorAll('.qitem.done').length,
    zipBtn: !!Array.from(document.querySelectorAll('button')).find((b) => /打包全部/.test(b.textContent)),
    errItems: document.querySelectorAll('.qitem.error').length,
  }))
  check('裁剪队列完成', done.doneItems >= 1 && done.errItems === 0, `done=${done.doneItems} err=${done.errItems}`)
  check('出现 ZIP 打包入口', done.zipBtn)

  // 【产物级断言】点单图下载 → 捕获 Blob → 解码读真实尺寸 + 采样像素
  await page.evaluate(() => { const b = document.querySelector('.qitem.done button'); if (b) b.click() })
  await wait(400)
  const out = await page.evaluate(async () => {
    const blob = window.__blobs[window.__blobs.length - 1]
    if (!blob) return { error: 'no blob captured' }
    const bmp = await createImageBitmap(blob)
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height
    const ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0)
    const px = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3)
    return { size: [bmp.width, bmp.height], type: blob.type,
      left: px(Math.floor(bmp.width * 0.1), Math.floor(bmp.height / 2)),
      right: px(Math.floor(bmp.width * 0.9), Math.floor(bmp.height / 2)) }
  })
  if (out.error) check('产物级：能捕获下载产物', false, out.error)
  else {
    const is60 = out.size[0] === 60 && out.size[1] === 60
    const leftRed = out.left[0] > 150 && out.left[2] < 80
    const rightBlue = out.right[2] > 150 && out.right[0] < 80
    check('产物级：120x60 → 1:1 得 60x60 正方形', is60, out.size.join('x'))
    check('产物级：内容是裁剪区域（左红右蓝，非原图缩放）', leftRed && rightBlue, `左=${out.left} 右=${out.right}`)
  }
  check('运行期无 JS 异常', errs.length === 0, errs.slice(0, 2).join(' | '))

  console.log(`\n结果：${results.length - failed}/${results.length} 通过`)
  process.exit(failed ? 1 : 0)
} catch (e) {
  console.error('E2E 异常：', e.message)
  process.exit(1)
} finally {
  await browser.close()
}
