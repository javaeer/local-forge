// 汉语语法工作台 e2e：五工位切换、12 词类 / 10 短语 / 查词查量词、
// 成分标注与缩句、关联词配对与错配、病句与扫描器、标点与测验、
// 首页 1 卡、SEO 静态页、移动端（375px）适配、零跨域。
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
const seoHtml = existsSync(join(ROOT, 'dist/grammar/index.html'))
  ? readFileSync(join(ROOT, 'dist/grammar/index.html'), 'utf8') : ''
check('SEO 静态页已生成', seoHtml.length > 1000)
check('SEO 标题为合并后的语法工作台', seoHtml.includes('<title>英语语法工作台 · LocalForge 本地工坊</title>'), (seoHtml.match(/<title>([^<]*)/) || [])[1])
check('SEO 含专属描述', seoHtml.includes('16 时态矩阵'))
const legacySeo = existsSync(join(ROOT, 'dist/zh-grammar-workbench/index.html')) ? readFileSync(join(ROOT, 'dist/zh-grammar-workbench/index.html'), 'utf8') : ''
check('旧 URL 过渡页指向语法工作台汉语面板', legacySeo.includes('http-equiv="refresh"') && legacySeo.includes('/grammar?ws=zh'))
const sitemap = existsSync(join(ROOT, 'dist/sitemap.xml')) ? readFileSync(join(ROOT, 'dist/sitemap.xml'), 'utf8') : ''
check('sitemap 含 /grammar 且不含旧路由', sitemap.includes('/grammar') && !sitemap.includes('/zh-grammar-workbench'))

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

  await page.goto(BASE + 'grammar?ws=zh', { waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForSelector('.zgw .page-title', { timeout: 15000 })

  check('H1 为汉语语法工作台', (await page.$eval('.zgw .page-title', (e) => e.textContent)).includes('汉语语法工作台'))
  check('五工位按钮齐全', (await page.$$eval('.stations button', (els) => els.length)) === 5)
  check('默认落①词类短语', await page.$eval('.stations', (e) => e.querySelector('button').classList.contains('on')))
  check('体系说明常驻展示', await page.evaluate(() => {
    const strip = document.querySelector('.sys-strip')
    const note = document.querySelector('.sys-note')
    return strip.textContent.includes('中学教学体系') && strip.textContent.includes('12 词类') && note.textContent.includes('不做任意句自动析句')
  }))
  check('中文界面不显示内容语言提示', await page.evaluate(() => !document.querySelector('.content-lang')))

  // ① 词类 / 短语 / 查词
  check('12 词类卡齐全', (await page.evaluate(() => document.querySelectorAll('.station')[0].querySelectorAll('.sel-card').length)) === 12)
  check('10 类短语卡齐全', (await page.evaluate(() => document.querySelectorAll('.station')[0].querySelectorAll('.pcard').length)) === 10)
  await page.evaluate(() => {
    const cards = document.querySelectorAll('.station')[0].querySelectorAll('.sel-card')
    cards[3].click()
  })
  await wait(80)
  const detailTitle = await page.$eval('.detail h3', (e) => e.textContent)
  check('点击词类卡切换详解', detailTitle.length > 2, detailTitle.trim())

  await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[0]
    const inputs = st.querySelectorAll('input')
    inputs[0].value = '报告'
    inputs[0].dispatchEvent(new Event('input', { bubbles: true }))
    st.querySelectorAll('.panel .btn')[0].click()
  })
  await wait(100)
  check('查词「报告」判为兼类', await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[0]
    return st.querySelector('.lk-res') && st.querySelector('.lk-res').textContent.includes('兼类')
  }))
  await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[0]
    const inputs = st.querySelectorAll('input')
    inputs[0].value = '不存在的词'
    inputs[0].dispatchEvent(new Event('input', { bubbles: true }))
    st.querySelectorAll('.panel .btn')[0].click()
  })
  await wait(80)
  check('未收录词明确返回未收录', await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[0]
    return st.textContent.includes('未收录')
  }))
  await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[0]
    const inputs = st.querySelectorAll('input')
    inputs[1].value = '马'
    inputs[1].dispatchEvent(new Event('input', { bubbles: true }))
    st.querySelectorAll('.panel .btn')[1].click()
  })
  await wait(100)
  check('量词查「马」得「匹」', await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[0]
    return st.textContent.includes('一匹马')
  }))

  // ② 成分标注 / 缩句 / 句式
  await page.evaluate(() => document.querySelectorAll('.stations button')[1].click())
  await wait(120)
  const syn = await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[1]
    return {
      elements: st.querySelectorAll('.ecard').length,
      indep: st.querySelectorAll('.indep-item').length,
      chips: st.querySelectorAll('.chip').length,
      tokens: st.querySelectorAll('.tok').length,
      coreLib: st.querySelectorAll('.grid-2 .pcard').length,
      patterns: st.querySelectorAll('.grid-3 .pcard').length,
    }
  })
  check('7 种句子成分齐全', syn.elements === 7)
  check('独立语 4 类齐全', syn.indep === 4)
  check('成分标例句 20 个切页', syn.chips >= 20, String(syn.chips))
  check('标注 token 渲染', syn.tokens >= 3)
  check('缩句例库 30 例', syn.coreLib === 30, String(syn.coreLib))
  check('12 种句式齐全', syn.patterns === 12, String(syn.patterns))

  await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[1]
    st.querySelectorAll('.tok')[1].click()
  })
  await wait(80)
  check('点 token 出成分讲解', await page.$eval('.tok-detail', (e) => e.textContent.length > 8 && !e.textContent.includes('点击')))
  await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[1]
    st.querySelector('.core-bar .chip').click()
  })
  await wait(80)
  check('缩句主干模式淡化修饰语', await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[1]
    return st.querySelectorAll('.tok.dim').length >= 1 && st.querySelector('.core-bar .core-text').textContent.length > 1
  }))

  // ③ 复句 / 关联词
  await page.evaluate(() => document.querySelectorAll('.stations button')[2].click())
  await wait(120)
  const cp = await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[2]
    return {
      complex: st.querySelectorAll('.grid-3 .pcard').length,
      fills: st.querySelectorAll('.quiz-q').length,
      opts: [...st.querySelectorAll('.quiz-q')].every((q) => q.querySelectorAll('.opts button').length >= 3),
      hidden: [...st.querySelectorAll('.quiz-q .exp')].every((e) => getComputedStyle(e).display === 'none'),
    }
  })
  check('11 类复句齐全', cp.complex === 11, String(cp.complex))
  check('关联词填空首组 10 题', cp.fills === 10, String(cp.fills))
  check('填空每题至少 3 个选项', cp.opts)
  check('填空解析作答前隐藏', cp.hidden)

  await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[2]
    const btns = [...st.querySelectorAll('button')]
    btns.find((b) => b.textContent.includes('示例') || b.textContent.includes('试一组'))?.click()
  })
  await wait(100)
  check('示例「虽然……所以」判错并给改法', await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[2]
    const no = st.querySelector('.res-box.no')
    return !!no && no.textContent.includes('虽然') && no.textContent.includes('但是')
  }))
  await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[2]
    const selects = st.querySelectorAll('.conj-form select')
    const set = (el, val) => {
      el.value = val
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
    set(selects[0], '虽然')
    set(selects[1], '可是')
    st.querySelector('.conj-form .btn').click()
  })
  await wait(100)
  check('「虽然……可是」判为合法转折', await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[2]
    const ok = st.querySelector('.res-box.ok')
    return !!ok && ok.textContent.includes('转折')
  }))
  await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[2]
    st.querySelectorAll('.quiz-q .opts button')[0].click()
  })
  await wait(100)
  check('填空作答后显示解析并锁定', await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[2]
    const q = st.querySelector('.quiz-q')
    return getComputedStyle(q.querySelector('.exp')).display === 'block' && [...q.querySelectorAll('.opts button')].every((b) => b.disabled)
  }))

  // ④ 病句 / 扫描 / 标点
  await page.evaluate(() => document.querySelectorAll('.stations button')[3].click())
  await wait(120)
  const nm = await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[3]
    return {
      boju: st.querySelectorAll('.boju-card').length,
      punct: st.querySelectorAll('.punct-card').length,
      pfix: st.querySelectorAll('.quiz-q').length,
      num: st.querySelectorAll('.pcard').length,
    }
  })
  check('36 例病句齐全', nm.boju === 36, String(nm.boju))
  check('17 种标点齐全', nm.punct === 17, String(nm.punct))
  check('标点改错首组 5 题', nm.pfix === 5, String(nm.pfix))
  check('数字用法 8 条', nm.num === 8, String(nm.num))

  await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[3]
    st.querySelector('.boju-card .reveal').click()
  })
  await wait(80)
  check('病句展开显示病因与改法', await page.$eval('.boju-card.open .boju-meta', (e) => e.textContent.includes('病因') && e.textContent.includes('改法')))

  await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[3]
    const ta = st.querySelector('textarea')
    ta.value = '通过这次活动，使我明白了道理。他想了很久...'
    ta.dispatchEvent(new Event('input', { bubbles: true }))
    st.querySelector('.scan-row .btn').click()
  })
  await wait(120)
  check('扫描器命中主语残缺与省略号', await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[3]
    const out = st.querySelector('.scan-out')
    return out.textContent.includes('主语残缺') && out.textContent.includes('省略号') && out.textContent.includes('不是判定')
  }))
  await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[3]
    st.querySelectorAll('.scan-row .btn')[1].click()
  })
  await wait(120)
  check('扫描器正常句零命中', await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[3]
    return st.querySelector('.scan-out').textContent.includes('未命中')
  }))

  // ⑤ 闯关测验
  await page.evaluate(() => document.querySelectorAll('.stations button')[4].click())
  await wait(300)
  const ex = await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[4]
    return {
      levels: st.querySelectorAll('.exam-top .row .chip').length,
      qs: st.querySelectorAll('.exam-q').length,
      opts: [...st.querySelectorAll('.exam-q')].every((q) => q.querySelectorAll('.opts button').length >= 3),
      hidden: [...st.querySelectorAll('.exam-q .exp')].every((e) => getComputedStyle(e).display === 'none'),
      scoreStyled: (() => { const e = st.querySelector('.lv-score'); const cs = getComputedStyle(e); return cs.padding !== '0px' && cs.borderRadius !== '0px' })(),
    }
  })
  check('测验四关齐全', ex.levels === 4, String(ex.levels))
  check('每关 8 题', ex.qs === 8, String(ex.qs))
  check('测验每题至少 3 个选项', ex.opts)
  check('测验解析作答前隐藏', ex.hidden)
  check('得分徽章有样式', ex.scoreStyled)
  await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[4]
    st.querySelector('.exam-q .opts button').click()
  })
  await wait(120)
  check('测验作答后显示解析并锁定', await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[4]
    const q = st.querySelector('.exam-q')
    return getComputedStyle(q.querySelector('.exp')).display === 'block' && [...q.querySelectorAll('.opts button')].every((b) => b.disabled)
  }))
  check('测验计分更新', await page.evaluate(() => /\d+\/1/.test(document.querySelectorAll('.station')[4].querySelector('.lv-score').textContent)))
  await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[4]
    st.querySelectorAll('.exam-top .chip')[2].click()
  })
  await wait(150)
  check('切关后题目刷新且错题状态独立', await page.evaluate(() => {
    const st = document.querySelectorAll('.station')[4]
    return st.querySelectorAll('.exam-q').length === 8 && [...st.querySelectorAll('.exam-q .exp')].every((e) => getComputedStyle(e).display === 'none')
  }))

  // 首页 1 卡反查
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
  check('首页含汉语语法工作台卡', await page.evaluate(() => document.body.textContent.includes('汉语语法工作台')))

  // 移动端 375px
  await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true })
  await page.goto(BASE + 'grammar?ws=zh', { waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForSelector('.zgw .stations')
  check('移动端工位栏横向滚动不换行', await page.$eval('.stations', (e) => {
    const cs = getComputedStyle(e)
    return cs.flexWrap === 'nowrap' && cs.overflowX === 'auto'
  }))
  check('移动端显示工位计数按钮', await page.$eval('.st-count', (e) => getComputedStyle(e).display !== 'none'))
  await page.click('.st-count')
  await wait(120)
  check('工位宫格 5 项且可跳第⑤工位', await page.evaluate(() => {
    const grid = document.querySelector('.st-grid')
    if (!grid) return false
    const btns = grid.querySelectorAll('button')
    if (btns.length !== 5) return false
    btns[4].click()
    return true
  }))
  await wait(300)
  check('宫格跳转后落第⑤工位', await page.evaluate(() => document.querySelectorAll('.stations button')[4].classList.contains('on')))
  check('移动端无横向溢出', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2))
  check('移动端输入框 16px', await page.$eval('.station input', (e) => getComputedStyle(e).fontSize === '16px'))

  check('无运行时异常', errs.length === 0, errs.join(' | '))
  check('零跨域请求', cross.length === 0, cross.slice(0, 3).join(' | '))
} finally {
  await browser.close()
}

console.log(`\n结果：${results.length - failed}/${results.length} 通过`)
process.exit(failed ? 1 : 0)
