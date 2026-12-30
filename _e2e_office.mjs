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

  // 2) UI：/office-clean 上传 → 元数据清单 → 清除成功
  await page.goto(BASE + '/office-clean', { waitUntil: 'networkidle2' })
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

  // 3) UI：/office-media 上传 → 媒体清单 + 跳过提示
  await page.goto(BASE + '/office-media', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const input2 = await page.$('.dropzone input[type=file]')
  await input2.uploadFile(docxPath)
  await page.waitForSelector('[data-testid=office-media-list]', { timeout: 15000 })
  const items = await page.$$eval('[data-testid=office-media-list] li', (els) => els.length)
  const bodyTxt = await page.$eval('.panel', (el) => el.textContent)
  check('UI：列出 1 张图片并提示跳过 EMF', items === 1 && /跳过/.test(bodyTxt), `items=${items}`)

  // 5) M2/A2：Office 内嵌图片瘦身（模块级：只换 media、非 media 拒绝、更大忽略；UI：真实 JPEG 压缩闭环）
  const jpegB64 = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 480
    const ctx = c.getContext('2d')
    const g = ctx.createLinearGradient(0, 0, 640, 480)
    g.addColorStop(0, '#2050a0'); g.addColorStop(0.5, '#d08040'); g.addColorStop(1, '#20a060')
    ctx.fillStyle = g; ctx.fillRect(0, 0, 640, 480)
    for (let i = 0; i < 500; i++) {
      ctx.fillStyle = `rgba(${i % 255},${(i * 7) % 255},${(i * 13) % 255},0.18)`
      ctx.fillRect((i * 37) % 640, (i * 53) % 480, 28, 28)
    }
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.98))
    const buf = new Uint8Array(await blob.arrayBuffer())
    let bin = ''
    for (const b of buf) bin += String.fromCharCode(b)
    return btoa(bin)
  })
  const jpegBytes = new Uint8Array(Buffer.from(jpegB64, 'base64'))
  const slimDocx = zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships/>'),
    'word/document.xml': strToU8('<?xml version="1.0"?><w:document><w:body><w:p/></w:body></w:document>'),
    'word/media/photo1.jpg': jpegBytes,
    'word/media/logo.png': PNG,
  }, { level: 0 })
  const slimPath = '/tmp/lf-office-slim.docx'
  writeFileSync(slimPath, slimDocx)
  const slimB64 = Buffer.from(slimDocx).toString('base64')

  const slimMod = await page.evaluate(async (b64) => {
    const { readOfficeZip, slimOfficeZip } = await import('/src/lib/office.js')
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const entries = readOfficeZip(bytes).entries
    const docLen = entries['word/document.xml'].length
    let bad = null
    try { slimOfficeZip(bytes, { 'word/document.xml': new Uint8Array([1, 2]) }) } catch (e) { bad = e.code }
    const same = slimOfficeZip(bytes, { 'word/media/photo1.jpg': entries['word/media/photo1.jpg'] })
    const orig = entries['word/media/photo1.jpg']
    const small = orig.slice(0, orig.length - 16)
    const res = slimOfficeZip(bytes, { 'word/media/photo1.jpg': small })
    const after = readOfficeZip(res.bytes).entries
    return {
      bad, ignored: same.changed.length,
      changed: res.changed.length,
      sameLen: after['word/media/photo1.jpg'].length === small.length,
      docSame: after['word/document.xml'].length === docLen,
      before: res.changed[0] ? res.changed[0].before : 0,
      afterLen: res.changed[0] ? res.changed[0].after : 0,
    }
  }, slimB64)
  check('slimOfficeZip：只允许 media、相等/更大忽略、其余条目字节不变',
    slimMod.bad === 'officeBadTarget' && slimMod.ignored === 0 && slimMod.changed === 1 && slimMod.sameLen && slimMod.docSame,
    JSON.stringify(slimMod))

  await page.setViewport({ width: 1280, height: 900 })
  await page.goto(BASE + '/office-slim', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const slimInput = await page.$('.dropzone input[type=file]')
  await slimInput.uploadFile(slimPath)
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-testid=office-slim-run]')
    return !!(b && !b.disabled)
  }, { timeout: 15000 })
  await page.click('[data-testid=office-slim-run]')
  const slimOut = await page.waitForFunction(() => {
    const list = document.querySelector('[data-testid=office-slim-list]')
    const msg = document.querySelector('.msg')
    return (list || (msg && /没有可压缩/.test(msg.textContent))) ? {
      items: list ? list.querySelectorAll('li').length : 0,
      panel: document.querySelector('.panel') ? document.querySelector('.panel').textContent : '',
      msg: msg ? msg.textContent : '',
    } : null
  }, { timeout: 30000 }).then((h) => h.jsonValue())
  check('UI 瘦身：JPEG 被压小并列出前后体积，PNG 计入跳过',
    slimOut.items === 1 && /→/.test(slimOut.panel || '') && /跳过/.test(slimOut.panel || ''),
    JSON.stringify({ items: slimOut.items, msg: (slimOut.msg || '').trim() }))
  check('UI 瘦身：出现下载按钮与保存文件', /-slim\.docx/.test(slimOut.panel || '') && !!(await page.$('[data-testid=office-slim-download]')))

  // 6) M2/A3：表格互转（CSV UI + xlsx 多 sheet 预览 + 目标切换下载）
  const csvPath = '/tmp/lf-office-table.csv'
  writeFileSync(csvPath, '\uFEFF姓名,城市\r\n张三,北京\r\n"李,四",上海\r\n')
  await page.goto(BASE + '/office-table', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const csvInput = await page.$('.dropzone input[type=file]')
  await csvInput.uploadFile(csvPath)
  await page.waitForSelector('[data-testid=office-table-meta]', { timeout: 15000 })
  const tbl = await page.evaluate(() => ({
    preview: document.querySelector('[data-testid=office-table-preview]') ? document.querySelector('[data-testid=office-table-preview]').textContent : '',
    target: document.querySelector('[data-testid=office-table-target]') ? document.querySelector('[data-testid=office-table-target]').value : '',
  }))
  check('UI 表格：CSV 解析出预览（含引号内逗号的一行）且默认目标为 JSON',
    /张三/.test(tbl.preview) && /李,四/.test(tbl.preview) && tbl.target === 'json', JSON.stringify(tbl).slice(0, 160))
  await page.select('[data-testid=office-table-target]', 'csv')
  await page.click('[data-testid=office-table-download]')
  await page.waitForSelector('.toast-text', { timeout: 8000 })
  const toastTxt = await page.$eval('.toast-text', (el) => el.textContent)
  check('UI 表格：下载结果触发 token 与文件名为 .csv', /\.csv/.test(toastTxt), toastTxt)

  // xlsx：多 sheet 选择 + 共享串/日期预览
  const xlsxPath = '/tmp/lf-office-table.xlsx'
  writeFileSync(xlsxPath, zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
    'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="数据 &amp; 汇总" sheetId="1" r:id="rId1"/><sheet name="Second" sheetId="2" r:id="rId2"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8('<sst><si><t>姓名</t></si><si><t>日期</t></si></sst>'),
    'xl/styles.xml': strToU8('<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'),
    'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>张三 &amp; 李四</t></is></c><c r="B2" s="1"><v>45292</v></c></row></sheetData></worksheet>'),
    'xl/worksheets/sheet2.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="str"><v>formula</v></c></row></sheetData></worksheet>'),
  }))
  await page.goto(BASE + '/office-table', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const xlsxInput = await page.$('.dropzone input[type=file]')
  await xlsxInput.uploadFile(xlsxPath)
  await page.waitForSelector('[data-testid=office-table-meta]', { timeout: 15000 })
  const xl = await page.evaluate(() => ({
    preview: document.querySelector('[data-testid=office-table-preview]').textContent,
    sheets: [...document.querySelectorAll('[data-testid=office-table-meta] select option')].map((o) => o.textContent),
  }))
  check('UI 表格：xlsx 多 sheet 可切换，预览含内联串与日期',
    xl.sheets.length === 2 && /数据 & 汇总/.test(xl.sheets[0]) && /张三 & 李四/.test(xl.preview) && /2024-01-01/.test(xl.preview),
    JSON.stringify(xl).slice(0, 200))

  // 7) M3/A4：删除 docx 批注（仅批注，不改正文与修订）；xlsx 带批注提示不支持
  const CM_DOC = '<?xml version="1.0"?><w:document xmlns:w="w"><w:body><w:p><w:r><w:t>保留文本</w:t></w:r><w:commentRangeStart w:id="0"/><w:r><w:t>被批注的句子</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r><w:ins w:id="5" w:author="王五"><w:r><w:t>新增文字</w:t></w:r></w:ins></w:p></w:body></w:document>'
  const CM_XML = '<?xml version="1.0"?><w:comments xmlns:w="w"><w:comment w:id="0" w:author="张三"><w:p><w:r><w:t>批注一</w:t></w:r></w:p></w:comment><w:comment w:id="1" w:author="李四"><w:p><w:r><w:t>批注二</w:t></w:r></w:p></w:comment></w:comments>'
  const cmDocx = zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types><Override PartName="/word/comments.xml" ContentType="c"/><Override PartName="/word/document.xml" ContentType="d"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships/>'),
    'word/document.xml': strToU8(CM_DOC),
    'word/comments.xml': strToU8(CM_XML),
    'word/people.xml': strToU8('<?xml version="1.0"?><w15:people xmlns:w15="p"/>'),
    'word/_rels/document.xml.rels': strToU8('<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="comments.xml"/><Relationship Id="rId2" Target="people.xml"/><Relationship Id="rId3" Target="styles.xml"/></Relationships>'),
  }, { level: 0 })
  const cmPath = '/tmp/lf-office-comments.docx'
  writeFileSync(cmPath, cmDocx)
  const cmB64 = Buffer.from(cmDocx).toString('base64')
  const cmMod = await page.evaluate(async (b64) => {
    const { readOfficeZip, stripOfficeComments } = await import('/src/lib/office.js')
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const res = stripOfficeComments(bytes)
    const after = readOfficeZip(res.bytes).entries
    const doc = new TextDecoder().decode(after['word/document.xml'])
    return {
      unchanged: res.unchanged, comments: res.removed.comments, markers: res.removed.markers,
      parts: res.removed.parts,
      hasComments: 'word/comments.xml' in after, hasPeople: 'word/people.xml' in after,
      docHasMarker: /commentReference|commentRange/.test(doc),
      docKeepsText: doc.includes('保留文本') && doc.includes('新增文字') && doc.includes('<w:ins'),
      relsGone: !/comments\.xml|people\.xml/.test(new TextDecoder().decode(after['word/_rels/document.xml.rels'])),
    }
  }, cmB64)
  check('stripOfficeComments：删部件/锚点/rels，正文与修订标记原样保留',
    cmMod.unchanged === false && cmMod.comments === 2 && cmMod.parts.length === 2 && !cmMod.hasComments && !cmMod.hasPeople
      && !cmMod.docHasMarker && cmMod.docKeepsText && cmMod.relsGone, JSON.stringify(cmMod))

  await page.goto(BASE + '/office-clean', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const cmInput = await page.$('.dropzone input[type=file]')
  await cmInput.uploadFile(cmPath)
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-testid=office-comments-btn]')
    return !!(b && !b.disabled)
  }, { timeout: 15000 })
  await page.click('[data-testid=office-comments-btn]')
  const cmOut = await page.waitForFunction(() => {
    const msg = document.querySelector('[data-testid=office-comments-msg]')
    return msg && /已移除|未发现|不支持|失败/.test(msg.textContent) ? { msg: msg.textContent.trim() } : null
  }, { timeout: 30000 }).then((h) => h.jsonValue())
  const cmDl = await page.$eval('[data-testid=office-comments-download]', (el) => el.textContent).catch(() => '')
  check('UI 删批注：提示已移除 2 条并出现 -nocomment.docx 下载按钮',
    /已移除 2 条批注/.test(cmOut.msg) && /-nocomment\.docx/.test(cmDl), JSON.stringify({ msg: cmOut.msg, dl: cmDl.trim() }))

  const cmXlsxPath = '/tmp/lf-office-comments.xlsx'
  writeFileSync(cmXlsxPath, zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
    'xl/workbook.xml': strToU8('<?xml version="1.0"?><workbook/>'),
    'xl/comments1.xml': strToU8('<?xml version="1.0"?><comments/>'),
  }, { level: 0 }))
  await page.goto(BASE + '/office-clean', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const cmXInput = await page.$('.dropzone input[type=file]')
  await cmXInput.uploadFile(cmXlsxPath)
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-testid=office-comments-btn]')
    return !!(b && !b.disabled)
  }, { timeout: 15000 })
  await page.click('[data-testid=office-comments-btn]')
  const cmX = await page.waitForFunction(() => {
    const msg = document.querySelector('[data-testid=office-comments-msg]')
    return msg && /已移除|未发现|不支持|失败/.test(msg.textContent) ? msg.textContent.trim() : ''
  }, { timeout: 30000 }).then((h) => h.jsonValue())
  const cmXDl = await page.$('[data-testid=office-comments-download]')
  check('UI 删批注：xlsx 提示仅支持 Word 且不给下载', /仅支持 Word/.test(cmX) && !cmXDl, cmX)

  // 3.5) 旧工作区地址不再兼容（落 404）+ Office 两项能力各自独立路由（无页签条）
  await page.goto(BASE + '/office?ws=table', { waitUntil: 'networkidle2' })
  await page.waitForFunction(() => (document.querySelector('h1.page-title') || {}).textContent === '404', { timeout: 10000 })
  const oldOffice = await page.evaluate(() => ({ path: location.pathname, h1: (document.querySelector('h1.page-title') || {}).textContent.trim() }))
  check('旧地址 /office?ws=table 不再跳转，落到 404 视图', oldOffice.path === '/office' && oldOffice.h1 === '404', JSON.stringify(oldOffice))
  await page.goto(BASE + '/office-media', { waitUntil: 'networkidle2' })
  const offState = await page.evaluate(() => ({
    tabs: document.querySelectorAll('.ws-tabs').length,
    h1: (document.querySelector('h1.page-title') || {}).textContent.trim(),
  }))
  check('Office 两项能力已独立成路由（无工作区页签条）', offState.tabs === 0 && offState.h1.includes('提取'), JSON.stringify(offState))

  // 4) 手机 390：无横向溢出
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await page.goto(BASE + '/office-clean', { waitUntil: 'networkidle2' })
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
