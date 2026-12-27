// B-4 多语言 e2e（扩展版）：在真实浏览器中验证中日英韩西五种语言的
// ①切换与 <html lang> 同步 ②localStorage 持久化 ③侧栏分组/条目本地化
// ④开发者工具页面（SVG 工具箱 / CSS 速查）本地化 ⑤文档标题本地化
// ⑥首页英雄区与 49 张工具卡片本地化 ⑦不出现未翻译的原始 key
// 运行：pnpm build && pnpm preview & BASE=http://127.0.0.1:4173/ node _e2e_i18n.mjs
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

// ——— 本地化「不变量」检测器 ———
// 说明：全部用 \uXXXX 转义书写，避免依赖源文件编码导致字符区间被写歪。
// 汉字（含扩展 A / 兼容表意文字）
const RE_CJK = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/
// 日文假名
const RE_KANA = /[\u3040-\u30FF]/
// 韩文谚文
const RE_HANGUL = /[\uAC00-\uD7AF]/
// 未翻译的 i18n key：形如 nav.svgTool / group.dev / svg.title
const RE_KEY_LEAK = /(?:^|[\s(（"'>/])((?:nav|group|app|home|footer|svg|css|tools)\.[A-Za-z][A-Za-z0-9_]*)/

function leakOf(texts) {
  const bad = []
  for (const s of texts) {
    const m = String(s).match(RE_KEY_LEAK)
    if (m) bad.push(m[1])
  }
  return bad
}
function sample(texts, n = 3) {
  return texts.slice(0, n).map((s) => (s.length > 40 ? s.slice(0, 40) + '…' : s)).join(' | ')
}
// 依语言断言「文案确实被翻译」：拉美语言不含 CJK；日文含假名；韩文含谚文；中文含汉字
function assertScript(where, loc, texts) {
  const joined = texts.join(' ')
  if (loc === 'en' || loc === 'es-ES') {
    const hit = RE_CJK.test(joined) || RE_KANA.test(joined) || RE_HANGUL.test(joined)
    check(`${where}：${loc} 下无中日韩残留`, !hit, hit ? (joined.match(/.{0,20}[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF].{0,20}/) || [''])[0] : '')
  } else if (loc === 'ja-JP') {
    check(`${where}：ja-JP 含日文假名`, RE_KANA.test(joined), sample(texts, 2))
  } else if (loc === 'ko-KR') {
    check(`${where}：ko-KR 含韩文谚文`, RE_HANGUL.test(joined), sample(texts, 2))
  } else if (loc === 'zh-CN') {
    check(`${where}：zh-CN 含中文`, RE_CJK.test(joined), sample(texts, 2))
  }
}
function assertLocalized(where, loc, texts) {
  const bad = leakOf(texts)
  check(`${where}：无未翻译 key 泄漏`, bad.length === 0, bad.slice(0, 5).join(', '))
  assertScript(where, loc, texts)
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
})
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(700)

  // 语言菜单应列出 5 种语言
  await page.evaluate(() => document.querySelector('.sidebar [data-testid=locale-toggle]').click())
  await wait(250)
  const menu = await page.evaluate(() => Array.from(document.querySelectorAll('.lang-menu .lang-item')).map((x) => x.textContent.trim()))
  check('B4：语言菜单列出 5 种语言', menu.length === 5, menu.join(' | '))
  check('B4：含中文/English/日本語/한국어/Español',
    ['中文', 'English', '日本語', '한국어', 'Español'].every((n) => menu.some((m) => m.includes(n))), menu.join(' | '))
  // 关闭菜单，保证后续循环从「关闭态」开始
  await page.evaluate(() => document.querySelector('.sidebar [data-testid=locale-toggle]').click())
  await wait(200)

  // 唯一外壳：默认展开带文字的侧栏，无布局切换开关
  const hasSidebar = await page.evaluate(() => !!document.querySelector('.sidebar') &&
    getComputedStyle(document.querySelector('.sidebar')).display !== 'none' &&
    !document.querySelector('[data-testid=layout-toggle]'))
  check('B4：单一侧栏外壳且无旧布局开关', hasSidebar)

  const cases = [
    { name: 'English', lang: 'en', expect: /search/i, where: 'ts-text' },
    { name: '日本語', lang: 'ja-JP', expect: /ツール/, where: 'ts-text' },
    { name: '한국어', lang: 'ko-KR', expect: /도구/, where: 'ts-text' },
    { name: 'Español', lang: 'es-ES', expect: /Buscar/, where: 'ts-text' },
    { name: '中文', lang: 'zh-CN', expect: /搜索/, where: 'ts-text' },
  ]

  for (const c of cases) {
    // 打开菜单并点击目标语言
    await page.evaluate(() => document.querySelector('.sidebar [data-testid=locale-toggle]').click())
    await wait(220)
    await page.evaluate((nm) => {
      const item = Array.from(document.querySelectorAll('.lang-menu .lang-item')).find((x) => x.textContent.includes(nm))
      if (item) item.click()
    }, c.name)
    await wait(400)
    const got = await page.evaluate(() => ({
      lang: document.documentElement.getAttribute('lang'),
      stored: localStorage.getItem('lf-locale'),
      text: (document.querySelector('.sb-search .sb-text') || {}).textContent || '',
      title: document.title,
    }))
    check(`B4：切到 ${c.name} → <html lang>`, got.lang === c.lang, got.lang)
    check(`B4：切到 ${c.name} → 持久化`, got.stored === c.lang, got.stored)
    check(`B4：切到 ${c.name} → 搜索文案本地化`, c.expect.test(got.text), got.text)
    // 切语言不触发导航：标题必须由 watch(locale) 同步（否则会残留上一个语言的标题）
    const titleNow = await page.evaluate(() => document.title)
    check(`B4：切到 ${c.name} → 文档标题即时同步`, !!titleNow && !RE_KEY_LEAK.test(titleNow), titleNow)
    if (c.lang === 'en' || c.lang === 'es-ES') {
      check(`B4：切到 ${c.name} → 文档标题无中文`, !RE_CJK.test(titleNow), titleNow)
    }

    // —— 首页英雄区 + 49 张工具卡片 ——
    const homeTexts = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.hero-badge, .hero-title, .hero-sub, .hero-pills .tag, .cat-title, .tool-card h3, .tool-card p'))
        .map((el) => el.textContent.trim())
        .filter(Boolean))
    check(`B4：${c.name} 首页读到卡片文案`, homeTexts.length >= 90, String(homeTexts.length))
    assertLocalized(`B4：${c.name} 首页卡片`, c.lang, homeTexts)

    // —— 侧栏分组 + 导航条目 ——
    const navTexts = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.sidebar .sb-group, .sidebar .sb-link .sb-text'))
        .map((e) => e.textContent.trim())
        .filter(Boolean))
    check(`B4：${c.name} 侧栏读到导航文本`, navTexts.length >= 10, String(navTexts.length))
    assertLocalized(`B4：${c.name} 侧栏导航`, c.lang, navTexts)

    // —— 命令面板：工具名 / 分组名 / 占位符 / 页脚（曾全部写死中文）——
    await page.keyboard.down('Control'); await page.keyboard.press('KeyK'); await page.keyboard.up('Control')
    await wait(280)
    const pal = await page.evaluate(() => ({
      titles: Array.from(document.querySelectorAll('.p-title')).map((e) => e.textContent.trim()),
      groups: Array.from(document.querySelectorAll('.p-group')).map((e) => e.textContent.trim()),
      placeholder: (document.querySelector('.p-input input') || {}).placeholder || '',
      foot: (document.querySelector('.p-foot') || {}).textContent || '',
    }))
    check(`B4：${c.name} 命令面板读到工具与分组`, pal.titles.length >= 20 && pal.groups.length >= 8,
      `titles=${pal.titles.length} groups=${pal.groups.length}`)
    assertLocalized(`B4：${c.name} 命令面板`, c.lang,
      [...pal.titles, ...pal.groups, pal.placeholder, pal.foot])
    if (c.lang === 'en') {
      // 搜索需覆盖「当前语言标题」，不能只认中文默认值
      await page.type('.p-input input', 'Article')
      await wait(220)
      const hits = await page.evaluate(() => Array.from(document.querySelectorAll('.p-title')).map((e) => e.textContent.trim()))
      check('B4：命令面板可按当前语言标题搜索（Article）', hits.some((x) => /WeChat/i.test(x)), hits.join(' | '))
    }
    await page.keyboard.press('Escape')
    await wait(200)

    // —— 开发者工具页面 ——
    for (const p of ['svg-tool', 'css-reference']) {
      await page.goto(BASE + p, { waitUntil: 'networkidle0' })
      await wait(600)
      const info = await page.evaluate(() => ({
        title: document.title,
        text: (document.querySelector('main.content') || document.body).innerText || '',
      }))
      const lines = info.text.split('\n').map((s) => s.trim()).filter(Boolean)
      assertLocalized(`B4：${c.name} /${p} 页面`, c.lang, lines)
      check(`B4：${c.name} /${p} 文档标题已本地化`, !RE_KEY_LEAK.test(info.title) && info.title.includes('·'), info.title)
      if (c.lang === 'en' || c.lang === 'es-ES') {
        check(`B4：${c.name} /${p} 文档标题无中文`, !RE_CJK.test(info.title), info.title)
      }
      await page.goto(BASE, { waitUntil: 'networkidle0' })
      await wait(300)
    }
    // 回到首页后重新展开侧栏（布局偏好持久化，无需再点）
  }

  // 刷新后保持上次语言（中文）
  await page.reload({ waitUntil: 'networkidle0' })
  await wait(500)
  const afterReload = await page.evaluate(() => ({
    lang: document.documentElement.getAttribute('lang'),
    search: (document.querySelector('.sb-search .sb-text') || {}).textContent || '',
  }))
  check('B4：刷新后保持语言偏好', afterReload.lang === 'zh-CN' && /搜索/.test(afterReload.search), `${afterReload.lang} / ${afterReload.search}`)

} finally {
  await browser.close()
}

console.log(`\n===== B-4 多语言 e2e：${results.length - failed}/${results.length} 通过 =====`)
if (failed) { console.log(`失败 ${failed} 项`); process.exit(1) }
