// 文档解锁 · 真实恢复闭环 e2e（dev server，浏览器内多核 Worker）。
// 生成 AES-256 弱口令 ZIP → detect → recoverPassword（真实 Worker）→ 验证找回密码。
// 这是 P2/P3/P4 引擎的真正端到端验收，不是接口桩。
import puppeteer from 'puppeteer-core'

const BASE = process.env.BASE || 'http://127.0.0.1:5173/'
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
  const external = []
  page.on('request', (req) => {
    try {
      const u = new URL(req.url())
      if ((u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== ORIGIN) external.push(req.url())
    } catch { /* data/blob 忽略 */ }
  })
  await page.goto(new URL('/#/doc-unlock', BASE).href, { waitUntil: 'domcontentloaded' })

  // 浏览器内：生成弱口令加密 ZIP → detect → 真实 Worker 恢复（COMMON 词表命中）
  const result = await page.evaluate(async () => {
    const { ZipWriter, BlobWriter, TextReader } = await import('/node_modules/@zip.js/zip.js/index.js')
    const { detectFile, recoverPassword, COMMON } = await import('/src/lib/recover/index.js')

    const writer = new ZipWriter(new BlobWriter('application/zip'), { password: '123456', encryptionStrength: 3 })
    await writer.add('secret.txt', new TextReader('hello secret'))
    const blob = await writer.close()
    const bytes = new Uint8Array(await blob.arrayBuffer())

    const info = detectFile(bytes, 'secret.zip')
    if (!info.canRecover) return { error: 'detect 未识别可恢复', kind: info.kind }

    // 弱密码 123456 在 COMMON 词表内，几步内命中；限制线程=2 避免资源占用
    const r = await recoverPassword(info, {
      useCommon: true, numWorkers: 2, brute: null,
    }, {})
    return { kind: info.kind, found: r.found, checked: r.totalChecked, error: r.error }
  })

  check('真实 Worker 恢复 AES-ZIP 弱口令', result.found === '123456', JSON.stringify(result))
  check('恢复不依赖暴力（字典快速命中）', (result.checked || 0) < 500, `尝试 ${result.checked} 次`)
  check('恢复过程零跨域请求', external.length === 0, external.slice(0, 3).join(', '))
} finally {
  await browser.close()
}

console.log(`\n文档解锁真实恢复 e2e：${failed ? '✗ 失败' : '✓ 通过'}（${results.length} 项）`)
process.exit(failed ? 1 : 0)
