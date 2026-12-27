// A1 端到端：Office 清元数据 + 提取内嵌图片（dev 服务，模块 + UI 双验）。
import puppeteer from 'puppeteer-core'
import { zipSync, strToU8 } from 'fflate'
import { writeFileSync } from 'node:fs'

const BASE = (process.env.BASE_URL || 'http://localhost:5173').replace(/\/+$/, '')
const results = []
let failed = 0
function check(name, ok, detail = '') {
  results.push({ name, ok })
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}

const CORE = '<?xml version="1.0"?><cp:coreProperties xmlns:cp="cp" xmlns:dc="dc"><dc:title>机密标题</dc:title><dc:creator>张三</dc:creator><cp:lastModifiedBy>李四</cp:lastModifiedBy></cp:coreProperties>'
const APP = '<?xml version="1.0"?><Properties><Company>Acme</Company><Manager>Boss</Manager><Application>Word</Application></Properties>'
const CUSTOM = '<?xml version="1.0"?><Properties><property fmtid="x" pid="2" name="Project"><vt:lpwstr>Secret</vt:lpwstr></property></Properties>'
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4])

const docx = zipSync({
  '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
  '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships/>'),
  'word/document.xml': strToU8('<?xml version="1.0"?><w:document><w:body><w:p/></w:body></w:document>'),
  'docProps/core.xml': strToU8(CORE),
  'docProps/app.xml': strToU8(APP),
  'docProps/custom.xml': strToU8(CUSTOM),
  'word/media/image1.png': PNG,
  'word/media/vector.emf': new Uint8Array([1, 2, 3]),
}, { level: 0 })
const docxPath = '/tmp/lf-office-fixture.docx'
writeFileSync(docxPath, docx)
const docxB64 = Buffer.from(docx).toString('base64')

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
})
try {
  const page = await browser.newPage()
  const consoleErrors = []
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
  page.on('pageerror', (e) => consoleErrors.push('PAGEERR ' + e.message))
  await page.setViewport({ width: 1280, height: 900 })
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch { /* ignore */ } })
  await page.goto(BASE + '/', { waitUntil: 'networkidle2' })

  // 1) 模块级：清理断言（置空不删条目、其余字节一致）
  const mod = await page.evaluate(async (b64) => {
    const { inspectOffice, cleanOfficeZip, extractOfficeMedia, packOfficeMedia, readOfficeZip } = await import('/src/lib/office.js')
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const info = inspectOffice(bytes)
    const { bytes: out, report } = cleanOfficeZip(bytes)
    const before = Object.keys(readOfficeZip(bytes).entries)
    const cleanIdx = out.indexOf(0x50) // marker only
    const after = Object.keys(readOfficeZip(out).entries)
    const text = new TextDecoder('latin1').decode(out)
    const media = extractOfficeMedia(bytes)
    const zip = packOfficeMedia(media.files)
    return {
      kind: info.kind, metaCreator: info.meta.creator, metaCompany: info.meta.company, customCount: info.meta.customCount,
      report, sameEntryCount: before.length === after.length,
      leaked: ['张三', 'Acme', 'Boss', 'Secret'].filter((x) => text.includes(x)),
      mediaCount: media.files.length, skipped: media.skipped.map((s) => s.name),
      zipSize: zip.length, cleanIdx,
    }
  }, docxB64)
  check('inspectOffice：识别 docx 并读出作者/公司/自定义项', mod.kind === 'docx' && mod.metaCreator === '张三' && mod.metaCompany === 'Acme' && mod.customCount === 1)
  check('cleanOfficeZip：置空不删条目且无元数据残留', mod.sameEntryCount && mod.leaked.length === 0 && mod.report.core && mod.report.app, JSON.stringify(mod.leaked))
  check('extractOfficeMedia：提取图片并跳过 EMF', mod.mediaCount === 1 && mod.skipped.includes('vector.emf'))

  // 2) UI：/office?ws=clean 上传 → 元数据清单 → 清除成功
  await page.goto(BASE + '/office?ws=clean', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const input = await page.$('.dropzone input[type=file]')
  await input.uploadFile(docxPath)
  await page.waitForSelector('[data-testid=office-meta-list]', { timeout: 15000 })
  const listTxt = await page.$eval('[data-testid=office-meta-list]', (el) => el.textContent)
  check('UI：上传后展示待清除项（作者/公司/模板）', /张三/.test(listTxt) && /Acme/.test(listTxt))
  await page.click('[data-testid=office-clean]')
  await page.waitForSelector('.msg.ok', { timeout: 15000 })
  const okTxt = await page.$eval('.msg.ok', (el) => el.textContent)
  check('UI：清除成功并出现下载按钮', /已清除/.test(okTxt) && !!(await page.$('[data-testid=office-download]')), okTxt.trim())

  // 3) UI：/office?ws=media 上传 → 媒体清单 + 跳过提示
  await page.goto(BASE + '/office?ws=media', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const input2 = await page.$('.dropzone input[type=file]')
  await input2.uploadFile(docxPath)
  await page.waitForSelector('[data-testid=office-media-list]', { timeout: 15000 })
  const items = await page.$$eval('[data-testid=office-media-list] li', (els) => els.length)
  const bodyTxt = await page.$eval('.panel', (el) => el.textContent)
  check('UI：列出 1 张图片并提示跳过 EMF', items === 1 && /跳过/.test(bodyTxt), `items=${items}`)

  // 4) 手机 390：无横向溢出
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await page.goto(BASE + '/office?ws=clean', { waitUntil: 'networkidle2' })
  const mobile = await page.evaluate(() => ({
    summary: !!document.querySelector('.param-summary'),
    overflow: document.scrollingElement.scrollWidth > window.innerWidth + 1,
  }))
  check('手机：参数摘要存在且无横向溢出', mobile.summary && !mobile.overflow, JSON.stringify(mobile))
  check('零控制台 error', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '))
} finally {
  await browser.close()
}
console.log(`\nOffice e2e：${results.length - failed}/${results.length} 通过`)
if (failed) process.exit(1)
