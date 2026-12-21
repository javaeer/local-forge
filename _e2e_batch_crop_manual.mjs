// 批量裁剪 e2e — 手动框选专项：验证拖动裁剪框后，产物按框位置真实裁剪。
//  - 注入左红右蓝的 120x60 横图，选 1:1 + manual 定位
//  - 派发 pointer 事件把裁剪框拖到最左侧
//  - 拦截下载产物、解码读像素：产物应全红（若忽略手动框走中心，则会左红右蓝）
//  - canvas 可能位于视口外，故用页面内派发 PointerEvent，不用 page.mouse
import puppeteer from 'puppeteer-core'

const BASE = process.env.BASE || 'http://127.0.0.1:4173/'
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const results = []
let failed = 0
function check(name, ok, detail = '') {
  results.push({ name, ok }); if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] })
try {
  const page = await browser.newPage()
  await page.evaluateOnNewDocument(() => {
    try { localStorage.setItem('lf-locale', 'zh-CN') } catch {}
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

  // 注入左红右蓝 120x60
  const injected = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 120; c.height = 60
    const x = c.getContext('2d')
    x.fillStyle = '#ff0000'; x.fillRect(0, 0, 60, 60)
    x.fillStyle = '#0000ff'; x.fillRect(60, 0, 60, 60)
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
    const f = new File([blob], 'wide.png', { type: 'image/png' })
    const i = document.querySelector('.dropzone input[type=file]')
    const dt = new DataTransfer(); dt.items.add(f); i.files = dt.files
    i.dispatchEvent(new Event('change', { bubbles: true }))
    return 'ok'
  })
  check('注入横图', injected === 'ok')
  await wait(300)

  // 选裁剪 + 1:1 + manual 定位
  await page.evaluate(() => {
    const s = document.querySelector('.panel select')
    s.value = 'image-crop'; s.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await wait(500)
  await page.evaluate(() => {
    const sels = Array.from(document.querySelectorAll('.panel select'))
    const ratio = sels.find((s) => Array.from(s.options).some((o) => o.value === '1:1'))
    ratio.value = '1:1'; ratio.dispatchEvent(new Event('change', { bubbles: true }))
    const loc = sels.find((s) => Array.from(s.options).some((o) => o.value === 'manual'))
    loc.value = 'manual'; loc.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await wait(500)

  // 派发 pointer 事件把框拖到最左
  const dragged = await page.evaluate(() => {
    const cv = document.querySelector('.crop-wall canvas')
    if (!cv) return false
    const r = cv.getBoundingClientRect()
    const mk = (type, cx, cy) => new PointerEvent(type, { clientX: cx, clientY: cy, bubbles: true, pointerId: 1, pointerType: 'mouse' })
    const sx = r.left + r.width * 0.5, sy = r.top + r.height * 0.5
    cv.dispatchEvent(mk('pointerdown', sx, sy))
    for (let i = 1; i <= 10; i++) cv.dispatchEvent(mk('pointermove', sx - (r.width * 0.45) * i / 10, sy))
    cv.dispatchEvent(mk('pointerup', sx - r.width * 0.45, sy))
    return true
  })
  check('拖动裁剪框', dragged)
  await wait(300)
  const manualTag = await page.evaluate(() => document.querySelectorAll('.crop-tag').length >= 1)
  check('手动覆盖标记出现', manualTag)

  // 跑队列 + 下载产物
  await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('.panel button.btn')).find((b) => /开始批处理/.test(b.textContent))
    if (b) b.click()
  })
  await wait(1500)
  const done = await page.evaluate(() => document.querySelectorAll('.qitem.done').length >= 1 && document.querySelectorAll('.qitem.error').length === 0)
  check('裁剪队列完成', done)
  await page.evaluate(() => { const b = document.querySelector('.qitem.done button'); if (b) b.click() })
  await wait(400)

  // 产物级断言：拖到最左 → 产物应全红
  const out = await page.evaluate(async () => {
    const blob = window.__blobs[window.__blobs.length - 1]
    if (!blob) return { error: 'no blob' }
    const bmp = await createImageBitmap(blob)
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height
    const ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0)
    const px = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3)
    return { size: [bmp.width, bmp.height], left: px(Math.floor(bmp.width * 0.1), Math.floor(bmp.height / 2)), right: px(Math.floor(bmp.width * 0.9), Math.floor(bmp.height / 2)) }
  })
  if (out.error) check('产物级：能捕获产物', false, out.error)
  else {
    const is60 = out.size[0] === 60 && out.size[1] === 60
    const allRed = out.left[0] > 150 && out.right[0] > 150 && out.left[2] < 80 && out.right[2] < 80
    check('产物级：手动框拖最左 → 60x60 全红（真裁剪，非中心/原图）', is60 && allRed, `${out.size.join('x')} 左=${out.left} 右=${out.right}`)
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
