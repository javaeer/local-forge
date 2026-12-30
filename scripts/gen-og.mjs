// 生成 1200×630 社交分享图（OG 图）到 public/og/og-1200x630.png。
// 仅维护者本地运行（不接 build、CI 不跑）：node scripts/gen-og.mjs
// 依赖 devDependency puppeteer-core 与系统 chromium（CHROME_PATH 可覆盖）。
// 产物一次性提交进仓库；改文案/配色后重跑即可。
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'public/og/og-1200x630.png')
const { PROCESS_COUNT } = await import('../src/lib/formats.js')

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" /><style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1200px; height: 630px; overflow: hidden;
    background: #14120f;
    color: #f5efe6;
    font-family: "Noto Sans CJK SC", "Noto Sans SC", system-ui, sans-serif;
    position: relative;
  }
  .glow {
    position: absolute; inset: 0;
    background:
      radial-gradient(680px 420px at 86% 14%, rgba(232,149,74,.32), transparent 70%),
      radial-gradient(520px 360px at 8% 92%, rgba(232,149,74,.14), transparent 70%);
  }
  .grid {
    position: absolute; inset: 0; opacity: .18;
    background-image: linear-gradient(rgba(245,239,230,.12) 1px, transparent 1px),
      linear-gradient(90deg, rgba(245,239,230,.12) 1px, transparent 1px);
    background-size: 48px 48px;
    mask-image: linear-gradient(180deg, transparent, #000 35%, #000 65%, transparent);
  }
  .wrap { position: relative; height: 100%; padding: 64px 76px; display: flex; flex-direction: column; }
  .brand { display: flex; align-items: center; gap: 16px; }
  .mark {
    width: 54px; height: 54px; border-radius: 15px; display: grid; place-items: center;
    background: #e8954a; color: #1b1408; font-weight: 900; font-size: 24px; letter-spacing: 1px;
  }
  .brand b { font-size: 26px; letter-spacing: .5px; }
  .brand small { display: block; font-size: 14px; color: #b9ad9b; margin-top: 2px; letter-spacing: 3px; }
  h1 { margin-top: 52px; font-size: 62px; line-height: 1.16; letter-spacing: -1px; font-weight: 800; max-width: 900px; }
  h1 em { font-style: normal; color: #e8954a; }
  p { margin-top: 20px; font-size: 24px; color: #c9bda9; letter-spacing: .5px; }
  .tags { margin-top: auto; display: flex; gap: 14px; align-items: center; }
  .tag {
    padding: 10px 18px; border-radius: 999px; border: 1px solid rgba(245,239,230,.22);
    background: rgba(245,239,230,.06); font-size: 17px; color: #e7dccb; letter-spacing: .5px;
  }
  .url { margin-left: auto; font-size: 18px; color: #9d917f; letter-spacing: .5px; }
  .rule { width: 64px; height: 5px; border-radius: 999px; background: #e8954a; margin-top: 26px; }
</style></head><body>
  <div class="glow"></div><div class="grid"></div>
  <div class="wrap">
    <div class="brand">
      <div class="mark">LF</div>
      <div><b>LocalForge</b><small>本地工坊</small></div>
    </div>
    <h1>文件不上传，<br /><em>全在浏览器里完成</em></h1>
    <div class="rule"></div>
    <p>${PROCESS_COUNT} 道本地工序 · 压缩 / PDF / 图片 / OCR / 知识库，全程不出设备</p>
    <div class="tags">
      <span class="tag">零上传</span>
      <span class="tag">离线内核</span>
      <span class="tag">五语界面</span>
      <span class="tag">免费开源</span>
      <span class="url">lf.yunlou.net.cn</span>
    </div>
  </div>
</body></html>`

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 })
  await page.setContent(html, { waitUntil: 'load' })
  await new Promise((r) => setTimeout(r, 250))
  const buf = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 1200, height: 630 } })
  await mkdir(dirname(OUT), { recursive: true })
  await writeFile(OUT, buf)
  console.log(`[og] 已生成 ${OUT}（${buf.length} bytes）`)
} finally {
  await browser.close()
}
