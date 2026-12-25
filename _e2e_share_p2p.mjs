// P2P 分享页 e2e（同机双标签自动握手）：
//  ① /share-files 渲染标题/步骤/ICE 开关与说明；② 关闭默认 STUN 后生成压缩邀请（LF1: 前缀、长度受控）；
//  ③ 邀请二维码（data URL）真实生成；④ 同浏览器另一个标签的接收端经 BroadcastChannel 自动收到邀请并生成应答；
//  ⑤ 发送端自动切到「等待通道/已交换」状态，且全流程零跨域请求。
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
  const recv = await browser.newPage()
  const send = await browser.newPage()
  const external = []
  for (const [p, who] of [[recv, 'recv'], [send, 'send']]) {
    await p.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch {} })
    await p.setViewport({ width: 1280, height: 1000 })
    p.on('request', (r) => {
      const u = r.url()
      if (/^https?:\/\//i.test(u) && !u.startsWith(BASE.replace(/\/$/, ''))) external.push(`${who}:${u}`)
    })
  }

  // 接收端先就位，才能收到稍后广播的邀请
  await recv.goto(BASE + 'share-files', { waitUntil: 'networkidle0' })
  await recv.waitForSelector('.tabs button', { timeout: 15000 })
  await wait(400)
  const title = await recv.$eval('.page-title', (el) => el.textContent)
  check('S1：/share-files 可达且渲染标题', /P2P/.test(title), title)

  await recv.evaluate(() => document.querySelectorAll('.tabs button')[1].click()) // 切到接收方
  await wait(300)
  await recv.evaluate(() => {
    const cb = document.querySelector('.panel input[type=checkbox]')
    if (cb && cb.checked) cb.click() // 关闭默认 STUN，避免外网探测并加快 ICE 完成
  })

  await send.goto(BASE + 'share-files', { waitUntil: 'networkidle0' })
  await send.waitForSelector('.tabs button', { timeout: 15000 })
  await wait(400)
  await send.evaluate(() => {
    const cb = document.querySelector('.panel input[type=checkbox]')
    if (cb && cb.checked) cb.click()
  })
  const hint = await send.$eval('.panel .hint', (el) => el.textContent)
  check('S2：同机通道与 ICE 说明可见', hint.length > 0, hint.slice(0, 30))

  // 注入文件 + 生成邀请
  await send.evaluate(async () => {
    const blob = new Blob(['localforge-p2p-e2e-payload'.repeat(20)], { type: 'text/plain' })
    const file = new File([blob], 'p2p-demo.txt', { type: 'text/plain' })
    const input = document.querySelector('.dropzone input[type=file]')
    const dt = new DataTransfer(); dt.items.add(file)
    input.files = dt.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await wait(400)
  await send.evaluate(() => {
    const btn = [...document.querySelectorAll('.panel .btn')].find((b) => /生成邀请/.test(b.textContent))
    if (btn) btn.click()
  })
  await send.waitForFunction(() => {
    const tas = [...document.querySelectorAll('textarea')]
    return tas.some((t) => t.value && t.value.startsWith('LF1:'))
  }, { timeout: 15000 })
  const inv = await send.evaluate(() => {
    const t = [...document.querySelectorAll('textarea')].find((x) => x.value && x.value.startsWith('LF1:'))
    return { len: t.value.length, prefix: t.value.slice(0, 4) }
  })
  check('S3：生成压缩邀请码（LF1: 前缀，长度受控）', inv.prefix === 'LF1:' && inv.len > 100 && inv.len < 1600, `${inv.prefix}… len=${inv.len}`)

  // 二维码真实生成
  await send.waitForFunction(() => !!document.querySelector('img[src^="data:image/png"]'), { timeout: 8000 })
  check('S4：邀请二维码已生成', true)

  // 接收端经同机通道自动收到邀请并生成应答
  await recv.waitForFunction(() => {
    const tas = [...document.querySelectorAll('textarea')]
    return tas.some((t) => t.value && t.value.startsWith('LF1:'))
  }, { timeout: 15000 })
  const recvState = await recv.evaluate(() => {
    const tas = [...document.querySelectorAll('textarea')]
    const filled = tas.filter((t) => t.value && t.value.startsWith('LF1:'))
    return { count: filled.length, first: filled[0] ? filled[0].value.slice(0, 4) : '', img: !!document.querySelector('img[src^="data:image/png"]') }
  })
  check('S5：接收端自动填入邀请并生成应答', recvState.count >= 2 && recvState.first === 'LF1:', `值=${recvState.count} 段`)
  await recv.waitForFunction(() => !!document.querySelector('img[src^="data:image/png"]'), { timeout: 8000 })
  check('S6：应答二维码已生成', true)

  // 发送端收到应答后进入交换后状态（等待通道或连接失败，均证明闭环走完）
  await send.waitForFunction(() => {
    const m = document.querySelector('.panel .msg')
    return m && !/复制下方/.test(m.textContent)
  }, { timeout: 15000 })
  const sendMsg = await send.$eval('.panel .msg', (el) => el.textContent)
  check('S7：发送端已自动接收应答（无需复制粘贴）', sendMsg.length > 0 && !/复制下方/.test(sendMsg), sendMsg.slice(0, 28))

  // 小文件端到端传输：接收端到达「接收完成」并出现下载按钮
  let transferred = false
  try {
    await recv.waitForFunction(() => {
      const m = [...document.querySelectorAll('.panel .msg')].map((x) => x.textContent).join(' ')
      return /接收完成/.test(m) && [...document.querySelectorAll('button')].some((b) => /下载/.test(b.textContent))
    }, { polling: 200, timeout: 20000 })
    transferred = true
  } catch { transferred = false }
  check('S8：文件经 DataChannel 点对点传完，接收端可下载', transferred)

  check('S9：全流程零跨域请求', external.length === 0, external.slice(0, 3).join(' , '))
} finally {
  await browser.close()
}
console.log(`\n${failed ? '✗' : '✓'} P2P 分享：${results.length - failed}/${results.length} 通过`)
process.exit(failed ? 1 : 0)
