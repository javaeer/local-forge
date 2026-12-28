// 多标签页并行 e2e（阶段一 · 路线 A）：
// ① 命令面板 ⌘/Ctrl+Enter 走 window.open（同源新标签）而非 router.push
// ② 命令面板 ↗ 按钮走 window.open 且阻止冒泡（面板不误关到跳转当前页）
// ③ 导航项 ⌘/Ctrl+点击走 window.open 且 preventDefault（不跳当前页）
// ④ 普通 Enter / 普通点击仍在当前页跳转（回归保护）
// ⑤ 零跨域：新标签 URL 均为同源相对路径
// 运行：由 tests/run.mjs 统一注入 BASE / CHROME_PATH 并拉起 preview。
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
  await page.setViewport({ width: 1440, height: 900 })
  await page.evaluateOnNewDocument(() => {
    try { localStorage.setItem('lf-locale', 'zh-CN') } catch {}
    // 拦截 window.open：记录每次调用参数，返回 null，避免真实弹窗。
    window.__openCalls = []
    window.open = function (url, target, features) {
      window.__openCalls.push({ url, target, features })
      return null
    }
  })
  const opens = () => page.evaluate(() => window.__openCalls.slice())
  const clearOpens = () => page.evaluate(() => { window.__openCalls = [] })

  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(400)

  // ---------- 命令面板：⌘/Ctrl+Enter 新标签 ----------
  await page.keyboard.down('Control'); await page.keyboard.press('KeyK'); await page.keyboard.up('Control')
  await wait(250)
  check('Ctrl+K 打开命令面板', await page.evaluate(() => !!document.querySelector('.palette')))
  // 搜索定位到唯一条目，确保 active 指向它
  await page.type('.p-input input', 'ocr')
  await wait(220)
  const firstPath = await page.evaluate(() => (document.querySelector('.p-item .p-path') || {}).textContent.trim())
  await clearOpens()
  await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control')
  await wait(250)
  const o1 = await opens()
  check('Ctrl+Enter 触发 window.open 一次', o1.length === 1, JSON.stringify(o1))
  check('Ctrl+Enter 新标签目标为 _blank', o1.length === 1 && o1[0].target === '_blank', JSON.stringify(o1[0] || {}))
  check('Ctrl+Enter 带 noopener/noreferrer', o1.length === 1 && /noopener/.test(o1[0].features || '') && /noreferrer/.test(o1[0].features || ''), JSON.stringify(o1[0] || {}))
  check('Ctrl+Enter 路径同源相对且与命中项一致', o1.length === 1 && o1[0].url === firstPath && !/^https?:\/\//.test(o1[0].url), `expected=${firstPath} got=${o1[0] && o1[0].url}`)
  check('Ctrl+Enter 后仍在当前页（未 router.push）', (await page.evaluate(() => ((location.hash && location.hash !== '#/') ? location.hash.replace(/^#/, '').split('?')[0] : location.pathname))) === '/', await page.evaluate(() => ((location.hash && location.hash !== '#/') ? location.hash.replace(/^#/, '').split('?')[0] : location.pathname)))
  check('Ctrl+Enter 后面板已关闭', !(await page.evaluate(() => !!document.querySelector('.palette'))))

  // ---------- 命令面板：↗ 按钮 ----------
  await page.keyboard.down('Control'); await page.keyboard.press('KeyK'); await page.keyboard.up('Control')
  await wait(220)
  await page.type('.p-input input', 'hash')
  await wait(220)
  const hashPath = await page.evaluate(() => (document.querySelector('.p-item .p-path') || {}).textContent.trim())
  await clearOpens()
  await page.click('.p-item .p-new')
  await wait(250)
  const o2 = await opens()
  check('↗ 按钮触发 window.open 一次', o2.length === 1, JSON.stringify(o2))
  check('↗ 按钮路径正确且同源', o2.length === 1 && o2[0].url === hashPath && !/^https?:\/\//.test(o2[0].url), `expected=${hashPath} got=${o2[0] && o2[0].url}`)
  check('↗ 按钮 @click.stop 未让当前页跳转', (await page.evaluate(() => ((location.hash && location.hash !== '#/') ? location.hash.replace(/^#/, '').split('?')[0] : location.pathname))) === '/', await page.evaluate(() => ((location.hash && location.hash !== '#/') ? location.hash.replace(/^#/, '').split('?')[0] : location.pathname)))

  // ---------- 命令面板：普通 Enter 回归 ----------
  await page.keyboard.down('Control'); await page.keyboard.press('KeyK'); await page.keyboard.up('Control')
  await wait(220)
  await page.type('.p-input input', 'ocr')
  await wait(220)
  await clearOpens()
  await page.keyboard.press('Enter')
  await wait(400)
  const o3 = await opens()
  check('普通 Enter 不触发 window.open', o3.length === 0, JSON.stringify(o3))
  check('普通 Enter 在当前页跳转 /ocr', (await page.evaluate(() => ((location.hash && location.hash !== '#/') ? location.hash.replace(/^#/, '').split('?')[0] : location.pathname))) === '/ocr', await page.evaluate(() => ((location.hash && location.hash !== '#/') ? location.hash.replace(/^#/, '').split('?')[0] : location.pathname)))

  // ---------- 导航项：⌘/Ctrl+点击 ----------
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(400)
  const navPath = await page.evaluate(() => {
    const a = document.querySelector('.pinned-section a[href^="/archive"]')
    return a ? a.getAttribute('href') : ''
  })
  await clearOpens()
  // 用真实事件派发修饰键点击（Puppeteer 的 keyboard 修饰键 + click 可能因 headless 差异不稳）。
  await page.evaluate(() => {
    const a = document.querySelector('.pinned-section a[href^="/archive"]')
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true, metaKey: false, button: 0 })
    a.dispatchEvent(ev)
  })
  await wait(250)
  const o4 = await opens()
  check('⌘/Ctrl+点击导航项触发 window.open 一次', o4.length === 1, JSON.stringify(o4))
  check('⌘/Ctrl+点击目标为 _blank 且同源', o4.length === 1 && o4[0].target === '_blank' && o4[0].url === navPath && !/^https?:\/\//.test(o4[0].url), `expected=${navPath} got=${o4[0] && o4[0].url}`)
  check('⌘/Ctrl+点击 preventDefault 未跳当前页', (await page.evaluate(() => ((location.hash && location.hash !== '#/') ? location.hash.replace(/^#/, '').split('?')[0] : location.pathname))) === '/', await page.evaluate(() => ((location.hash && location.hash !== '#/') ? location.hash.replace(/^#/, '').split('?')[0] : location.pathname)))

  // ---------- 导航项：普通点击回归 ----------
  await clearOpens()
  await page.click('.pinned-section a[href^="/archive"]')
  await wait(400)
  const o5 = await opens()
  check('普通点击导航项不触发 window.open', o5.length === 0, JSON.stringify(o5))
  check('普通点击导航项在当前页跳转', (await page.evaluate(() => ((location.hash && location.hash !== '#/') ? location.hash.replace(/^#/, '').split('?')[0] : location.pathname))) !== '/', await page.evaluate(() => ((location.hash && location.hash !== '#/') ? location.hash.replace(/^#/, '').split('?')[0] : location.pathname)))

  // ---------- 零跨域：记录的请求全部同源 ----------
  const cross = await page.evaluate(() => {
    const bad = []
    for (const c of window.__openCalls) if (/^https?:\/\//.test(c.url) && !c.url.startsWith(location.origin)) bad.push(c.url)
    return bad
  })
  check('零跨域：无任何外部 scheme 跳转', cross.length === 0, cross.join(' | '))

  console.log(`\n结果：${results.length - failed}/${results.length} 通过`)
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
