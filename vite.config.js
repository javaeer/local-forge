import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 跨源隔离头：ffmpeg.wasm 多线程内核（SharedArrayBuffer）与 libarchive.js WASM 的前提。
// 用 Vite 内置 headers 配置，dev / preview 均可靠生效。
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp'
}

// 工序数单一来源：index.html 与 manifest 里的 %PROCESS_COUNT% 由 formats.js 派生，
// 禁止在静态模板里手写数字（改卡片数自动同步，避免 56/57/58 三套口径漂移）。
let processCount = 0
const processCountPlugin = () => ({
  name: 'lf-process-count',
  async configResolved() {
    try {
      const mod = await import('./src/lib/formats.js')
      processCount = mod.PROCESS_COUNT
    } catch { processCount = 0 }
  },
  transformIndexHtml(html) {
    return html.replaceAll('%PROCESS_COUNT%', String(processCount))
  },
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (!req.url || !req.url.startsWith('/manifest.webmanifest')) return next()
      try {
        const f = path.resolve(server.config.publicDir, 'manifest.webmanifest')
        const body = fs.readFileSync(f, 'utf8').replaceAll('%PROCESS_COUNT%', String(processCount))
        res.setHeader('Content-Type', 'application/manifest+json')
        res.end(body)
      } catch { next() }
    })
  },
  closeBundle() {
    try {
      const f = path.resolve(process.cwd(), 'dist/manifest.webmanifest')
      const body = fs.readFileSync(f, 'utf8').replaceAll('%PROCESS_COUNT%', String(processCount))
      fs.writeFileSync(f, body)
    } catch { /* 非构建场景忽略 */ }
  },
})

// 首次离线可用：把构建产出的全部 JS/CSS chunk 清单写入 dist/sw-shell.json，
// 供 public/sw.js 在 install 阶段预缓存。文件名带内容 hash，天然形成版本签名，
// 避免「未打开过的工具页断网后无法加载 chunk」的假离线就绪。
const swShellManifestPlugin = () => ({
  name: 'lf-sw-shell-manifest',
  closeBundle() {
    try {
      const assetsDir = path.resolve(process.cwd(), 'dist/assets')
      const files = fs.readdirSync(assetsDir)
        .filter((f) => /\.(js|css)$/.test(f) && !/\.map$/.test(f))
        .sort()
        .map((f) => `/assets/${f}`)
      fs.writeFileSync(path.resolve(process.cwd(), 'dist/sw-shell.json'), JSON.stringify(files))
    } catch { /* 非构建场景忽略 */ }
  },
})

export default defineConfig({
  plugins: [vue(), processCountPlugin(), swShellManifestPlugin()],
  worker: { format: 'es' },
  // libarchive.js 自带 .wasm，避免被预打包破坏相对路径
  optimizeDeps: { exclude: ['libarchive.js'] },
  build: {
    target: 'esnext',
    // 入口 chunk 同步承载五语离线 i18n 聚合包（离线场景不能按需联网拉词条），
    // 实测 raw ≈ 1.17–1.23MB，Vite 默认 500kB 阈值会恒定误报。
    // 体积护栏以 scripts/check-bundle-size.mjs 为准（入口/i18n 档 1260KiB·500KiB gzip，
    // 其余 chunk 仍为 400/200），这里仅按同一实测基线放宽告警阈值，避免噪音淹没真回归。
    chunkSizeWarningLimit: 1300,
  },
  server: { headers: isolationHeaders },
  preview: { headers: isolationHeaders }
})
