// 古汉语工作台 e2e：五工位切换、字词速查与四类字词、活用句式、
// 断句与翻译、名句与文化、测验、首页 1 卡、SEO 静态页、移动端 375px、零跨域。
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
const seoHtml = existsSync(join(ROOT, 'dist/grammar-classical/index.html'))
  ? readFileSync(join(ROOT, 'dist/grammar-classical/index.html'), 'utf8') : ''
check('SEO 静态页已生成', seoHtml.length > 1000)
check('SEO 标题为古汉语工作台', seoHtml.includes('<title>古汉语工作台 · LocalForge 本地工坊</title>'), (seoHtml.match(/<title>([^<]*)/) || [])[1])
check('SEO 含专属描述', seoHtml.includes('18 虚词'))
const legacySeo = existsSync(join(ROOT, 'dist/classical-chinese-workbench/index.html')) ? readFileSync(join(ROOT, 'dist/classical-chinese-workbench/index.html'), 'utf8') : ''
check('旧 URL 过渡页指向语法工作台古汉语面板', legacySeo.includes('http-equiv="refresh"') && legacySeo.includes('/grammar-classical'))
const sitemap = existsSync(join(ROOT, 'dist/sitemap.xml')) ? readFileSync(join(ROOT, 'dist/sitemap.xml'), 'utf8') : ''
check('sitemap 含 /grammar-classical 且不含旧路由', sitemap.includes('/grammar-classical') && !sitemap.includes('/classical-chinese-workbench'))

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

  await page.goto(BASE + 'grammar-classical', { waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForSelector('.page-title', { timeout: 15000 })

  check('H1 为古汉语工作台', (await page.$eval('.page-title', (e) => e.textContent)).includes('古汉语工作台'))
  check('五工位按钮齐全', (await page.$$eval('.stations button', (els) => els.length)) === 5)
  check('默认落①字词', await page.$eval('.stations', (e) => e.querySelector('button').classList.contains('on')))
  check('体系说明常驻展示', await page.evaluate(() => {
    const strip = document.querySelector('.sys-strip')
    const note = document.querySelector('.sys-note')
    return strip.textContent.includes('18 虚词') && note.textContent.includes('不做任意文言文自动翻译')
  }))
  check('中文界面不显示内容语言提示', await page.evaluate(() => !document.querySelector('.content-lang')))

  // ① 字词
  await page.evaluate(() => {
    const inp = document.querySelector('.lk-input')
    inp.value = '之'
    inp.dispatchEvent(new Event('input', { bubbles: true }))
    document.querySelector('.lk-btn').click()
  })
  await wait(100)
  check('速查「之」命中虚词', await page.$eval('.lk-res', (e) => e.textContent.includes('虚词') && e.textContent.includes('主谓之间')))

  await page.evaluate(() => {
    const inp = document.querySelector('.lk-input')
    inp.value = '说'
    inp.dispatchEvent(new Event('input', { bubbles: true }))
    document.querySelector('.lk-btn').click()
  })
  await wait(100)
  check('速查「说」同时命中实词与通假', await page.$eval('.lk-res', (e) => e.querySelectorAll('.lk-hit').length >= 2 && e.textContent.includes('通假')))

  await page.evaluate(() => {
    const inp = document.querySelector('.lk-input')
    inp.value = '龘'
    inp.dispatchEvent(new Event('input', { bubbles: true }))
    document.querySelector('.lk-btn').click()
  })
  await wait(100)
  check('未收录字明确提示未收录', await page.$eval('.lk-res', (e) => e.textContent.includes('未收录')))

  check('虚词卡 18 张', (await page.$$eval('.xu-grid .wcard', (els) => els.length)) === 18)
  await page.evaluate(() => document.querySelectorAll('.xu-grid .wcard')[1].click())
  await wait(80)
  check('点虚词卡切换详解', await page.$eval('.wdetail h3', (e) => e.textContent.includes('其')))
  await page.evaluate(() => document.querySelectorAll('.wtabs .chip')[1].click())
  await wait(100)
  check('多义实词 20 张', (await page.$$eval('.shi-card', (els) => els.length)) === 20)
  await page.evaluate(() => document.querySelectorAll('.wtabs .chip')[2].click())
  await wait(100)
  check('通假字 18 张', (await page.$$eval('.loan-card', (els) => els.length)) === 18)
  await page.evaluate(() => document.querySelectorAll('.wtabs .chip')[3].click())
  await wait(100)
  check('古今异义 15 张', (await page.$$eval('.am-card', (els) => els.length)) === 15)

  // ② 活用句式
  await page.evaluate(() => document.querySelectorAll('.stations button')[1].click())
  await wait(120)
  check('词类活用 7 类', (await page.$$eval('.hy-card', (els) => els.length)) === 7)
  check('特殊句式 7 类', (await page.$$eval('.pat-card', (els) => els.length)) === 7)
  check('固定结构 16 组', (await page.$$eval('.fix-card', (els) => els.length)) === 16)

  // ③ 断句翻译
  await page.evaluate(() => document.querySelectorAll('.stations button')[2].click())
  await wait(120)
  check('断句规则 8 条', (await page.$$eval('.seg-rule', (els) => els.length)) === 8)
  check('断句首组 6 题', (await page.$$eval('.seg-q', (els) => els.length)) === 6)
  check('断句解析作答前隐藏', await page.$$eval('.seg-q .exp', (els) => els.every((e) => getComputedStyle(e).display === 'none')))
  check('断句每题 4 个选项', await page.$$eval('.seg-q', (els) => els.every((q) => q.querySelectorAll('.opts button').length === 4)))
  await page.evaluate(() => document.querySelector('.seg-q .opts button').click())
  await wait(100)
  check('断句作答后显示解析并锁定', await page.evaluate(() => {
    const q = document.querySelector('.seg-q')
    return getComputedStyle(q.querySelector('.exp')).display === 'block' && [...q.querySelectorAll('.opts button')].every((b) => b.disabled)
  }))
  await page.evaluate(() => document.querySelectorAll('.station')[2].querySelectorAll('.chip')[1].click())
  await wait(100)
  check('断句第二组 6 题', (await page.$$eval('.seg-q', (els) => els.length)) === 6)
  check('翻译六字诀 6 条', (await page.$$eval('.trans-rule', (els) => els.length)) === 6)
  check('翻译对照 12 例', (await page.$$eval('.trans-card', (els) => els.length)) === 12)

  // ④ 名句文化
  await page.evaluate(() => document.querySelectorAll('.stations button')[3].click())
  await wait(120)
  check('名句默认 30 条', (await page.$$eval('.quote-card', (els) => els.length)) === 30)
  await page.evaluate(() => {
    const chips = [...document.querySelectorAll('.filter-panel .chip')]
    chips.find((c) => c.textContent.trim() === '修身').click()
  })
  await wait(100)
  check('名句按主题筛选得 5 条', (await page.$$eval('.quote-card', (els) => els.length)) === 5)
  await page.evaluate(() => {
    const inp = document.querySelectorAll('.station')[3].querySelector('input')
    inp.value = '先天下之忧而忧'
    inp.dispatchEvent(new Event('input', { bubbles: true }))
    const all = [...document.querySelectorAll('.filter-panel .chip')].find((c) => c.textContent.trim() === '全部')
    if (all) all.click()
  })
  await wait(100)
  check('名句关键词检索命中 1 条', await page.evaluate(() => {
    const cards = document.querySelectorAll('.quote-card')
    return cards.length === 1 && cards[0].textContent.includes('岳阳楼记')
  }))
  check('文化常识默认 30 条', (await page.$$eval('.cul-card', (els) => els.length)) === 30)
  await page.evaluate(() => {
    const chips = [...document.querySelectorAll('.cul-tabs .chip')]
    chips.find((c) => c.textContent.trim() === '科举').click()
  })
  await wait(100)
  check('文化常识按科举筛选得 4 条', (await page.$$eval('.cul-card', (els) => els.length)) === 4)
  check('文言文体 8 种', (await page.$$eval('.genre-card', (els) => els.length)) === 8)

  // ⑤ 闯关测验
  await page.evaluate(() => document.querySelectorAll('.stations button')[4].click())
  await wait(200)
  check('测验四关齐全', (await page.$$eval('.exam-top .row .chip', (els) => els.length)) === 4)
  check('每关 8 题', (await page.$$eval('.exam-q', (els) => els.length)) === 8)
  check('测验每题至少 3 个选项', await page.$$eval('.exam-q', (els) => els.every((q) => q.querySelectorAll('.opts button').length >= 3)))
  check('测验解析作答前隐藏', await page.$$eval('.exam-q .exp', (els) => els.every((e) => getComputedStyle(e).display === 'none')))
  check('得分徽章有样式', await page.$eval('.lv-score', (e) => {
    const cs = getComputedStyle(e)
    return cs.padding !== '0px' && cs.borderRadius !== '0px'
  }))
  await page.evaluate(() => document.querySelector('.exam-q .opts button').click())
  await wait(100)
  check('测验作答后显示解析并锁定', await page.evaluate(() => {
    const q = document.querySelector('.exam-q')
    return getComputedStyle(q.querySelector('.exp')).display === 'block' && [...q.querySelectorAll('.opts button')].every((b) => b.disabled)
  }))
  check('测验计分更新', await page.evaluate(() => /\d+\/1/.test(document.querySelector('.lv-score').textContent)))
  await page.evaluate(() => document.querySelectorAll('.exam-top .row .chip')[1].click())
  await wait(120)
  check('切关后题目刷新且状态独立', await page.evaluate(() => document.querySelectorAll('.exam-q').length === 8 && [...document.querySelectorAll('.exam-q .exp')].every((e) => getComputedStyle(e).display === 'none')))
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.exam-top > .chip')]
    btns.find((b) => b.textContent.includes('重做')).click()
  })
  await wait(100)
  check('重做本关不影响其他关得分', await page.evaluate(() => document.querySelector('.lv-score').textContent.includes('1/1')))
  await page.evaluate(() => document.querySelectorAll('.exam-top .row .chip')[0].click())
  await wait(80)
  await page.evaluate(() => [...document.querySelectorAll('.exam-top > .chip')].find((b) => b.textContent.includes('重做')).click())
  await wait(100)
  check('重做本关清空该关作答', await page.evaluate(() => document.querySelector('.lv-score').textContent.includes('0/0') && [...document.querySelectorAll('.exam-q .exp')].every((e) => getComputedStyle(e).display === 'none')))

  // 首页 1 卡
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
  check('首页含古汉语工作台卡', await page.evaluate(() => document.body.textContent.includes('古汉语工作台')))

  // 移动端 375px
  await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true })
  await page.goto(BASE + 'grammar-classical', { waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForSelector('.ggw .stations')
  check('移动端工位栏横向滚动不换行', await page.$eval('.stations', (e) => {
    const cs = getComputedStyle(e)
    return cs.flexWrap === 'nowrap' && cs.overflowX === 'auto'
  }))
  check('移动端显示工位计数按钮', await page.$eval('.st-count', (e) => getComputedStyle(e).display !== 'none'))
  await page.click('.st-count')
  await wait(100)
  check('工位宫格 5 项且可跳第⑤工位', await page.evaluate(() => {
    const grid = document.querySelector('.st-grid')
    if (!grid) return false
    const btns = grid.querySelectorAll('button')
    if (btns.length !== 5) return false
    btns[4].click()
    return true
  }))
  await wait(250)
  check('宫格跳转后落第⑤工位', await page.evaluate(() => document.querySelectorAll('.stations button')[4].classList.contains('on')))
  check('移动端无横向溢出', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2))
  check('移动端输入框 16px', await page.$eval('.lk-input', (e) => getComputedStyle(e).fontSize === '16px'))

  check('无运行时异常', errs.length === 0, errs.join(' | '))
  check('零跨域请求', cross.length === 0, cross.slice(0, 3).join(' | '))
} finally {
  await browser.close()
}

console.log(`\n结果：${results.length - failed}/${results.length} 通过`)
process.exit(failed ? 1 : 0)
