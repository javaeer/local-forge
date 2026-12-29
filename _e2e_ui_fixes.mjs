// UI 修复回归（core/preview）：CSS 速查弹层居中 · 公众号排版整页滚动/预览可见 ·
// 媒体转换输入预览 · App 图标裁剪扩展/透明背景。
import puppeteer from 'puppeteer-core'
import { writeFileSync } from 'node:fs'
import { encodeIconPng } from './src/lib/app-icon.js'

const BASE = (process.env.BASE || 'http://127.0.0.1:4173/').replace(/\/+$/, '') + '/'
const VIEWPORT = { width: 1280, height: 900 }
const WAV = '/tmp/lf-ui-fixes.wav'
const PNG = '/tmp/lf-ui-fixes.png'
const results = []
let failed = 0
function check(name, ok, detail = '') {
  results.push({ name, ok })
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// 最小有效 WAV（8bit 单声道 8kHz 0.1s 静音），用于媒体转换输入预览
{
  const sr = 8000, n = 800
  const buf = new ArrayBuffer(44 + n)
  const dv = new DataView(buf)
  const wr = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)) }
  wr(0, 'RIFF'); dv.setUint32(4, 36 + n, true); wr(8, 'WAVE')
  wr(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true)
  dv.setUint16(22, 1, true); dv.setUint32(24, sr, true); dv.setUint32(28, sr, true)
  dv.setUint16(32, 1, true); dv.setUint16(34, 8, true)
  wr(36, 'data'); dv.setUint32(40, n, true)
  writeFileSync(WAV, new Uint8Array(buf))
}
// 64×64 带半透明像素的 PNG，用于图标透明背景/裁剪回归
{
  const d = new Uint8ClampedArray(64 * 64 * 4)
  for (let i = 0; i < 64 * 64; i++) {
    d[i * 4] = 220; d[i * 4 + 1] = 40; d[i * 4 + 2] = 60
    d[i * 4 + 3] = i % 5 === 0 ? 128 : 255
  }
  writeFileSync(PNG, encodeIconPng({ data: d, width: 64, height: 64 }))
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
})
try {
  const page = await browser.newPage()
  await page.setViewport(VIEWPORT)
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lf-locale', 'zh-CN') } catch { /* ignore */ } })
  const errors = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push('PAGEERR ' + e.message))

  // 1) CSS 速查表弹层水平+垂直居中
  await page.goto(BASE + 'css-reference', { waitUntil: 'networkidle0' })
  await page.waitForSelector('.prop-chip', { timeout: 20000 })
  const chip = await page.$('.prop-chip')
  await chip.click()
  await page.waitForSelector('.css-modal', { timeout: 10000 })
  const modal = await page.evaluate(() => {
    const m = document.querySelector('.css-modal').getBoundingClientRect()
    const o = document.querySelector('.css-overlay')
    return {
      dx: Math.abs((m.left + m.width / 2) - innerWidth / 2),
      dy: Math.abs((m.top + m.height / 2) - innerHeight / 2),
      align: getComputedStyle(o).alignItems,
    }
  })
  check('CSS 速查弹层垂直+水平居中', !!chip && modal.dx <= 2 && modal.dy <= 2 && modal.align === 'center', JSON.stringify(modal))

  // 2) 公众号排版：可整页滚动，编辑/预览分栏真实可见，iframe 有内容
  await page.goto(BASE + 'wechat-article', { waitUntil: 'networkidle0' })
  await page.waitForSelector('.split iframe.preview', { timeout: 20000 })
  await page.waitForFunction(() => {
    const f = document.querySelector('.split iframe.preview')
    const doc = f && f.contentDocument
    return !!(doc && doc.body && doc.body.innerText && doc.body.innerText.length > 100)
  }, { timeout: 20000 }).catch(() => {})
  const wx = await page.evaluate(() => {
    const app = document.querySelector('.app')
    const c = document.querySelector('.content')
    const sp = document.querySelector('.split')
    const f = document.querySelector('iframe.preview')
    const sr = sp ? sp.getBoundingClientRect() : null
    const fr = f ? f.getBoundingClientRect() : null
    return {
      flush: app.classList.contains('is-flush'),
      scrollable: document.documentElement.scrollHeight > innerHeight + 200,
      contentOverflow: getComputedStyle(c).overflow,
      splitH: sr ? Math.round(sr.height) : 0,
      frame: fr ? { w: Math.round(fr.width), h: Math.round(fr.height), y: Math.round(fr.y) } : null,
      srcdoc: f ? (f.getAttribute('srcdoc') || '').length : 0,
    }
  })
  const srcdocFrame = page.frames().find((fr) => fr.url() === 'about:srcdoc')
  const frameTextLen = srcdocFrame ? await srcdocFrame.evaluate(() => document.body?.innerText?.length || 0).catch(() => 0) : 0
  await page.evaluate(() => window.scrollTo(0, 400))
  await wait(100)
  const scrolled = await page.evaluate(() => scrollY)
  check('公众号排版不被 flush 裁切且可整页滚动',
    !wx.flush && wx.scrollable && wx.contentOverflow !== 'hidden' && scrolled > 100, JSON.stringify({ ...wx, scrolled }))
  check('编辑/预览分栏可见且预览 iframe 有渲染内容',
    wx.splitH > 350 && !!wx.frame && wx.frame.w > 300 && wx.frame.h > 300 && wx.srcdoc > 500 && frameTextLen > 100,
    JSON.stringify({ splitH: wx.splitH, frame: wx.frame, srcdoc: wx.srcdoc, frameTextLen }))

  // 3) 媒体转换：上传后出现输入音视频预览；未转换时显示结果占位
  await page.goto(BASE + 'media?ws=convert', { waitUntil: 'networkidle0' })
  await page.waitForSelector('input[type=file]', { timeout: 20000 })
  const mediaInput = await page.$('input[type=file]')
  await mediaInput.uploadFile(WAV)
  await page.waitForSelector('[data-testid="mc-input-preview"] audio, [data-testid="mc-input-preview"] video', { timeout: 15000 })
  const mc = await page.evaluate(() => {
    const card = document.querySelector('[data-testid="mc-input-preview"]')
    const media = card.querySelector('audio, video')
    const r = media.getBoundingClientRect()
    return {
      tag: media.tagName.toLowerCase(),
      blob: (media.src || '').startsWith('blob:'),
      visible: r.width > 100 && r.height > 20,
      outputPlaceholder: !!document.querySelector('[data-testid="mc-input-preview"]') && document.querySelectorAll('.mc-preview-card').length >= 2,
    }
  })
  check('媒体转换上传后显示源文件预览（blob 音视频）且结果区占位可见',
    !!mediaInput && mc.blob && mc.visible && mc.outputPlaceholder, JSON.stringify(mc))

  // 4) App 图标：裁剪方式扩展（拉伸 + 9 向对齐）与透明背景
  await page.goto(BASE + 'app-icon', { waitUntil: 'networkidle0' })
  await page.waitForSelector('.dropzone input[type=file]', { timeout: 20000 })
  const iconInput = await page.$('.dropzone input[type=file]')
  await iconInput.uploadFile(PNG)
  await page.waitForSelector('.icon-card', { timeout: 15000 })
  const controls = await page.evaluate(() => ({
    fits: [...document.querySelectorAll('.fit-select option')].map((o) => o.value),
    aligns: document.querySelectorAll('.align-select option').length,
    transparent: !!document.querySelector('[data-testid="icon-transparent"]'),
  }))
  await page.select('.fit-select', 'stretch')
  await wait(100)
  const alignDisabled = await page.$eval('.align-select', (el) => el.disabled)
  await page.select('.fit-select', 'cover')
  await page.select('.align-select', 'top-right')
  // 用脚本切换复选框：真实鼠标点击在 CI 视口/布局偏移下可能落空（曾致 warnings=0 偶发失败）
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="icon-transparent"]')
    if (el && !el.checked) el.click()
  })
  const transparentOn = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="icon-transparent"]')
    return !!(el && el.checked)
  })
  const warnShown = await page.waitForFunction(
    () => document.querySelectorAll('.issue-list li.warning').length >= 1, { timeout: 15000 },
  ).then(() => true).catch(() => false)
  await page.waitForFunction(() => {
    const b = [...document.querySelectorAll('button.btn')].find((x) => x.querySelector('.bi-grid-1x2'))
    return !!(b && !b.disabled)
  }, { timeout: 20000 })
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button.btn')].find((x) => x.querySelector('.bi-grid-1x2'))
    b.click()
  })
  await page.waitForFunction(() => !!document.querySelector('.msg.ok'), { timeout: 20000 }).catch(() => {})
  const gotIcon = await page.waitForFunction(() => {
    const c = document.querySelector('.icon-card[data-name="Icon-512.png"]')
    const a = document.querySelector('.icon-card[data-name="Icon-1024.png"]')
    return !!(c && c.getAttribute('data-colortype') === '6' && a && a.getAttribute('data-colortype') === '2')
  }, { timeout: 20000 }).then(() => true).catch(() => false)
  if (!gotIcon) console.log('  ! 等待 512 透明 / 1024 不透明色卡超时')
  const icon = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.icon-card')].map((e) => ({
      name: e.getAttribute('data-name'), ct: Number(e.getAttribute('data-colortype')), size: Number(e.getAttribute('data-size')),
    }))
    return {
      cards,
      warnings: document.querySelectorAll('.issue-list li.warning').length,
    }
  })
  const appStore = icon.cards.find((c) => c.name === 'Icon-1024.png')
  const play = icon.cards.find((c) => c.name === 'Icon-512.png')
  check('App 图标裁剪方式含裁剪填满/完整保留/拉伸 + 9 向对齐',
    controls.fits.includes('cover') && controls.fits.includes('contain') && controls.fits.includes('stretch') && controls.aligns === 9 && alignDisabled === true,
    JSON.stringify({ ...controls, alignDisabled }))
  check('透明背景可用：App Store 1024 仍不透明(colorType=2)，Google Play 512 保留透明(colorType=6)并给出兜底告警',
    controls.transparent && transparentOn && warnShown && !!appStore && appStore.ct === 2 && !!play && play.ct === 6 && icon.warnings >= 1,
    JSON.stringify({ appStore, play, warnings: icon.warnings, transparentOn, warnShown }))

  check('控制台零错误', errors.length === 0, errors.slice(0, 2).join(' | '))
} finally {
  await browser.close()
}
console.log(`\nUI 修复回归 e2e：${results.length - failed}/${results.length} 通过`)
if (failed) process.exit(1)
