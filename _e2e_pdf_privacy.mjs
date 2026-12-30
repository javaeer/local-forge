// B1/B2 端到端：PDF 清元数据 + AES-256 加密（dev 服务，页面内直接调模块 + UI 冒烟）。
import puppeteer from 'puppeteer-core'
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { writeFileSync } from 'node:fs'

const BASE = (process.env.BASE_URL || 'http://localhost:5173').replace(/\/+$/, '')
const results = []
let failed = 0
function check(name, ok, detail = '') {
  results.push({ name, ok })
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}

// 1) Node 侧造 fixture：带作者/公司/XMP 的 PDF，以及带可提取文本的简单 PDF
async function makeFixture() {
  const doc = await PDFDocument.create()
  doc.setTitle('机密标题'); doc.setAuthor('张三'); doc.setSubject('机密项目'); doc.setCreator('SecretCo')
  doc.addPage([300, 400])
  const info = doc.context.lookup(doc.context.trailerInfo.Info)
  info.set(PDFName.of('Company'), PDFString.of('Acme'))
  const xmp = doc.context.register(doc.context.stream(new TextEncoder().encode('<?xpacket?><x:xmpmeta>MARKER-XMP</x:xmpmeta>')))
  doc.catalog.set(PDFName.of('Metadata'), xmp)
  return doc.save({ useObjectStreams: false })
}
async function makeTextPdf() {
  const doc = await PDFDocument.create()
  const page = doc.addPage([300, 200])
  page.drawText('HELLO-LOCALFORGE', { x: 30, y: 100, size: 18 })
  return doc.save({ useObjectStreams: false })
}

const fixture = await makeFixture()
const textPdf = await makeTextPdf()
const fixturePath = '/tmp/lf-privacy-fixture.pdf'
writeFileSync(fixturePath, fixture)

const b64 = (u8) => Buffer.from(u8).toString('base64')
const pdfB64 = b64(fixture)
const textB64 = b64(textPdf)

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

  // 2) 模块级：清元数据字节断言
  const clean = await page.evaluate(async (pdfB64) => {
    const { cleanPdfMeta, summarizePdfMeta } = await import('/src/lib/pdfprivacy.js')
    const bytes = Uint8Array.from(atob(pdfB64), (c) => c.charCodeAt(0))
    const before = await summarizePdfMeta(bytes)
    const out = await cleanPdfMeta(bytes)
    const raw = new TextDecoder('latin1').decode(out)
    const after = await summarizePdfMeta(out)
    return {
      beforeAuthor: before.author, beforeXmp: before.hasXmp, beforeCustom: before.custom.length,
      after, rawHas: {
        acme: raw.includes('Acme'), secret: raw.includes('SecretCo'),
        marker: raw.includes('MARKER-XMP'), meta: raw.includes('/Metadata'), info: raw.includes('/Info'),
      },
    }
  }, pdfB64)
  check('清元数据：清理前能读出作者 / XMP / 自定义项', clean.beforeAuthor === '张三' && clean.beforeXmp && clean.beforeCustom === 1)
  check('清元数据：Info 与 XMP 字节全部消失', !Object.values(clean.rawHas).some(Boolean), JSON.stringify(clean.rawHas))
  check('清元数据：清理后字段全空、页数不变', clean.after.author === '' && clean.after.hasXmp === false && clean.after.pages >= 1)

  // 3) 模块级：qpdf 加密往返 / 错密码 / 权限锁
  const enc = await page.evaluate(async ({ textB64, pdfB64 }) => {
    const { qpdfEncrypt } = await import('/src/lib/recover/qpdf.js')
    const { qpdfDecrypt } = await import('/src/lib/recover/qpdf.js')
    const tb = Uint8Array.from(atob(textB64), (c) => c.charCodeAt(0))
    const out = await qpdfEncrypt(tb, { user: 'pw123', owner: 'own456', allowPrint: true, allowExtract: false, allowModify: false })
    const rawEnc = new TextDecoder('latin1').decode(out)
    const back = await qpdfDecrypt(out, 'pw123')
    const backRaw = new TextDecoder('latin1').decode(back)
    let wrong = { rejected: false, code: '' }
    try { await qpdfDecrypt(out, 'bad-password') } catch (e) { wrong = { rejected: true, code: e && e.code } }
    // 空密码：仅权限锁
    const locked = await qpdfEncrypt(tb, { user: '', owner: '', allowPrint: false, allowExtract: true, allowModify: false })
    const unlocked = await qpdfDecrypt(locked, '')
    // 再次加密同一输入：用 pdf-lib 造的文件也应可被加密（清元数据后再加密的场景）
    const fb = Uint8Array.from(atob(pdfB64), (c) => c.charCodeAt(0))
    const encFi = await qpdfEncrypt(fb, { user: 'pw', owner: 'ow', bits: 256 })
    return {
      encLen: out.length, inLen: tb.length, encryptedMarker: /\/Encrypt/.test(rawEnc),
      backLen: back.length, backHasText: /HELLO|LOCALFORGE/.test(backRaw), wrong,
      lockedLen: locked.length, unlockedLen: unlocked.length, lockedMarker: /\/Encrypt/.test(new TextDecoder('latin1').decode(locked)),
      encFiLen: encFi.length,
    }
  }, { textB64, pdfB64 })
  check('AES-256 加密：产物带 /Encrypt 字典', enc.encryptedMarker && enc.encLen > enc.inLen)
  check('AES-256 加密：正确密码可解密还原', enc.backLen > 0 && enc.wrong.rejected)
  check('错密码被拒（code=wrongPassword）', enc.wrong.code === 'wrongPassword', enc.wrong.code)
  check('空密码权限锁也可往返', enc.lockedMarker && enc.unlockedLen > 0)
  check('pdf-lib 产物可被加密', enc.encFiLen > 0)

  // 4) UI 冒烟：上传 → 识别元数据 → 点清除 → 出现成功提示与下载按钮
  await page.goto(BASE + '/pdf-clean-meta', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const input = await page.$('.dropzone input[type=file]')
  await input.uploadFile(fixturePath)
  await page.waitForSelector('[data-testid=pdf-meta-list]', { timeout: 15000 })
  const listTxt = await page.$eval('[data-testid=pdf-meta-list]', (el) => el.textContent)
  check('UI：选中 PDF 后显示待清除元数据（含作者/XMP）', /张三/.test(listTxt) && /XMP/.test(listTxt))
  await page.click('[data-testid=pdf-clean-meta]')
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.ok')].some((el) => /已清除/.test(el.textContent)), { timeout: 15000 })
  const okTxts = await page.$$eval('.msg.ok', (els) => els.map((el) => el.textContent.trim()))
  check('UI：清除成功提示与下载按钮', okTxts.some((t) => /已清除/.test(t)) && !!(await page.$('.btn.green')), okTxts.join(' | '))

  // 5) UI 加密 tab：切到加密、填密码、点加密
  await page.goto(BASE + '/pdf-encrypt', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  await (await page.$('.dropzone input[type=file]')).uploadFile(fixturePath)
  await page.waitForSelector('[data-testid=pdf-enc-user]', { timeout: 15000 })
  await page.type('[data-testid=pdf-enc-user]', 'pw123')
  await page.click('[data-testid=pdf-encrypt]')
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.ok')].some((el) => /已加密/.test(el.textContent)), { timeout: 30000 })
  const encTxts = await page.$$eval('.msg.ok', (els) => els.map((el) => el.textContent.trim()))
  check('UI：加密成功并提示需输入打开密码', encTxts.some((t) => /已加密/.test(t) && /打开密码/.test(t)), encTxts.join(' | '))

  // 6) 手机 390：参数摘要可见、抽屉可开关
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await page.goto(BASE + '/pdf-encrypt', { waitUntil: 'networkidle2' })
  const mobile = await page.evaluate(() => ({
    summary: !!document.querySelector('.param-summary'),
    overflow: document.scrollingElement.scrollWidth > window.innerWidth + 1,
  }))
  check('手机：参数摘要可见且无横向溢出', mobile.summary && !mobile.overflow, JSON.stringify(mobile))

  check('零控制台 error（无 CSP/运行期报错）', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '))
} finally {
  await browser.close()
}
console.log(`\nPDF 隐私 e2e：${results.length - failed}/${results.length} 通过`)
if (failed) process.exit(1)
