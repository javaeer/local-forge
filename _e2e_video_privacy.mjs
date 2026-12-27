// 视频隐私清理页 e2e：守护 P0+P1 三 tab 可用 + P2 门控（开源版不暴露 L3、零模型请求）。
// CP2 门禁：未解锁时不得加载 mediapipe bundle / WASM / 模型，也不得发跨域请求。
import puppeteer from 'puppeteer-core'

const BASE = process.env.BASE || 'http://127.0.0.1:4173/'
const ORIGIN = new URL(BASE).origin
const results = []
let failed = 0
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}

const CHROME = process.env.CHROME_PATH || process.env.CHROMIUM_PATH || '/usr/bin/chromium'
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
})
try {
  const page = await browser.newPage()
  try { await page.setBypassServiceWorker(true) } catch { /* 老版本忽略 */ }
  await page.setViewport({ width: 1280, height: 900 })
  const external = []
  const modelReqs = []
  page.on('request', (req) => {
    const url = req.url()
    if (/mediapipe|vision_bundle|vision_wasm|blaze_face/i.test(url)) modelReqs.push(url)
    try {
      const u = new URL(url)
      if ((u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== ORIGIN) external.push(url)
    } catch { /* data/blob 忽略 */ }
  })

  await page.goto(new URL('/video-privacy', BASE).href, { waitUntil: 'networkidle0' })
  const title = await page.title()
  check('视频隐私页可加载', typeof title === 'string' && title.length > 0, title)

  const tabs = await page.$$eval('.tabs button', (els) => els.map((e) => e.textContent.trim()))
  check('P0+P1 三个基础 tab 存在', tabs.length >= 3, tabs.join(' | '))

  const hasAi = await page.$$eval('.tabs button', (els) =>
    els.some((e) => /AI|人脸/i.test(e.textContent)))
  check('开源版不暴露 L3 AI tab（门控锁定）', !hasAi)

  const proLinks = await page.$$eval('a[href="https://lf.yunlou.net.cn"]', (els) => els.length)
  check('开源版视频隐私页无常驻 Pro 入口', proLinks === 0, `找到 ${proLinks} 个`)
  await page.goto(new URL('/about', BASE).href, { waitUntil: 'networkidle0' })
  const aboutLink = await page.$$eval('[data-testid="pro-entry-about"]', (els) => els.length)
  check('Pro 导流仅保留在关于页文本链接', aboutLink === 1, `找到 ${aboutLink} 个`)

  check('零模型请求（未解锁不加载 mediapipe）', modelReqs.length === 0, modelReqs.slice(0, 2).join(', '))
  check('零跨域请求', external.length === 0, external.slice(0, 2).join(', '))
} finally {
  await browser.close()
}

console.log(`\n视频隐私页 e2e：${failed ? '✗ 失败' : '✓ 通过'}（${results.length} 项）`)
process.exit(failed ? 1 : 0)
