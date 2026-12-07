#!/usr/bin/env node
// e2e：离线词典 —— 词库装载 / 五种检索 / 首页卡片 / 控制台零错误。
//
// 运行方式（tests/run.mjs 统一拉起 preview）：
//   BASE=http://localhost:4173 node _e2e_dictionary.mjs
import puppeteer from 'puppeteer-core'

const BASE = (process.env.BASE || process.env.BASE_URL || 'http://localhost:4173').replace(/\/+$/, '')
const CHROME = process.env.CHROME_PATH || process.env.CHROMIUM_PATH || '/usr/bin/chromium'

let failed = 0
const ok = (cond, label, extra = '') => {
  console.log(`${cond ? '✓' : '✗'} ${label}${extra ? ` — ${extra}` : ''}`)
  if (!cond) failed++
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const page = await browser.newPage()
// 功能护栏锁定中文界面：本脚本用中文文案断言状态栏，避免受 UI 国际化影响
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch {} })
await page.setViewport({ width: 1280, height: 900 })

const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))

await page.goto(BASE + '/dictionary', { waitUntil: 'networkidle2', timeout: 90000 })

// 1) 词库装载完成（状态栏出现「条」且不再处于装载态）
await page.waitForFunction(() => {
  const el = document.querySelector('.status')
  return el && /条/.test(el.textContent) && !/正在装载/.test(el.textContent)
}, { timeout: 120000 })
const status = await page.$eval('.status', (el) => el.textContent.replace(/\s+/g, ' ').trim())
const entries = Number((/([\d,]+) 条/.exec(status) || [])[1]?.replace(/,/g, '') || 0)
ok(entries >= 100000, '内置词库装载完成', status)
ok(/后台线程/.test(status), '索引构建在后台线程（Worker 生效）', status)

// 2) 五种检索
async function lookup(q, mode) {
  await page.evaluate(() => { const el = document.querySelector('.search-input'); el.value = '' })
  await page.click('.search-input')
  await page.type('.search-input', q)
  if (mode) await page.select('select', mode)
  await page.waitForFunction((qq) => {
    const bar = document.querySelector('.result-bar')
    return bar && bar.textContent.includes(qq)
  }, { timeout: 20000 }, q)
  await new Promise((r) => setTimeout(r, 350))
  const words = await page.$$eval('.dict-item .di-word', (els) => els.map((e) => e.textContent))
  const total = Number((await page.$eval('.result-bar b', (el) => el.textContent)).replace(/,/g, ''))
  return { total, words }
}

{
  const r = await lookup('绿色')
  ok(r.total > 0 && r.words[0] === '绿色', '精确检索「绿色」', `total=${r.total} top=${r.words[0]}`)
  const py = await page.$eval('.dict-item .di-py', (el) => el.textContent)
  ok(py === 'lǜ sè', '数字声调已转为带调拼音', py)
}
{
  const r = await lookup('lvse')
  ok(r.words.includes('绿色'), '无调拼音 lvse → 绿色', `total=${r.total}`)
}
{
  const r = await lookup('nh')
  ok(r.words[0] === '你好', '首字母 nh → 你好', `total=${r.total}`)
}
{
  const r = await lookup('bicycle', 'gloss')
  ok(r.words.includes('自行车'), '英文释义 bicycle → 自行车', `total=${r.total}`)
  const ipa = await page.$eval('.ipa-card .ipa-val', (el) => el.textContent).catch(() => '')
  ok(/^\/.+\/$/.test(ipa), '英文单词附带 IPA 音标卡（美式）', ipa)
  const hasPlay = await page.$('.ipa-card .ipa-play') !== null
  ok(hasPlay, '音标卡带朗读按钮')
}
{
  const r = await lookup('绿仓', 'fuzzy')
  ok(r.total > 0 && r.words[0]?.startsWith('绿'), '模糊纠错「绿仓」', `total=${r.total} top=${r.words[0]}`)
}

// 2.5) 未收录词必须给空态 + 相近词建议（不能只留一片白）
{
  // 上一条用例把模式留在了 fuzzy，fuzzy 下「颗粒度」是有结果的；必须回到 auto 才有空态
  await page.select('select', 'auto')
  await page.evaluate(() => { const el = document.querySelector('.search-input'); el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })) })
  await page.click('.search-input')
  await page.type('.search-input', '颗粒度')
  await page.waitForSelector('.empty-state', { timeout: 30000 })
  const txt = await page.$eval('.empty-state', (el) => el.textContent.replace(/\s+/g, ' ').trim())
  ok(/未收录/.test(txt) && /颗粒度/.test(txt), '未收录词显示空态说明（不再空白）', txt.slice(0, 50))
  // 相近词是空态出现后异步补跑的模糊纠错，要等它落地
  await page.waitForFunction(() => {
    const es = document.querySelector('.empty-state')
    return es && !/正在找相近词/.test(es.textContent)
  }, { timeout: 30000 })
  const chips = await page.$$eval('.es-chips .chip', (els) => els.map((e) => e.textContent.trim()))
  ok(chips.length > 0, '空态自动给出相近词', chips.slice(0, 3).join(' / '))
  const tips = await page.$$eval('.es-tips li', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()))
  ok(tips.length >= 2, '空态给出下一步动作（换词库 / 模糊 / 导入）', `${tips.length} 条`)
}

// 3) 切换到英汉大词库 ECDICT（77 万条），验证同一套检索管道对双语词库有效
const statusEntries = async () => page.$eval('.status', (el) => {
  const m = /([\d,]+) 条/.exec(el.textContent.replace(/\s+/g, ' '))
  return { n: m ? Number(m[1].replace(/,/g, '')) : 0, loading: /正在装载/.test(el.textContent), text: el.textContent.replace(/\s+/g, ' ').trim() }
})
{
  const sels = await page.$$('select')
  ok(sels.length >= 2, '词库切换器存在', `selects=${sels.length}`)
  await sels[1].select('ecdict')
  await page.waitForFunction(() => {
    const el = document.querySelector('.status')
    if (!el || /正在装载/.test(el.textContent)) return false
    const m = /([\d,]+) 条/.exec(el.textContent)
    return !!m && Number(m[1].replace(/,/g, '')) > 700000
  }, { timeout: 240000 })
  const st = await statusEntries()
  ok(st.n > 700000, 'ECDICT 装载完成（77 万条）', `${st.n} 条`)
  ok(/后台线程/.test(st.text), '大词库仍在后台线程建索引', st.text)

  const r = await lookup('ubiquitous', 'exact')
  ok(r.words[0] === 'ubiquitous', 'ECDICT 精确检索 ubiquitous', `total=${r.total} top=${r.words[0]}`)
  const d0 = await page.$eval('.dict-item .di-def', (el) => el.textContent).catch(() => '')
  ok(/无所不在/.test(d0), '释义带中文翻译（词性前缀已剥离展示）', d0.slice(0, 40))

  const g = await lookup('自行车', 'gloss')
  ok(g.words.includes('bicycle') || g.words.includes('bike'), 'ECDICT 中文释义反查「自行车」', `total=${g.total} top=${g.words.slice(0, 3).join(',')}`)

  // auto 模式查中文：英汉词库没有中文词条，必须兜底到释义反查（否则整片空白）
  const a = await lookup('自行车')
  ok(a.total > 0, 'ECDICT 下 auto 模式查中文能命中（不再空白）', `total=${a.total} top=${a.words.slice(0, 2).join(',')}`)
  const a2 = await lookup('精准')
  ok(a2.total > 0, 'ECDICT 下 auto 模式查「精准」能命中', `total=${a2.total} top=${a2.words.slice(0, 2).join(',')}`)
}

// 3) 词条展开 + 复制按钮存在
{
  await page.click('.dict-item .di-head')
  const hasCopy = await page.$('.di-more .btn') !== null
  ok(hasCopy, '词条可展开并含复制操作')
}

// 4) 首页卡片可达
await page.goto(BASE + '/', { waitUntil: 'networkidle2' })
const cardHref = await page.evaluate(() => {
  const a = [...document.querySelectorAll('.tool-card')].find((x) => /\/(?:#\/)?dictionary$/.test(x.getAttribute('href') || ''))
  return a ? 'present' : ''
})
ok(cardHref === 'present', '首页含「离线词典」卡片')

// 5) 控制台零运行时错误（与项目其他 e2e 同一标准）
ok(errors.length === 0, '控制台零错误', errors.slice(0, 3).join(' | '))

await page.screenshot({ path: '/tmp/dict-e2e.png' })
await browser.close()
process.exit(failed ? 1 : 0)
