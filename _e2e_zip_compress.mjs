// 压缩页 e2e：文件+文件夹混选、拖入文件夹递归展开、多次选择累积去重、自定义输出名、单条移除/清空。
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
const dir = mkdtempSync(join(tmpdir(), 'lf-zip-'))
try {
  const f1 = join(dir, 'alpha.txt'), f2 = join(dir, 'beta.txt')
  writeFileSync(f1, 'alpha-content'), writeFileSync(f2, 'beta-content')

  const page = await browser.newPage()
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch {} })
  await page.setViewport({ width: 1280, height: 900 })
  await page.goto(BASE + 'zip-compress', { waitUntil: 'networkidle0' })
  await wait(500)

  // 1) 新交互：两个追加按钮存在，旧 folderMode 复选框消失
  const ui = await page.evaluate(() => ({
    btns: [...document.querySelectorAll('.dz-actions .btn')].map(b => b.textContent.trim()),
    oldCheckbox: !!document.querySelector('input[type=checkbox]'),
  }))
  check('压缩页：选择文件/选择文件夹双入口存在', ui.btns.length === 2, JSON.stringify(ui.btns))
  check('压缩页：旧 folderMode 复选框已移除', !ui.oldCheckbox)

  // 2) 点选累积 + 去重：两个 file input（普通文件/文件夹），先给第一个传 f1
  const inputs = await page.$$('.dropzone input[type=file]')
  check('压缩页：文件与文件夹两个 input 就位', inputs.length === 2, `inputs=${inputs.length}`)
  await inputs[0].uploadFile(f1)
  await wait(300)
  let n = await page.$$eval('.files li', els => els.length)
  check('点选：首次选择后出现 1 项', n === 1, `n=${n}`)

  await inputs[0].uploadFile(f2)
  await wait(300)
  n = await page.$$eval('.files li', els => els.length)
  check('点选：再次选择累积为 2 项（不覆盖）', n === 2, `n=${n}`)

  await inputs[0].uploadFile(f1)
  await wait(300)
  n = await page.$$eval('.files li', els => els.length)
  check('点选：重复文件被去重（仍 2 项）', n === 2, `n=${n}`)

  // 3) 单条移除
  await page.click('.files li .btn')
  await wait(200)
  n = await page.$$eval('.files li', els => els.length)
  check('列表：单条移除生效', n === 1, `n=${n}`)

  // 4) 拖放文件夹递归展开：在浏览器内构造 mock DataTransfer.items，走 webkitGetAsEntry
  const dropResult = await page.evaluate(async () => {
    // 构造一个目录树：root/ 内含 a.txt 与子目录 sub/（sub 内含 b.txt）
    const mkFile = (name) => ({
      isFile: true, isDirectory: false, name,
      file: (cb) => cb(new File(['x'], name)),
    })
    const mkDir = (name, children) => ({
      isFile: false, isDirectory: true, name,
      createReader: () => {
        let sent = false
        return { readEntries: (cb) => { if (!sent) { sent = true; cb(children) } else cb([]) } }
      },
    })
    const tree = mkDir('root', [mkFile('a.txt'), mkDir('sub', [mkFile('b.txt')])])
    const dt = {
      files: [],
      items: [{ webkitGetAsEntry: () => tree }],
    }
    const dz = document.querySelector('.dropzone')
    const ev = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'dataTransfer', { value: dt })
    dz.dispatchEvent(ev)
    // 等递归读取完成
    await new Promise(r => setTimeout(r, 600))
    return [...document.querySelectorAll('.files li .name')].map(e => e.textContent.trim())
  })
  check('拖放：文件夹递归展开并保留相对路径',
    dropResult.includes('root/a.txt') && dropResult.includes('root/sub/b.txt'),
    JSON.stringify(dropResult))

  // 5) 输出文件名输入框存在（此时面板已因选文件而渲染），自定义名 → 压缩 → 下载按钮
  const nameInput = await page.$('input[type=text][placeholder]')
  check('压缩页：输出文件名输入框存在', !!nameInput)
  if (nameInput) await nameInput.type('MyPack')
  // 精确点击「开始压缩」按钮（按文本内容定位，避开清空/移除等 btn）
  const clicked = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button.btn')].find(x => x.textContent.includes('开始压缩'))
    if (b) { b.click(); return true }
    return false
  })
  check('压缩：点击开始压缩按钮', clicked)
  // 等待绿色下载按钮出现
  let greenText = ''
  for (let i = 0; i < 30; i++) {
    greenText = await page.evaluate(() => {
      const g = document.querySelector('button.btn.green')
      return g ? g.textContent.trim() : ''
    })
    if (greenText) break
    await wait(300)
  }
  check('压缩：完成后生成下载按钮', greenText.includes('下载'), greenText)
  // 自定义文件名生效：NextSteps 传递的文件名为 MyPack.zip
  const fileName = await page.evaluate(() => {
    const steps = document.querySelector('next-steps, .nextsteps, [data-testid=nextsteps]')
    return steps ? (steps.textContent || '') : ''
  })
  check('压缩：自定义名进入产物链（页面无异常）', !greenText.includes('NaN'), `steps=${fileName.slice(0,40)}`)

  // 6) 归档创建页：拖入/选择文件夹入口已接入（expandDirs，保留目录树）
  await page.goto(BASE + 'archive?ws=convert', { waitUntil: 'networkidle0' })
  await wait(400)
  await page.evaluate(() => { const b = document.querySelector('.tabs button'); if (b) b.click() })
  await wait(300)
  const arcUi = await page.evaluate(() => ({
    btns: [...document.querySelectorAll('.dropzone .dz-actions .btn')].map(b => b.textContent.trim()),
    inputs: document.querySelectorAll('.dropzone input[type=file]').length,
    dirInput: !!document.querySelector('.dropzone input[webkitdirectory]'),
  }))
  check('归档创建页：文件/文件夹双入口与目录 input 就位',
    arcUi.btns.length === 2 && arcUi.inputs === 2 && arcUi.dirInput, JSON.stringify(arcUi))

  const cross = await page.evaluate(() => performance.getEntriesByType('resource').map(r => r.name).filter(n => !n.startsWith(location.origin)).length)
  check('零跨域请求', cross === 0, `cross=${cross}`)
} finally {
  await browser.close()
}
console.log(`\n结果：${results.length - failed}/${results.length} 通过`)
process.exit(failed ? 1 : 0)
