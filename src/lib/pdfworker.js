// pdf.js worker 的统一解析器：本地打包优先，失败时回退 CDN。
//
// 为什么需要这一层：
//   Vite 的 `?url` 导入会把 pdf.worker.min.mjs 作为静态资源打包，workerSrc 指向本地文件。
//   但在**有单文件大小上限的免费主机**（如 InfinityFree：JS/其他文件 10MB、.js 后缀 1MB）上，
//   .mjs 文件常被服务器以 `application/octet-stream` 提供（MIME 未登记），而 pdf.js 用
//   动态 `import()` 加载此类 ESM worker 时，浏览器要求合法 JS MIME，否则直接报
//   "Failed to fetch dynamically imported module"。
//
//   策略（按优先级）：
//   1) 稳定路径 /pdfjs/pdf.worker.min.mjs —— HEAD 探测可达且 MIME 合法 → 直接用（离线可用）。
//      若可达但 MIME 不对（octet-stream），GET 内容后用 Blob URL 包装成 text/javascript，
//      仍是本地文件、离线可用，且满足浏览器对 ESM 的 MIME 要求。
//   2) Vite 带 hash 的本地资源 —— 同样处理。
//   3) 上述本地途径都失败 → 回退到与安装版本严格一致的 jsDelivr CDN worker。
import * as pdfjs from 'pdfjs-dist'
import localWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// 稳定路径的本地 worker：fetch-wasm.mjs 会把 node_modules 里的 worker 复制到 /pdfjs/。
// 该路径不带构建 hash，可被 public/sw.js 的 'pdf' 内核组预缓存（真·离线）。
const STABLE_WORKER = '/pdfjs/pdf.worker.min.mjs'

// 从 pdfjs-dist 自身版本推导 CDN 地址，避免版本漂移导致 worker 与主库不匹配。
const PDFJS_VERSION = pdfjs.version || '4.10.38'
const CDN_WORKER = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.mjs`

// 浏览器把 ESM worker 当作 module 动态 import，只接受合法 JS MIME。
const JS_MIME_RE = /^(text|application)\/(java|ecma)script\b/i
function isJsMime(ct) {
  return JS_MIME_RE.test((ct || '').split(';')[0].trim())
}

let applied = null
let blobUrl = null

// 探测本地 worker 是否真实可达。返回 { ok, mimeOk }：
//   ok     —— 文件存在且不是 SPA 回退页 / 兜底小文件；
//   mimeOk —— content-type 是否为合法 JS MIME。
async function probeWorker(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' })
    if (!res.ok) return { ok: false, mimeOk: false }
    const ct = res.headers.get('content-type') || ''
    const len = Number(res.headers.get('content-length') || 0)
    // 被 SPA 回退成 HTML → 不可用
    if (ct.toLowerCase().includes('text/html')) return { ok: false, mimeOk: false }
    // 兜底页通常很小；正常 worker 体积在 1MB 量级
    if (len && len < 10240) return { ok: false, mimeOk: false }
    return { ok: true, mimeOk: isJsMime(ct) }
  } catch {
    return { ok: false, mimeOk: false }
  }
}

// 文件在但 MIME 不对（如 octet-stream）时：GET 原文，用 Blob URL 包装成 text/javascript。
// 这样既不依赖外网（离线可用），又满足浏览器对动态 import 的 MIME 校验。
async function wrapAsBlob(url) {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const text = await res.text()
    if (!text || text.length < 10240) return null
    if (blobUrl) URL.revokeObjectURL(blobUrl)
    blobUrl = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }))
    return blobUrl
  } catch {
    return null
  }
}

/**
 * 为 pdf.js 配置 workerSrc，返回实际采用的来源标签。
 * 幂等：同一页面重复调用只探测一次。
 */
export async function ensurePdfWorker() {
  if (applied) return applied
  for (const url of [STABLE_WORKER, localWorkerUrl]) {
    const p = await probeWorker(url)
    if (!p.ok) continue
    if (p.mimeOk) {
      pdfjs.GlobalWorkerOptions.workerSrc = url
      applied = 'local'
    } else {
      // 文件可达但 MIME 不对 → 用 Blob URL 包装成本地合法 JS
      const wrapped = await wrapAsBlob(url)
      if (wrapped) {
        pdfjs.GlobalWorkerOptions.workerSrc = wrapped
        applied = 'local'
      } else {
        continue
      }
    }
    return applied
  }
  pdfjs.GlobalWorkerOptions.workerSrc = CDN_WORKER
  applied = 'cdn'
  return applied
}

export function pdfWorkerSourceLabel() {
  return applied === 'cdn' ? 'CDN worker' : applied === 'local' ? '本地 worker' : ''
}

export { pdfjs }
