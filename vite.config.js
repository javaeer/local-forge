import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { shellSignature } from './src/lib/sw-signature.js'

// 跨源隔离头：ffmpeg.wasm 多线程内核（SharedArrayBuffer）与 libarchive.js WASM 的前提。
// 用 Vite 内置 headers 配置，dev / preview 均可靠生效。
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  // 与 public/_headers、vercel.json、netlify.toml、docker/nginx.conf 完全一致；
  // preview 也下发同一策略，e2e 验证的就是线上真 CSP（而非无 CSP 环境）。
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self' https: blob:; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; manifest-src 'self'",
  'X-Content-Type-Options': 'nosniff'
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
// 并计算全清单内容签名注入 dist/sw.js 的 BUILD_SIG。
// 作用有三：① 文件名带内容 hash，签名随任意 chunk 变化，壳缓存自动轮换；
// ② dist/sw.js 内容随构建变化，浏览器自动触发 SW 安装；
// ③ SW 空闲重启后模块变量重置，仍可由常量签名定位到正确的壳/资源缓存。
const swShellManifestPlugin = () => ({
  name: 'lf-sw-shell-manifest',
  closeBundle() {
    try {
      const assetsDir = path.resolve(process.cwd(), 'dist/assets')
      const files = fs.readdirSync(assetsDir)
        .filter((f) => /\.(js|css)$/.test(f) && !/\.map$/.test(f))
        .sort()
        .map((f) => `/assets/${f}`)
      // 首帧主题脚本外置为 public/theme-boot.js：一并进壳缓存清单，离线首帧不闪主题
      if (fs.existsSync(path.resolve(process.cwd(), 'dist/theme-boot.js'))) files.push('/theme-boot.js')
      fs.writeFileSync(path.resolve(process.cwd(), 'dist/sw-shell.json'), JSON.stringify(files))
      const swPath = path.resolve(process.cwd(), 'dist/sw.js')
      if (fs.existsSync(swPath)) {
        const placeholder = "const BUILD_SIG = 'LF_BUILD_SIG_PENDING'"
        const src = fs.readFileSync(swPath, 'utf8')
        if (!src.includes(placeholder)) throw new Error('dist/sw.js 缺少 BUILD_SIG 占位符')
        fs.writeFileSync(swPath, src.replace(placeholder, `const BUILD_SIG = '${shellSignature(files)}'`))
      }
    } catch (e) { console.warn('[lf-sw-shell-manifest]', e) }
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
