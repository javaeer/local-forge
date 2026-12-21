// 批量裁剪 e2e — [A] 同源比例默认框留边距 + [B] 框外拖新框专项。
//  - 注入 2:3 竖图（上绿/中黄/下红三段），比例 2:3 + manual 定位
//  - [A] 不改框直接处理：产物高度应≈原高 90%（默认框留边，非满图恒等）
//  - [B] 在框外空白拖出新框覆盖上半部：产物应以绿色为主（新框真的生效）
//  - canvas 可能位于视口外，故用页面内派发 PointerEvent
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

  const inject = async () => page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 300; c.height = 450 // 2:3
    const x = c.getContext('2d')
    x.fillStyle = '#00ff00'; x.fillRect(0, 0, 300, 150)   // 上绿
    x.fillStyle = '#ffff00'; x.fillRect(0, 150, 300, 150) // 中黄
    x.fillStyle = '#ff0000'; x.fillRect(0, 300, 300, 150) // 下红
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
    const f = new File([blob], 'tall.png', { type: 'image/png' })
    const i = document.querySelector('.dropzone input[type=file]')
    const dt = new DataTransfer(); dt.items.add(f); i.files = dt.files
    i.dispatchEvent(new Event('change', { bubbles: true }))
    return 'ok'
  })
  check('注入 2:3 竖图', (await inject()) === 'ok')
  await wait(300)

  const setup = async () => {
    await page.evaluate(() => {
      const s = document.querySelector('.panel select')
      s.value = 'image-crop'; s.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await wait(500)
    await page.evaluate(() => {
      const sels = Array.from(document.querySelectorAll('.panel select'))
      const ratio = sels.find((s) => Array.from(s.options).some((o) => o.value === '2:3'))
      ratio.value = '2:3'; ratio.dispatchEvent(new Event('change', { bubbles: true }))
      const loc = sels.find((s) => Array.from(s.options).some((o) => o.value === 'manual'))
      loc.value = 'manual'; loc.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await wait(500)
  }
  await setup()

  // 工具：跑队列并解码最后一个产物
  const runAndDecode = async () => {
    await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('.panel button.btn')).find((b) => /开始批处理/.test(b.textContent))
      if (b) b.click()
    })
    await wait(1600)
    const ok = await page.evaluate(() => document.querySelectorAll('.qitem.done').length >= 1 && document.querySelectorAll('.qitem.error').length === 0)
    if (!ok) return { error: 'queue-failed' }
    // 记录点击下载前的 blob 数；decodeToImageData 会用 createObjectURL 生成源图 blob，
    // 故产物取「新增的最后一个」，而非全局最后一个。
    const beforeCount = await page.evaluate(() => window.__blobs.length)
    await page.evaluate(() => { const b = document.querySelector('.qitem.done button'); if (b) b.click() })
    await wait(400)
    return page.evaluate(async (beforeCount) => {
      const blobs = window.__blobs
      if (blobs.length <= beforeCount) return { error: 'no new blob' }
      // 新增 blob 里挑尺寸最大的图像（产物 JPEG/PNG 通常大于源图预览）；这里只有一个新增产物
      const blob = blobs[blobs.length - 1]
      const bmp = await createImageBitmap(blob)
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height
      const ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0)
      const px = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3)
      return {
        size: [bmp.width, bmp.height],
        top: px(Math.floor(bmp.width / 2), Math.floor(bmp.height * 0.15)),
        mid: px(Math.floor(bmp.width / 2), Math.floor(bmp.height * 0.5)),
        bottom: px(Math.floor(bmp.width / 2), Math.floor(bmp.height * 0.85)),
      }
    }, beforeCount)
  }

  // ===== [A] 默认框留边：不拖框直接处理，产物高度≈450*0.9=405 =====
  const a = await runAndDecode()
  if (a.error) check('[A] 队列与产物捕获', false, a.error)
  else {
    const h = a.size[1]
    check('[A] 同源比例默认框留边（产物高≈405 而非满图 450）',
      h >= 380 && h <= 425, `产物 ${a.size.join('x')}，期望高≈405`)
    check('[A] 默认框居中：上绿/中黄/下红三段都在',
      a.top[1] > 150 && a.mid[1] > 150 && a.bottom[0] > 150,
      `top=${a.top} mid=${a.mid} bottom=${a.bottom}`)
  }

  // ===== [B] 框外拖新框：重新注入图，在 canvas 左上角空白拖出新框覆盖上半部 =====
  await inject()
  await wait(300)
  await setup()
  const drew = await page.evaluate(() => {
    const cv = document.querySelector('.crop-wall canvas')
    if (!cv) return false
    const r = cv.getBoundingClientRect()
    const mk = (type, cx, cy) => new PointerEvent(type, { clientX: cx, clientY: cy, bubbles: true, pointerId: 1, pointerType: 'mouse' })
    // 默认框 90% 居中，四周留 ~5% 空白。从左上角空白 (2%,2%) 拖到 (60%,40%)，画一个偏上的新框
    const sx = r.left + r.width * 0.02, sy = r.top + r.height * 0.02
    cv.dispatchEvent(mk('pointerdown', sx, sy))
    for (let i = 1; i <= 12; i++) {
      cv.dispatchEvent(mk('pointermove', sx + (r.width * 0.58) * i / 12, sy + (r.height * 0.38) * i / 12))
    }
    cv.dispatchEvent(mk('pointerup', sx + r.width * 0.58, sy + r.height * 0.38))
    return true
  })
  check('[B] 框外拖新框事件派发', drew)
  await wait(300)
  const manualTag = await page.evaluate(() => document.querySelectorAll('.crop-tag').length >= 1)
  check('[B] 新框产生手动覆盖标记', manualTag)

  const b = await runAndDecode()
  if (b.error) check('[B] 队列与产物捕获', false, b.error)
  else {
    // 新框覆盖上半部（绿+部分黄），产物中心应在上半部 → 偏绿/黄，不应是底部红
    const greenish = b.top[1] > 120
    const notBottomRed = !(b.top[0] > 180 && b.top[1] < 80)
    check('[B] 新框生效：产物上半部以绿/黄为主（非整图含底红）',
      greenish && notBottomRed,
      `产物 ${b.size.join('x')} top=${b.top} mid=${b.mid} bottom=${b.bottom}`)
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
