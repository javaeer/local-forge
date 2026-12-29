// B-1 批处理队列 e2e：
//  - /batch 路由可达，页面渲染操作/预设选择器
//  - 注入多张图片，选择「图片压缩」+ 预设，跑完整队列，验证逐项完成 + 结果可打包
//  - 混合文件时自动筛出可处理项
import puppeteer from 'puppeteer-core'

const BASE = process.env.BASE || 'http://127.0.0.1:4173/'
const results = []
let failed = 0
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
})
try {
  const page = await browser.newPage()
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch {} })
  await page.setViewport({ width: 1280, height: 1000 })

  await page.goto(BASE + 'batch', { waitUntil: 'networkidle0' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  await wait(400)

  const ui = await page.evaluate(() => ({
    title: (document.querySelector('.page-title') || {}).textContent || '',
    selects: document.querySelectorAll('.panel select').length,
  }))
  check('B1：/batch 路由可达', /批处理/.test(ui.title), ui.title)

  // 注入 3 张图片
  const injected = await page.evaluate(async () => {
    function makePng(color) {
      const c = document.createElement('canvas'); c.width = 40; c.height = 40
      const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, 40, 40)
      return new Promise((res) => c.toBlob((b) => res(b), 'image/png'))
    }
    const files = []
    for (const [i, col] of ['#38bdf8', '#a78bfa', '#34d399'].entries()) {
      const blob = await makePng(col)
      files.push(new File([blob], `pic${i + 1}.png`, { type: 'image/png' }))
    }
    const input = document.querySelector('.dropzone input[type=file]')
    if (!input) return 'no-input'
    const dt = new DataTransfer(); files.forEach((f) => dt.items.add(f))
    input.files = dt.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return 'ok'
  })
  check('B1：注入 3 张图片', injected === 'ok', injected)
  await wait(500)

  const listed = await page.evaluate(() => ({
    items: document.querySelectorAll('.qitem').length,
    statusText: (document.querySelector('.status') || {}).textContent.replace(/\s+/g, ' ').trim(),
  }))
  check('B1：队列列出 3 项', listed.items === 3, `items=${listed.items}`)
  check('B1：状态显示可处理数量', /可处理/.test(listed.statusText), listed.statusText)

  // 选预设「网页优化」
  await page.evaluate(() => {
    const sel = Array.from(document.querySelectorAll('.panel select')).find((s) =>
      Array.from(s.options).some((o) => /预设/.test(o.textContent)))
    if (sel) {
      const opt = Array.from(sel.options).find((o) => /网页优化/.test(o.textContent))
      if (opt) { sel.value = opt.value; sel.dispatchEvent(new Event('change', { bubbles: true })) }
    }
  })
  await wait(300)

  // 开始批处理
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('.btn')).find((b) => /开始批处理/.test(b.textContent))
    if (btn) btn.click()
  })
  // 等待队列跑完（3 张图，压缩很快）
  await page.waitForFunction(() => {
    const items = Array.from(document.querySelectorAll('.qitem'))
    return items.length > 0 && items.every((i) => /done|error/.test(i.className))
  }, { timeout: 30000 })
  await wait(400)

  const done = await page.evaluate(() => ({
    done: document.querySelectorAll('.qitem.done').length,
    err: document.querySelectorAll('.qitem.error').length,
    hasZip: !!Array.from(document.querySelectorAll('.btn')).find((b) => /打包全部/.test(b.textContent)),
  }))
  check('B1：3 项全部处理完成', done.done === 3, `done=${done.done} err=${done.err}`)
  check('B1：出现「打包全部为 ZIP」按钮', done.hasZip)

  /* 混合文件自动筛选：往队列补一个 .txt（不支持），应被跳过 */
  await page.goto(BASE + 'batch', { waitUntil: 'networkidle0' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 15000 })
  const mixed = await page.evaluate(async () => {
    const png = await new Promise((res) => {
      const c = document.createElement('canvas'); c.width = 20; c.height = 20
      c.getContext('2d').fillRect(0, 0, 20, 20); c.toBlob((b) => res(b), 'image/png')
    })
    const files = [
      new File([png], 'ok.png', { type: 'image/png' }),
      new File([new Blob(['hello'])], 'note.txt', { type: 'text/plain' }),
    ]
    const input = document.querySelector('.dropzone input[type=file]')
    const dt = new DataTransfer(); files.forEach((f) => dt.items.add(f))
    input.files = dt.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return 'ok'
  })
  check('B1：注入混合文件', mixed === 'ok')
  await wait(400)
  const filtered = await page.evaluate(() => {
    const s = (document.querySelector('.status') || {}).textContent.replace(/\s+/g, ' ').trim()
    return { text: s, skipped: /跳过/.test(s) }
  })
  check('B1：自动筛出不支持的文件', filtered.skipped, filtered.text)


  /* M1：三个新 op 的 UI 接线（目标 KB 压图真实跑批；PDF 加密/清元数据只验控件与禁用逻辑） */
  async function pickOp(v) {
    await page.evaluate((val) => {
      const sel = document.querySelector('.panel select')
      if (sel) { sel.value = val; sel.dispatchEvent(new Event('change', { bubbles: true })) }
    }, v)
    await wait(200)
  }
  await pickOp('image-compress-target')
  const tgt = await page.evaluate(() => {
    const nums = [...document.querySelectorAll('.panel input[type=number]')]
    const cb = [...document.querySelectorAll('.panel input[type=checkbox]')]
    const outFmt = [...document.querySelectorAll('.panel select')].some((s) =>
      [...s.options].some((o) => /JPG/.test(o.textContent)))
    return { num: nums.length, cb: cb.length, outFmt, numVal: nums[0] ? nums[0].value : '' }
  })
  check('M1：目标 KB 操作显示目标输入 / 缩小开关 / 输出格式', tgt.num >= 1 && tgt.cb >= 1 && tgt.outFmt && tgt.numVal === '200', JSON.stringify(tgt))
  await page.evaluate(() => {
    const n = document.querySelector('.panel input[type=number]')
    if (n) { n.value = '20'; n.dispatchEvent(new Event('input', { bubbles: true })) }
  })
  await wait(150)
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.btn')].find((b) => /开始批处理/.test(b.textContent))
    if (btn) btn.click()
  })
  await page.waitForFunction(() => {
    const items = [...document.querySelectorAll('.qitem')]
    return items.length > 0 && items.every((i) => /done|error/.test(i.className))
  }, { timeout: 30000 })
  await wait(300)
  const tgtDone = await page.evaluate(() => {
    const item = document.querySelector('.qitem')
    return {
      done: document.querySelectorAll('.qitem.done').length,
      err: document.querySelectorAll('.qitem.error').length,
      hasDownload: !!(item && item.querySelector('.btn')),
    }
  })
  check('M1：目标 KB 压图跑通并出现下载按钮', tgtDone.done === 1 && tgtDone.err === 0 && tgtDone.hasDownload, JSON.stringify(tgtDone))

  // 换成 PDF 样本（加密操作只接受 .pdf，否则 eligible=0 会干扰按钮状态断言）
  await pickOp('pdf-encrypt')
  await page.evaluate(() => {
    const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'
    const file = new File([pdf], 'mini.pdf', { type: 'application/pdf' })
    const input = document.querySelector('.dropzone input[type=file]')
    const dt = new DataTransfer(); dt.items.add(file)
    input.files = dt.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await wait(500)
  const enc0 = await page.evaluate(() => {
    const texts = [...document.querySelectorAll('.panel input[type=text]')].length
    const btn = [...document.querySelectorAll('.btn')].find((b) => b.textContent.includes('开始批处理'))
    const hint = document.querySelector('.hint-inline.warn')
    return { texts, disabled: !!btn && btn.disabled, hint: hint ? hint.textContent.trim() : '' }
  })
  check('M1：PDF 加密显示双密码输入，未填密码时开始按钮禁用并提示', enc0.texts >= 2 && enc0.disabled && !!enc0.hint, JSON.stringify(enc0))
  await page.evaluate(() => {
    const t = document.querySelector('.panel input[type=text]')
    if (t) { t.value = 'user-pw'; t.dispatchEvent(new Event('input', { bubbles: true })) }
  })
  await wait(150)
  const enc1 = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.btn')].find((b) => b.textContent.includes('开始批处理'))
    return { disabled: !!btn && btn.disabled, hint: !!document.querySelector('.hint-inline.warn') }
  })
  check('M1：填写打开密码后开始按钮启用', enc1.disabled === false && enc1.hint === false, JSON.stringify(enc1))

  await pickOp('pdf-clean')
  const cleanUi = await page.evaluate(() => ({
    note: !!document.querySelector('.hint-inline'),
    text: (document.querySelector('.hint-inline') || {}).textContent || '',
  }))
  check('M1：PDF 清元数据给出说明且无需参数', cleanUi.note && /元数据/.test(cleanUi.text), JSON.stringify(cleanUi))

} finally {
  await browser.close()
}

console.log(`\n===== B-1 批处理队列 e2e：${results.length - failed}/${results.length} 通过 =====`)
if (failed) { console.log(`失败 ${failed} 项`); process.exit(1) }