// 公开版 /pro 介绍页 e2e：价值呈现 + 两个出口（访问 Pro 版 / 获取授权）+ 零外链自动请求。
import puppeteer from 'puppeteer-core'

const BASE = (process.env.BASE || 'http://localhost:4173').replace(/\/+$/, '')
const ORIGIN = new URL(BASE).origin
let pass = 0, fail = 0
const check = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`) }
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 900 })
const externalReqs = []
page.on('request', (r) => {
  try {
    const u = new URL(r.url())
    if ((u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== ORIGIN) externalReqs.push(r.url())
  } catch { /* ignore */ }
})

try {
  await page.goto(new URL('/pro', BASE).href, { waitUntil: 'networkidle0' })
  const title = await page.title()
  check('/pro 页面可加载', title.includes('LocalForge'), title)

  const h1 = await page.$eval('.pi-hero h1', (el) => el.textContent.trim())
  check('价值主张已渲染', h1.length > 4, h1)

  const features = await page.$$eval('.pi-feature', (els) => els.length)
  check('四个功能卖点齐全', features === 4, `${features} 个`)

  const price = await page.$eval('.pi-amount', (el) => el.textContent.trim())
  check('价格已展示', /\$69/.test(price), price)

  const visit = await page.$eval('[data-testid="pro-intro-visit"]', (el) => ({ href: el.href, text: el.textContent.trim() }))
  check('出口一：访问 Pro 版指向 lf.yunlou.net.cn', visit.href.includes('lf.yunlou.net.cn'), visit.href)

  const buy = await page.$eval('[data-testid="pro-intro-buy"]', (el) => ({ href: el.href, text: el.textContent.trim() }))
  check('出口二：获取授权指向 Dodo', buy.href.includes('dodo.pe/localforge'), buy.href)

  check('介绍页无自动跨域请求（外链需用户点击）', externalReqs.length === 0, externalReqs.slice(0, 3).join(', '))

  const back = await page.$eval('.pi-back', (el) => ({ href: el.getAttribute('href'), text: el.textContent.trim() }))
  check('返回免费版链接存在', back.href === '/', `${back.href} ${back.text}`)
} finally {
  await browser.close()
}

console.log(`\nPro 介绍页 e2e：${fail ? '✗ 失败' : '✓ 通过'}（${pass + fail} 项，${pass} 通过）`)
process.exit(fail ? 1 : 0)
