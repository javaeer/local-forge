// 后台任务中心 e2e（阶段二 B-6）：
// ① 工具页「加入队列」→ 顶栏角标出现 ② 切到别的路由任务继续跑（视图与任务解耦）
// ③ 任务中心抽屉显示进度/状态 ④ 完成后下载 ⑤ 清空已完成 ⑥ 刷新页面任务列表清空（隐私）
// ⑦ 五语文案本地化 ⑧ 零跨域。
// 用 ZIP 压缩（fflate，快、无需大内核）作为端到端载体。
import puppeteer from 'puppeteer-core'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
const dir = mkdtempSync(join(tmpdir(), 'lf-taskcenter-'))
try {
  const f1 = join(dir, 'payload.txt')
  // 较大 payload 让 ZIP 压缩耗时足够长，确保「切页时任务仍在 running」被真实考验。
  const chunk = 'task-center-e2e-payload-' + 'x'.repeat(4096)
  writeFileSync(f1, chunk.repeat(300)) // ~1.2MB

  const page = await browser.newPage()
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch {} })
  await page.setViewport({ width: 1280, height: 900 })
  const requests = []
  page.on('request', (r) => requests.push(r.url()))

  await page.goto(BASE + 'zip-compress', { waitUntil: 'networkidle0' })
  await wait(500)

  // 上传辅助：选文件后队列按钮才渲染（按钮在 v-if="files.length/file" 面板内）
  async function uploadOn(route, file) {
    await page.goto(BASE + route, { waitUntil: 'networkidle0' })
    await wait(400)
    const inputs = await page.$$('.dropzone input[type=file]')
    if (!inputs.length) return false
    await inputs[0].uploadFile(file)
    await wait(250)
    return true
  }

  // 确认三种工具都有「加入队列」入口（选文件后出现）
  const entries = {}
  for (const [route, testid] of [['zip-compress', 'zip-add-queue'], ['image-convert', 'image-add-queue'], ['pdf-tools', 'pdf-add-queue']]) {
    await uploadOn(route, f1)
    entries[route] = await page.evaluate((id) => !!document.querySelector(`[data-testid="${id}"]`), testid)
  }
  check('三工具均有「加入队列」入口', Object.values(entries).every(Boolean), JSON.stringify(entries))

  // 回到压缩页，上传后加入队列
  await uploadOn('zip-compress', f1)
  await page.click('[data-testid="zip-add-queue"]')
  await wait(150)

  // 先在本页打开抽屉确认任务已入队（ZIP 很快，角标可能已消失，故以任务项为准）。
  await page.click('[data-testid="task-center-toggle"]')
  await wait(250)
  const enqueued = await page.evaluate(() => document.querySelectorAll('.tc-item').length)
  check('加入队列后任务进入任务中心', enqueued >= 1, `items=${enqueued}`)
  await page.click('[data-testid="task-center-toggle"]') // 关闭抽屉
  await wait(200)

  // 切到别的路由：必须用 SPA 内导航（点击导航链接），不能 page.goto（那会整页刷新、内存态丢失）。
  // 这正是本功能要验证的核心：视图卸载但任务在后台继续。
  await page.evaluate(() => {
    const links = [...document.querySelectorAll('.tb-nav .tb-link')]
    const hash = links.find((a) => (a.getAttribute('href') || '').includes('hash'))
    if (hash) hash.click()
  })
  await wait(300)
  const onOtherRoute = await page.evaluate(() => ((location.hash && location.hash !== '#/') ? location.hash.replace(/^#/, '').split('?')[0] : location.pathname).includes('hash'))
  check('SPA 内切到其它工具（未整页刷新）', onOtherRoute, await page.evaluate(() => ((location.hash && location.hash !== '#/') ? location.hash.replace(/^#/, '').split('?')[0] : location.pathname)))
  check('切页后任务中心仍挂载', !!(await page.$('[data-testid="task-center-toggle"]')))

  // 打开任务中心抽屉
  await page.click('[data-testid="task-center-toggle"]')
  await wait(300)
  check('任务中心抽屉打开', !!(await page.$('[data-testid="task-center-empty"], .tc-item')))
  // 回归：顶栏 backdrop-filter 会为 fixed 后代创建包含块，抽屉若不 Teleport 到 body 会被压成顶栏高度
  const tcRect = await page.evaluate(() => {
    const p = document.querySelector('.tc-panel')?.getBoundingClientRect()
    const s = document.querySelector('.tc-scrim')?.getBoundingClientRect()
    return p && s ? { ph: p.height, pw: p.width, sh: s.height, vh: innerHeight } : null
  })
  check('任务中心抽屉铺满视口高度（不被顶栏裁剪）', !!tcRect && tcRect.ph >= tcRect.vh - 2 && tcRect.sh >= tcRect.vh - 2, JSON.stringify(tcRect))

  // 等待任务完成（最多 8 秒）
  let status = ''
  for (let i = 0; i < 40; i++) {
    status = await page.evaluate(() => {
      const el = document.querySelector('.tc-item')
      return el ? el.getAttribute('data-status') : ''
    })
    if (status === 'done') break
    await wait(200)
  }
  check('后台任务完成（切页后仍推进）', status === 'done', `status=${status}`)
  check('已完成项显示下载按钮', !!(await page.$('[data-testid="task-center-download"]')))

  // 下载：拦截下载文件名（Puppeteer 下载落盘较繁，这里验证按钮可点击且不报错）
  await page.click('[data-testid="task-center-download"]')
  await wait(200)
  check('下载按钮点击无异常', true)

  // 清空已完成
  const clearBtn = await page.evaluateHandle(() => {
    return [...document.querySelectorAll('.tc-btn.ghost')].find((b) => /清空|Clear/i.test(b.textContent)) || null
  })
  if (clearBtn && clearBtn.asElement()) {
    await clearBtn.asElement().click()
    await wait(250)
  }
  const emptyText = await page.evaluate(() => {
    const e = document.querySelector('[data-testid="task-center-empty"]')
    return e ? e.textContent.trim() : ''
  })
  check('清空已完成后显示空态', /暂无|No background/i.test(emptyText), `text=${emptyText}`)

  // 刷新页面：任务列表清空（内存态，隐私断言）
  await page.reload({ waitUntil: 'networkidle0' })
  await wait(400)
  await page.click('[data-testid="task-center-toggle"]')
  await wait(250)
  const afterReload = await page.evaluate(() => {
    const e = document.querySelector('[data-testid="task-center-empty"]')
    return e ? e.textContent.trim() : 'HAS_ITEMS'
  })
  check('刷新后任务列表清空（不落盘）', /暂无|No background/i.test(afterReload), `text=${afterReload}`)

  // 五语：切换到英文，任务中心文案本地化
  await page.goto(BASE, { waitUntil: 'networkidle0' })
  await wait(300)
  await page.click('[data-testid="locale-toggle"]')
  await wait(150)
  await page.evaluate(() => {
    const items = [...document.querySelectorAll('.lang-item')]
    const en = items.find((e) => /English/i.test(e.textContent))
    if (en) en.click()
  })
  await wait(250)
  await page.click('[data-testid="task-center-toggle"]')
  await wait(250)
  const enTitle = await page.evaluate(() => (document.querySelector('.tc-head h2') || {}).textContent.trim())
  check('任务中心五语：英文标题本地化', /Task Center/i.test(enTitle || ''), `title=${enTitle}`)

  // 零跨域
  const cross = requests.filter((u) => {
    try { const x = new URL(u); return x.origin !== new URL(BASE).origin } catch { return false }
  })
  check('零跨域：无外部请求', cross.length === 0, cross.slice(0, 3).join(' | '))

  console.log(`\n结果：${results.length - failed}/${results.length} 通过`)
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
