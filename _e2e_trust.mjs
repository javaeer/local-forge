// G1 端到端：响应头 CSP / COOP / COEP + 核心页零跨源 + 外置主题脚本可加载（preview）。
import puppeteer from 'puppeteer-core'

const BASE = (process.env.BASE_URL || 'http://127.0.0.1:4173').replace(/\/+$/, '')
const results = []
let failed = 0
function check(name, ok, detail = '') {
  results.push({ name, ok })
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
})
try {
  const page = await browser.newPage()
  const consoleErrors = []
  const crossOrigin = []
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
  page.on('pageerror', (e) => consoleErrors.push('PAGEERR ' + e.message))
  page.on('request', (r) => {
    const u = r.url()
    if (!u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith('about:')) crossOrigin.push(u)
  })
  await page.setViewport({ width: 1280, height: 900 })
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch { /* ignore */ } })

  await page.goto(BASE + '/', { waitUntil: 'networkidle2' })

  // 1) 响应头：CSP 关键指令 + COOP/COEP
  const headers = await page.evaluate(async () => {
    const r = await fetch(location.href, { cache: 'no-store' })
    const h = {}
    for (const k of ['content-security-policy', 'cross-origin-opener-policy', 'cross-origin-embedder-policy', 'x-content-type-options']) {
      h[k] = r.headers.get(k) || ''
    }
    return h
  })
  const csp = headers['content-security-policy']
  check('响应头含 CSP', csp.length > 0)
  for (const d of ["default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", 'worker-src', "frame-ancestors 'none'", "object-src 'none'"]) {
    check(`CSP 含指令 ${d}`, csp.includes(d))
  }
  check('CSP script-src 含 blob:（ffmpeg 核心以 blob URL 动态 import）', /script-src[^;]*\bblob:/.test(csp))
  check('响应头含 COOP/COEP（SharedArrayBuffer 前提）',
    headers['cross-origin-opener-policy'] === 'same-origin' && headers['cross-origin-embedder-policy'] === 'require-corp',
    JSON.stringify({ coop: headers['cross-origin-opener-policy'], coep: headers['cross-origin-embedder-policy'] }))
  check('响应头含 nosniff', headers['x-content-type-options'] === 'nosniff')

  // 2) 外置首帧主题脚本可加载并已生效（html 有 data-theme）
  const theme = await page.evaluate(() => ({
    theme: document.documentElement.getAttribute('data-theme'),
    hasBoot: !!document.querySelector('script[src="/theme-boot.js"]'),
  }))
  check('首帧主题脚本外置且生效（html[data-theme]）', theme.hasBoot && !!theme.theme, JSON.stringify(theme))

  // 3) 核心页零跨源
  for (const route of ['/pdf?ws=tools&mode=privacy', '/image-convert?mode=compress', '/office?ws=clean']) {
    await page.goto(BASE + route, { waitUntil: 'networkidle2' })
    await new Promise((r) => setTimeout(r, 400))
  }
  check('核心页零跨源请求', crossOrigin.length === 0, crossOrigin.slice(0, 3).join(', '))

  // 4) 无 CSP 拦截 / 控制台错误
  const cspViolations = consoleErrors.filter((e) => /Content Security Policy|Refused to/i.test(e))
  check('无 CSP 拦截报错', cspViolations.length === 0, cspViolations.slice(0, 2).join(' | '))
  check('零控制台 error', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '))
} finally {
  await browser.close()
}
console.log(`\nTrust e2e：${results.length - failed}/${results.length} 通过`)
if (failed) process.exit(1)
