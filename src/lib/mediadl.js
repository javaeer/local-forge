// 媒体获取（纯前端，100% 浏览器内，零上传）。
//
// 定位：local-forge 已有「媒体转换 / 音视频进阶」（基于 ffmpeg.wasm），本模块补足
// 「把媒体拿到本地」的一环——从直链或用户自托管的桥接服务拉取音视频，并在需要时对
// 分片 / 多文件做本地合并（复用 media.js 的 ffmpeg 管线）。
//
// 隐私与设计取舍：
//   - 不内置任何第三方解析后端。平台解析（B站 / 抖音 / YouTube 等）天然需要服务端，
//     与 local-forge「零上传、无服务器」的初衷冲突；因此解析能力通过「可选桥接地址」
//     解耦——用户若自己跑了一个解析服务，把它填进桥接地址即可，默认留空走「直链模式」。
//   - 直链模式：用户直接粘贴已解析好的媒体 URL（单个或多个，每行一个，支持 .m3u8 分片清单）。
//   - 桥接模式：在直链 URL 前加一层用户自托管的反代 / CORS 代理，绕过浏览器的跨域限制。
//   - 桥接地址持久化在 localStorage，绝不外泄到任何第三方。
// media.js 顶部 `import { FFmpeg } from '@ffmpeg/ffmpeg'` 在 Node 下会直接抛
// "ffmpeg.wasm does not support nodejs"，若在此静态导入，本模块的纯函数
// （parseUrls / applyBridge / 桥接配置）就无法在 Node 单测里导入。
// 故延迟到真正需要内核时才加载——纯函数路径保持零依赖、可单测。
let mediaMod = null
async function loadMedia() {
  if (!mediaMod) mediaMod = await import('./media.js')
  return mediaMod
}

const BRIDGE_KEY = 'lf-md-bridge'

// ---------- 桥接地址（可选 CORS 代理 / 自托管解析服务）----------
export function getBridgeUrl() {
  try {
    return localStorage.getItem(BRIDGE_KEY) || ''
  } catch {
    return ''
  }
}
export function setBridgeUrl(url) {
  const v = (url || '').trim()
  try {
    if (v) localStorage.setItem(BRIDGE_KEY, v)
    else localStorage.removeItem(BRIDGE_KEY)
  } catch { /* 隐私模式等场景忽略 */ }
  return v
}
export function clearBridgeUrl() {
  try { localStorage.removeItem(BRIDGE_KEY) } catch { /* ignore */ }
}

// 把目标 URL 套到桥接地址上：若桥接含 {url} 占位符则替换，否则作为 ?url= 查询参数。
export function applyBridge(bridge, target) {
  const b = (bridge || '').trim()
  if (!b) return target
  if (b.includes('{url}')) return b.replace('{url}', encodeURIComponent(target))
  const sep = b.includes('?') ? '&' : '?'
  return `${b}${sep}url=${encodeURIComponent(target)}`
}

// ---------- 解析输入 ----------
// 把多行输入框拆成 URL 列表（去空、去首尾空白）。
export function parseUrls(text) {
  return (text || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
}

// ---------- 带进度的 Blob 拉取 ----------
// 优先用 ReadableStream 监听下载进度；不支持时退化为一次性 fetch（进度置为不确定）。
// viaBridge=true 时自动套桥接地址。
export async function fetchMediaBlob(url, { onProgress, viaBridge = false } = {}) {
  const finalUrl = viaBridge ? applyBridge(getBridgeUrl(), url) : url
  const res = await fetch(finalUrl)
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`)
  const total = Number(res.headers.get('content-length')) || 0
  const filename = deriveName(finalUrl, res)
  const reader = res.body && res.body.getReader ? res.body.getReader() : null
  if (!reader) {
    const blob = await res.blob()
    onProgress && onProgress(100)
    return { blob, size: blob.size || total, filename }
  }
  const chunks = []
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value)
      received += value.length
      if (total) onProgress && onProgress(Math.min(99, Math.round((received / total) * 100)))
    }
  }
  const blob = new Blob(chunks)
  onProgress && onProgress(100)
  return { blob, size: blob.size || received, filename }
}

function deriveName(url, res) {
  try {
    const u = new URL(url, location.href)
    const seg = u.pathname.split('/').filter(Boolean).pop()
    if (seg && /\.[a-z0-9]+$/i.test(seg)) return decodeURIComponent(seg)
  } catch { /* ignore */ }
  const cd = res && res.headers && res.headers.get('content-disposition')
  if (cd) {
    const m = cd.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)/i)
    if (m) return decodeURIComponent(m[1])
  }
  return 'media'
}

// ---------- m3u8 / HLS 清单解析与分片合并 ----------
export function isM3u8Url(url) {
  const s = String(url || '').trim()
  if (!s) return false
  try {
    return /\.m3u8$/i.test(new URL(s, 'https://x.invalid/').pathname)
  } catch {
    return /\.m3u8(\?|#|$)/i.test(s)
  }
}

// 解析 m3u8 文本：master（多码率）返回 variants；media 返回分片列表。
// 相对路径按 baseUrl 解析为绝对地址；识别 AES-128 等加密标记（暂不解密）。
export function parseM3u8(text, baseUrl = 'https://x.invalid/') {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (!lines.length || !lines[0].startsWith('#EXTM3U')) throw new Error('不是有效的 m3u8 清单（缺少 #EXTM3U）')
  const resolve = (u) => {
    try {
      return new URL(u, baseUrl).href
    } catch {
      return u
    }
  }
  const variants = []
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF:')) continue
    const attrs = lines[i].slice('#EXT-X-STREAM-INF:'.length)
    const next = lines.slice(i + 1).find((l) => !l.startsWith('#'))
    if (!next) continue
    const bw = /BANDWIDTH=(\d+)/i.exec(attrs)
    const res = /RESOLUTION=(\d+x\d+)/i.exec(attrs)
    variants.push({ url: resolve(next), bandwidth: bw ? Number(bw[1]) : 0, resolution: res ? res[1] : '' })
  }
  if (variants.length) return { type: 'master', variants }
  const segments = []
  let encrypted = false
  for (const line of lines) {
    if (line.startsWith('#EXT-X-KEY:')) {
      if (!/METHOD=NONE/i.test(line)) encrypted = true
      continue
    }
    if (line.startsWith('#')) continue
    segments.push(resolve(line))
  }
  if (!segments.length) throw new Error('m3u8 清单中没有分片')
  return { type: 'media', segments, encrypted }
}

// 拉取 m3u8 并按顺序合并分片为单个 .ts Blob（master 自动取最高码率）。
// 加密清单（#EXT-X-KEY 非 NONE）明确拒绝；合并后可交给「音视频进阶」转为 MP4。
export async function fetchHls(url, { onProgress, viaBridge = false, pick = 'best' } = {}) {
  const proxy = (u) => (viaBridge ? applyBridge(getBridgeUrl(), u) : u)
  const fetchText = async (u) => {
    const r = await fetch(proxy(u))
    if (!r.ok) throw new Error(`HTTP ${r.status} ${r.statusText}`)
    return r.text()
  }
  let playlist = parseM3u8(await fetchText(url), url)
  if (playlist.type === 'master') {
    const sorted = [...playlist.variants].sort((a, b) => b.bandwidth - a.bandwidth)
    const chosen = pick === 'lowest' ? sorted[sorted.length - 1] : sorted[0]
    playlist = parseM3u8(await fetchText(chosen.url), chosen.url)
    if (playlist.type !== 'media') throw new Error('m3u8 嵌套层级过深，暂不支持')
  }
  if (playlist.encrypted) throw new Error('该 m3u8 使用加密分片（#EXT-X-KEY），浏览器内暂不支持解密拉取')
  const chunks = []
  let total = 0
  for (let i = 0; i < playlist.segments.length; i++) {
    const r = await fetch(proxy(playlist.segments[i]))
    if (!r.ok) throw new Error(`分片 ${i + 1} 拉取失败：HTTP ${r.status}`)
    const buf = await r.arrayBuffer()
    chunks.push(buf)
    total += buf.byteLength
    if (onProgress) onProgress(Math.round(((i + 1) / playlist.segments.length) * 100))
  }
  let name = deriveName(url, null)
  if (!/\.m3u8$/i.test(name)) name = name.replace(/\.[^./]+$/, '') + '.m3u8'
  name = name.replace(/\.m3u8$/i, '.ts')
  const blob = new Blob(chunks, { type: 'video/mp2t' })
  return { blob, size: total, filename: name, segments: playlist.segments.length }
}

// ---------- 本地合并（复用 media.js 的 ffmpeg 管线）----------
// 把多个 Blob（同容器 / 同编码的分片或文件）用 ffmpeg concat 合并为一个。
// 返回合并后的 Blob；失败时抛出（message + stack 由调用方记录）。
export async function mergeParts(parts, outName = 'merged.mp4', outMime = 'video/mp4', { onProgress, onCore } = {}) {
  if (!parts || parts.length < 2) throw new Error('合并至少需要 2 个分片')
  const media = await loadMedia()
  if (onProgress) media.onProgress((p) => onProgress(p))
  if (onCore) media.setCoreLoadHook((s) => onCore(s))
  const names = []
  for (let i = 0; i < parts.length; i++) {
    const name = `mf_part${i}`
    const buf = new Uint8Array(await parts[i].arrayBuffer())
    await media.writeMediaFile(name, buf)
    names.push(name)
  }
  const listText = names.map((n) => `file '${n}'`).join('\n')
  await media.writeMediaFile('mf_list.txt', new TextEncoder().encode(listText))
  try {
    const [out] = await media.execMedia(
      ['-f', 'concat', '-safe', '0', '-i', 'mf_list.txt', '-c', 'copy', outName],
      [{ name: outName, mime: outMime }],
    )
    return out.blob
  } finally {
    await media.unlinkMediaFiles([...names, 'mf_list.txt'])
  }
}

// 预览内核是否已就绪（不触发下载，供视图判断能否合并）。
export async function ensureCore() {
  const media = await loadMedia()
  return media.ensureMediaCore()
}

// ---------- 自检（离线安全，不拉取 WASM / 不联网）----------
export async function selfTest() {
  const items = []
  const add = async (id, title, fn) => {
    try {
      const detail = await fn()
      items.push({ id, title, ok: true, detail })
    } catch (e) {
      items.push({ id, title, ok: false, error: { message: e.message, stack: e.stack } })
    }
  }
  await add('bridge-config', '桥接地址配置可读写', async () => {
    const before = getBridgeUrl()
    setBridgeUrl('https://example.test/bridge')
    const after = getBridgeUrl()
    setBridgeUrl(before)
    if (after !== 'https://example.test/bridge') throw new Error('localStorage 读写异常')
    return before ? `已配置：${before}` : '未配置（直链模式）'
  })
  await add('bridge-apply', '桥接地址拼接逻辑', async () => {
    const a = applyBridge('https://p.test/{url}', 'https://x.test/a.mp4')
    if (!a.includes(encodeURIComponent('https://x.test/a.mp4'))) throw new Error('占位符替换失败')
    const b = applyBridge('https://p.test', 'https://x.test/a.mp4')
    if (!b.startsWith('https://p.test?url=')) throw new Error('查询参数拼接失败')
    return '占位符 / 查询参数均正常'
  })
  await add('url-parse', '直链解析（多行 / 空行 / 空白）', async () => {
    const got = parseUrls('  https://a.test/1.ts \n\n\thttps://a.test/2.ts\r\nhttps://a.test/3.ts  ')
    if (got.length !== 3) throw new Error(`期望 3 条，实际 ${got.length}`)
    if (got[0] !== 'https://a.test/1.ts') throw new Error(`未去除首尾空白：${got[0]}`)
    if (parseUrls('').length !== 0) throw new Error('空输入应返回空数组')
    return '3 条直链解析正确'
  })
  await add('media-wiring', '合并管线已接线（懒加载，不预载内核）', async () => {
    if (typeof ensureCore !== 'function' || typeof mergeParts !== 'function') {
      throw new Error('mediadl 导出的合并接口缺失')
    }
    if (mediaMod) return '内核模块已加载'
    return '内核按需加载，当前未触发'
  })
  return { module: '媒体获取', items }
}
