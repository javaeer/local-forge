// 英语语法工作台 e2e：五工位切换、时态矩阵、变位/反查、术语/句型/测验、
// 词典增强开关、首页 1 卡反查、SEO 静态页、移动端（375px）适配、零跨域。
import puppeteer from 'puppeteer-core'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const BASE = process.env.BASE || 'http://127.0.0.1:4173/'
const ROOT = process.cwd()
const results = []
let failed = 0
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/* ---------- 1. 构建期静态产物 ---------- */
const seoHtml = existsSync(join(ROOT, 'dist/grammar-en/index.html'))
  ? readFileSync(join(ROOT, 'dist/grammar-en/index.html'), 'utf8') : ''
check('SEO 静态页已生成', seoHtml.length > 1000)
check('SEO 标题为语法工作台', seoHtml.includes('<title>语法工作台 · LocalForge 本地工坊</title>'), (seoHtml.match(/<title>([^<]*)/) || [])[1])
check('SEO 含专属描述', seoHtml.includes('16 时态矩阵'))
const sitemap = existsSync(join(ROOT, 'dist/sitemap.xml')) ? readFileSync(join(ROOT, 'dist/sitemap.xml'), 'utf8') : ''
check('sitemap 含 /grammar-en 且不含旧路由', sitemap.includes('/grammar-en') && !sitemap.includes('<loc>https://lf.yunlou.net.cn/grammar</loc>'))

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
})
try {
  const page = await browser.newPage()
  await page.evaluateOnNewDocument(() => { try { if (!localStorage.getItem('lf-locale')) localStorage.setItem('lf-locale', 'zh-CN') } catch {} })
  const cross = []
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:')) cross.push(u) })
  const errs = []
  page.on('pageerror', (e) => errs.push(e.message))

  await page.goto(BASE + 'grammar-en', { waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForSelector('.page-title', { timeout: 15000 })

  check('H1 为英语语法工作台', (await page.$eval('.page-title', (e) => e.textContent)).includes('语法工作台'))
  check('五工位按钮齐全', (await page.$$eval('.stations button', (els) => els.length)) === 5)
  check('默认落①时态矩阵', await page.$eval('#__vnode, .gw', () => {
    const btns = [...document.querySelectorAll('.stations button')]
    return btns[0].classList.contains('on')
  }))
  check('16 时态格子齐全', (await page.$$eval('.matrix .cell', (els) => els.length)) === 16)
  check('五层讲解 tab 齐全', (await page.$$eval('.ltabs button', (els) => els.length)) === 5)

  // 时态小练习：不得预泄漏解析，每题至少 3 个完整选项，多空答案不可拆分。
  await page.evaluate(() => [...document.querySelectorAll('.ltabs button')].find((b) => b.textContent.includes('梯度练习')).click())
  await wait(120)
  check('时态练习解析作答前隐藏', await page.$$eval('.quiz-q .exp', (els) => els.every((e) => getComputedStyle(e).display === 'none')))
  check('时态练习每题至少 3 个选项', await page.$$eval('.quiz-q', (els) => els.every((q) => q.querySelectorAll('.opts button').length >= 3)))
  check('多空答案是完整选项', await page.$$eval('.quiz-q', (els) => els.some((q) => [...q.querySelectorAll('.opts button')].some((b) => b.textContent === 'have / eaten'))))
  await page.evaluate(() => {
    const q = document.querySelector('.quiz-q')
    const b = [...q.querySelectorAll('.opts button')].find((x) => x.textContent === 'have / eaten')
    if (b) b.click()
  })
  await wait(120)
  check('时态练习作答后显示解析并锁定', await page.$eval('.quiz-q', (q) => {
    const exp = q.querySelector('.exp')
    return getComputedStyle(exp).display === 'block' && [...q.querySelectorAll('.opts button')].every((b) => b.disabled)
  }))

  // 点过去完成时格子 → 讲解标题更新
  await page.evaluate(() => {
    const cell = [...document.querySelectorAll('.matrix .cell')].find((c) => c.textContent.includes('过去 · 完成') && !c.textContent.includes('进行'))
    if (cell) cell.click()
  })
  await wait(150)
  check('点格子切换讲解', (await page.$eval('.lecture .lt', (e) => e.textContent)).includes('过去 · 完成'))

  // 切到②动词变位，测变位与反查
  await page.evaluate(() => document.querySelectorAll('.stations button')[1].click())
  await wait(150)
  await page.$eval('.station input', (el) => { el.value = 'study'; el.dispatchEvent(new Event('input', { bubbles: true })) })
  await page.evaluate(() => [...document.querySelectorAll('.station button')].find((b) => b.textContent.includes('生成'))?.click())
  await wait(150)
  check('study 变位三单 studies', (await page.$$eval('.verbcard .vv', (els) => els.map((e) => e.textContent))).includes('studies'))
  // went 反查（不规则表搜索）
  const irrInput = await page.$('.irr-scroll')
  await page.evaluate(() => {
    const inp = [...document.querySelectorAll('.station input')].find((i) => i.placeholder && i.placeholder.includes('搜索'))
    if (inp) { inp.value = 'went'; inp.dispatchEvent(new Event('input', { bubbles: true })) }
  })
  await wait(150)
  check('went 可反查到 go', (await page.$$eval('.irr-table tbody tr', (els) => els.map((e) => e.textContent).join(' '))).includes('go'))

  // ③术语 / ④句型 / ⑤测验
  await page.evaluate(() => document.querySelectorAll('.stations button')[2].click())
  await wait(120)
  check('术语网格渲染', (await page.$$eval('.term-grid .term', (els) => els.length)) > 30)
  await page.evaluate(() => document.querySelectorAll('.stations button')[3].click())
  await wait(120)
  check('句型库渲染', (await page.$$eval('.pat-grid .pat', (els) => els.length)) >= 30)
  await page.evaluate(() => document.querySelectorAll('.stations button')[4].click())
  await wait(120)
  check('测验 20 题渲染', (await page.$$eval('.exam-q', (els) => els.length)) === 20)
  check('测验解析作答前隐藏', await page.$$eval('.exam-q .exp', (els) => els.every((e) => getComputedStyle(e).display === 'none')))
  check('测验第 14 题至少 3 个选项', await page.$$eval('.exam-q', (els) => els[13].querySelectorAll('.opts button').length >= 3))
  check('测验第 14 题正确选项为 knows', await page.$$eval('.exam-q', (els) => [...els[13].querySelectorAll('.opts button')].some((b) => b.textContent === 'knows')))
  check('关卡得分有徽章样式', await page.$eval('.lv-score', (e) => {
    const cs = getComputedStyle(e)
    return cs.padding !== '0px' && cs.borderRadius !== '0px'
  }))
  // 答对第一题（He ___ to school every day → goes）
  await page.evaluate(() => {
    const q = document.querySelector('.exam-q')
    const b = [...q.querySelectorAll('.opts button')].find((x) => x.textContent === 'goes')
    if (b) b.click()
  })
  await wait(120)
  check('测验计分更新', await page.evaluate(() => [...document.querySelectorAll('.blk-head .num')].some((e) => e.textContent.includes('1 / 20'))))

  // 首页 1 卡反查
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
  check('首页含语法工作台卡', await page.evaluate(() => document.body.textContent.includes('语法工作台')))

  // 移动端 375px
  await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true })
  await page.goto(BASE + 'grammar-en', { waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForSelector('.gw .stations')
  check('移动端工位栏横向滚动不换行', await page.$eval('.stations', (e) => {
    const cs = getComputedStyle(e)
    return cs.flexWrap === 'nowrap' && cs.overflowX === 'auto'
  }))
  check('移动端无横向溢出', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2))
  check('移动端输入框 16px', await page.$eval('.station input', (e) => getComputedStyle(e).fontSize === '16px'))

  check('无运行时异常', errs.length === 0, errs.join(' | '))
  check('零跨域请求', cross.length === 0, cross.slice(0, 3).join(' | '))
} finally {
  await browser.close()
}

console.log(`\n结果：${results.length - failed}/${results.length} 通过`)
process.exit(failed ? 1 : 0)
