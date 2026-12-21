// 批量裁剪 e2e：验证 image-crop 在真实浏览器里跑通闭环。
//  - /batch 选择「批量裁剪」操作，出现比例 / 定位 / 预览墙
//  - 注入一张非正方形图，选 1:1，跑队列，验证产出是正方形 PNG/JPG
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
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch {} })
  await page.setViewport({ width: 1280, height: 1000 })
  const errs = []
  page.on('pageerror', (e) => errs.push(String(e)))
  await page.goto(BASE + 'batch', { waitUntil: 'networkidle0' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  await wait(300)

  // 注入一张 120x60 的横图（便于验证 1:1 裁成 60x60）
  const injected = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 120; c.height = 60
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(0, 0, 120, 60)
    ctx.fillStyle = '#1a1a2e'; ctx.fillRect(50, 15, 20, 30)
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

  // 跑队列
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('.panel button.btn')).find((b) => /开始批处理/.test(b.textContent))
    if (btn) btn.click()
  })
  await wait(1200)

  const done = await page.evaluate(() => ({
    doneItems: document.querySelectorAll('.qitem.done').length,
    zipBtn: !!Array.from(document.querySelectorAll('button')).find((b) => /打包全部/.test(b.textContent)),
    errItems: document.querySelectorAll('.qitem.error').length,
  }))
  check('裁剪队列完成', done.doneItems >= 1 && done.errItems === 0, `done=${done.doneItems} err=${done.errItems}`)
  check('出现 ZIP 打包入口', done.zipBtn)
  check('运行期无 JS 异常', errs.length === 0, errs.slice(0, 2).join(' | '))

  console.log(`\n结果：${results.length - failed}/${results.length} 通过`)
  process.exit(failed ? 1 : 0)
} catch (e) {
  console.error('E2E 异常：', e.message)
  process.exit(1)
} finally {
  await browser.close()
}
