import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 跨源隔离头：ffmpeg.wasm 多线程内核（SharedArrayBuffer）与 libarchive.js WASM 的前提。
// 用 Vite 内置 headers 配置，dev / preview 均可靠生效。
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp'
}

export default defineConfig({
  plugins: [vue()],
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
