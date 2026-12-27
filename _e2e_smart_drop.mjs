// 切片二：首页智能拖放 → 推荐工序 → 自动填入目标视图。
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

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/chromium', headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] })
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 900 })
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch {} })

  const dropFiles = async (names) => {
    await page.goto(BASE, { waitUntil: 'networkidle0' })
    await page.evaluate((list) => {
      const dt = new DataTransfer()
      for (const n of list) dt.items.add(new File(['dummy-local-content'], n, { type: 'application/octet-stream' }))
      const el = document.querySelector('[data-testid="drop-smart"]')
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
    }, names)
    await wait(180)
    return page.evaluate(() => ({
      visible: !!document.querySelector('[data-testid="smart-hint"]'),
      routes: [...document.querySelectorAll('[data-testid="smart-hint"] .hint-item')].map((e) => e.dataset.route),
      head: document.querySelector('[data-testid="smart-hint"] .hint-head span')?.textContent || '',
    }))
  }

  // 6 类常见文件推荐命中
  const cases = [
    ['report.zip', '/archive?ws=extract'],
    ['annual.pdf', '/pdf?ws=tools'],
    ['photo.png', '/image-convert'],
    ['clip.mp4', '/media?ws=convert'],
    ['voice.mp3', '/media?ws=convert'],
    ['notes.md', '/doc-convert'],
  ]
  for (const [name, expected] of cases) {
    const h = await dropFiles([name])
    check(`推荐命中：${name} → ${expected}`, h.visible && h.routes[0] === expected, h.routes.join(', '))
  }

  // 混合文件：按类型分组 + 批量队列优先
  const mixed = await dropFiles(['a.pdf', 'b.png', 'c.zip'])
  check('混合拖入：优先推荐批量队列且列出类型分组',
    mixed.visible && mixed.routes[0] === '/batch' && mixed.head.includes('pdf') && mixed.head.includes('image') && mixed.head.includes('archive'),
    mixed.head + ' | ' + mixed.routes.join(', '))

  // 点击推荐 → 目标视图自动填入文件
  const single = await dropFiles(['checksum.bin'])
  check('推荐动作：无扩展名文件给出校验动作', single.routes[0] === '/hash', single.routes.join(', '))
  await page.evaluate(() => document.querySelector('[data-testid="smart-hint"] .hint-item[data-route="/hash"]').click())
  await page.waitForFunction(() => location.pathname === '/hash', { timeout: 10000 })
  await wait(250)
  const filled = await page.evaluate(() => {
    const calc = [...document.querySelectorAll('.content button')].find((b) => /计算|Calc/i.test(b.textContent))
    return { enabled: !!calc && !calc.disabled, msg: document.querySelector('.content .msg')?.textContent || '' }
  })
  check('智能拖放闭环：目标视图自动填入文件', filled.enabled && /已选择 1 个文件|selected 1 file/i.test(filled.msg), JSON.stringify(filled))

  // 此前会静默丢文件的推荐目标：文本类 → 文档转换页应自动载入正文
  await dropFiles(['notes.md'])
  await page.evaluate(() => document.querySelector('[data-testid="smart-hint"] .hint-item[data-route="/doc-convert"]').click())
  await page.waitForFunction(() => location.pathname === '/doc-convert', { timeout: 10000 })
  await wait(300)
  const mdLoaded = await page.evaluate(() => document.querySelector('.content textarea')?.value || '')
  check('智能拖放闭环：文本文件在文档转换页自动载入', mdLoaded.includes('dummy-local-content'), mdLoaded.slice(0, 40))

  // 收起推荐
  await dropFiles(['a.pdf'])
  await page.evaluate(() => document.querySelector('[data-testid="smart-hint"] .hint-head .btn').click())
  await wait(120)
  check('推荐面板可收起', await page.evaluate(() => !document.querySelector('[data-testid="smart-hint"]')))

  console.log(`\n结果：${results.length - failed}/${results.length} 通过`)
  if (failed) process.exitCode = 1
} finally {
  await browser.close()
}
