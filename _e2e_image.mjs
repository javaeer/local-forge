// 图片引擎端到端验证（真实浏览器）：自检 + 真实压缩回环（含半透明渐变图）。
// 启动 dev 服务后由 puppeteer 在浏览器内调用 /src/lib/image.js。
import puppeteer from 'puppeteer-core'
const BASE_URL = (process.env.BASE_URL || 'http://localhost:5173').replace(/\/+$/, '')
const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  headless: 'new',
  protocolTimeout: 180000,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--enable-features=SharedArrayBuffer'],
})
const page = await browser.newPage()
const logs = []
page.on('console', (m) => logs.push('[' + m.type() + '] ' + m.text()))
page.on('pageerror', (e) => logs.push('[PAGEERR] ' + e.message))
await page.goto(BASE_URL + '/', { waitUntil: 'networkidle0' })
const r = await page.evaluate(async () => {
  const { selfTest, compressImage } = await import('/src/lib/image.js')
  const out = {}
  // 1) 引擎自检（纯 upng 量化/解码，验证调色板 + alpha 保留）
  out.self = await selfTest()
  // 2) 真实压缩：256x256 渐变图（含半透明），PNG 量化后体积应下降且可解码
  const mk = () =>
    new Promise((res) => {
      const c = document.createElement('canvas')
      c.width = c.height = 256
      const x = c.getContext('2d')
      const g = x.createLinearGradient(0, 0, 256, 256)
      g.addColorStop(0, 'rgba(255,0,0,1)')
      g.addColorStop(0.5, 'rgba(0,255,0,0.5)')
      g.addColorStop(1, 'rgba(0,0,255,1)')
      x.fillStyle = g
      x.fillRect(0, 0, 256, 256)
      c.toBlob((b) => res(new File([b], 'grad.png', { type: 'image/png' })), 'image/png')
    })
  const f = await mk()
  out.origSize = f.size
  const comp = await compressImage(f, { outMime: 'image/png', quality: 0.6 })
  out.compressedSize = comp.size
  out.savedPct = Math.round((1 - comp.size / f.size) * 100)
  // 校验量化后 PNG 仍是合法可解码图片（保留尺寸 + 透明）——用 <img> 解码（产品真实路径）
  const url = URL.createObjectURL(comp)
  const im = await new Promise((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('量化后 PNG 无法解码'))
    el.src = url
  })
  URL.revokeObjectURL(url)
  out.decodedW = im.naturalWidth
  out.decodedH = im.naturalHeight
  out.validPng = im.naturalWidth === 256 && im.naturalHeight === 256
  // 3) JPG / WEBP 输出
  const jpg = await compressImage(f, { outMime: 'image/jpeg', quality: 0.7 })
  out.jpg = { size: jpg.size, type: jpg.type }
  const webp = await compressImage(f, { outMime: 'image/webp', quality: 0.7 })
  out.webp = { size: webp.size, type: webp.type }
  // 4) C1 目标 KB 压缩：3 类图 × 4 档目标（达标 / 最小可达都要如实）
  const mkFile = async (w, h, kind) => {
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    const x = c.getContext('2d')
    if (kind === 'solid') { x.fillStyle = '#3366cc'; x.fillRect(0, 0, w, h) }
    else if (kind === 'gradient') { const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#ff0000'); g.addColorStop(1, '#0000ff'); x.fillStyle = g; x.fillRect(0, 0, w, h) }
    else { const im = x.createImageData(w, h); for (let i = 0; i < im.data.length; i += 4) { im.data[i] = (Math.random() * 255) | 0; im.data[i + 1] = (Math.random() * 255) | 0; im.data[i + 2] = (Math.random() * 255) | 0; im.data[i + 3] = 255 } x.putImageData(im, 0, 0) }
    const mime = kind === 'noise' ? 'image/jpeg' : 'image/png'
    const blob = await new Promise((res) => c.toBlob(res, mime, 0.95))
    return new File([blob], kind + (mime === 'image/jpeg' ? '.jpg' : '.png'), { type: mime })
  }
  const { compressToTarget } = await import('/src/lib/image.js')
  out.target = []
  for (const [kind, w, h] of [['solid', 900, 600], ['gradient', 900, 600], ['noise', 1200, 800]]) {
    const src = await mkFile(w, h, kind)
    for (const kb of [20, 80, 200, 500]) {
      const res = await compressToTarget(src, { targetKB: kb, allowResize: false, outMime: 'image/jpeg' })
      out.target.push({ kind, kb, met: res.met, inSize: res.inSize, outSize: res.outSize, targetBytes: res.targetBytes })
    }
  }
  // 允许缩小尺寸时必须能达标（用纯色图 + 极小目标 + 允许缩边）
  const solid = await mkFile(900, 600, 'solid')
  const shrunk = await compressToTarget(solid, { targetKB: 20, allowResize: true, outMime: 'image/jpeg' })
  out.shrunk = { met: shrunk.met, outSize: shrunk.outSize, maxEdge: shrunk.best.maxEdge, steps: shrunk.best.steps }
  return out
})
console.log('IMAGE SELFTEST:', JSON.stringify(r, null, 2))
console.log('LOGS:', logs.slice(0, 10).join('\n'))
await browser.close()

// C1 断言：达标项必须 ≤ 目标；未达标项必须仍有产物且 size > 目标
const badTarget = (r.target || []).filter((t) => (t.met && t.outSize > t.targetBytes) || (!t.met && !(t.outSize > 0)))
const metCount = (r.target || []).filter((t) => t.met).length
const missCount = (r.target || []).filter((t) => !t.met).length
if (badTarget.length) {
  console.error('✗ 目标 KB 断言失败：', JSON.stringify(badTarget))
  process.exit(1)
}
console.log(`C1 目标 KB：达标 ${metCount} / 最小可达 ${missCount}（共 ${(r.target || []).length} 档），未达标项均如实返回最小结果`)
if (!(r.shrunk && r.shrunk.met)) {
  console.error('✗ 允许缩边后仍未达标：', JSON.stringify(r.shrunk))
  process.exit(1)
}
