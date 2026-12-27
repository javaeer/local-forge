// CSP 一致性 + 内联脚本护栏（G1）：
//   1) 三份部署头（public/_headers、vercel.json、netlify.toml）、vite preview 与 nginx
//      （若存在 docker/nginx.conf）必须携带完全相同的 CSP 文案（防止只改一处线上失配）；
//   2) dist/index.html（构建后）不得含可执行内联 <script>（JSON-LD 数据块除外），
//      否则 script-src 'self' 会在线上直接打死它（主题首帧 / SW 注册）。
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(join(root, p), 'utf8')
const exists = (p) => fs.existsSync(join(root, p))

const problems = []
const ok = (label, cond, detail = '') => {
  if (!cond) problems.push(`${label}${detail ? ' — ' + detail : ''}`)
}

// 从各配置提取 CSP 值
function extractFromHeaders(s) {
  const m = s.match(/Content-Security-Policy:\s*(.+)/)
  return m ? m[1].trim() : ''
}
function extractFromVercel(s) {
  try {
    const d = JSON.parse(s)
    for (const rule of d.headers || []) {
      for (const h of rule.headers || []) {
        if (String(h.key).toLowerCase() === 'content-security-policy') return String(h.value).trim()
      }
    }
  } catch { /* ignore */ }
  return ''
}
function extractFromNetlify(s) {
  const m = s.match(/Content-Security-Policy\s*=\s*"([^"]+)"/)
  return m ? m[1].trim() : ''
}
function extractFromVite(s) {
  const m = s.match(/'Content-Security-Policy':\s*"([^"]+)"/)
  return m ? m[1].trim() : ''
}
function extractFromNginx(s) {
  const m = s.match(/add_header\s+Content-Security-Policy\s+"([^"]+)"\s+always;/)
  return m ? m[1].trim() : ''
}

const headerSrc = read('public/_headers')
const csp = extractFromHeaders(headerSrc)
ok('public/_headers 定义了 CSP', csp.length > 0)
for (const directive of [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", 'worker-src', "style-src 'self' 'unsafe-inline'",
  'img-src', 'media-src', 'connect-src', "frame-ancestors 'none'", "base-uri 'self'", "object-src 'none'", 'manifest-src',
]) {
  ok(`CSP 必含指令：${directive}`, csp.includes(directive))
}

const configs = [
  ['vercel.json', extractFromVercel(read('vercel.json'))],
  ['netlify.toml', extractFromNetlify(read('netlify.toml'))],
  ['vite.config.js', extractFromVite(read('vite.config.js'))],
]
if (exists('docker/nginx.conf')) configs.push(['docker/nginx.conf', extractFromNginx(read('docker/nginx.conf'))])
for (const [name, val] of configs) {
  ok(`${name} 的 CSP 与 _headers 完全一致`, val === csp, val ? '不一致' : '缺少 CSP')
}
ok('CSP script-src 含 blob:（@ffmpeg/ffmpeg 以 blob URL 动态 import 核心模块）', /script-src[^;]*\bblob:/.test(csp))
ok('部署头仍保留 COOP/COEP（SharedArrayBuffer 前提）',
  headerSrc.includes('Cross-Origin-Opener-Policy: same-origin') && headerSrc.includes('Cross-Origin-Embedder-Policy: require-corp'))
ok('vite.config.js 仍保留 COOP/COEP（preview 与 dev）',
  /'Cross-Origin-Opener-Policy':\s*'same-origin'/.test(read('vite.config.js')) &&
  /'Cross-Origin-Embedder-Policy':\s*'require-corp'/.test(read('vite.config.js')))

// 源模板：index.html 不得再有可执行内联脚本；主题脚本已外置、SW 注册已进 main.js
const indexHtml = read('index.html')
ok('index.html 引用外置首帧主题脚本 /theme-boot.js', /<script\s+src="\/theme-boot\.js"><\/script>/.test(indexHtml))
ok('public/theme-boot.js 存在', exists('public/theme-boot.js'))
ok('index.html 不再内联 SW 注册', !/serviceWorker\.register/.test(indexHtml))
ok('main.js 承接 SW 注册', /serviceWorker\.register\('\/sw\.js'\)/.test(read('src/main.js')))

// 构建产物：dist/index.html 可执行内联脚本数必须为 0（JSON-LD 不受 script-src 约束）
if (exists('dist/index.html')) {
  const dist = read('dist/index.html')
  let inline = 0
  const scripts = dist.match(/<script\b[^>]*>[\s\S]*?<\/script>/g) || []
  for (const tag of scripts) {
    const open = tag.slice(0, tag.indexOf('>') + 1)
    if (/\bsrc=/.test(open)) continue
    if (/type="application\/ld\+json"/.test(open)) continue
    inline += 1
  }
  ok('dist/index.html 无可执行内联脚本（CSP script-src 放行前提）', inline === 0, `发现 ${inline} 个`)
  ok('dist/theme-boot.js 已随构建产出', exists('dist/theme-boot.js'))
}

// 源码：CSP 无 unsafe-eval，`new Function` / `eval(` 在模块求值或调用时直接抛 EvalError
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const full = join(dir, d.name)
  if (d.isDirectory()) return walk(full)
  return /\.(js|mjs|vue)$/.test(d.name) ? [full] : []
})
for (const file of walk(join(root, 'src'))) {
  const text = fs.readFileSync(file, 'utf8')
  const rel = file.slice(root.length + 1)
  ok(`禁止 new Function（CSP 无 unsafe-eval）：${rel}`, !/\bnew Function\s*\(/.test(text))
  ok(`禁止直接 eval（CSP 无 unsafe-eval）：${rel}`, !/(^|[^.\w$])eval\s*\(/.test(text))
}

if (problems.length) {
  console.error('=== CSP / 内联脚本护栏：失败 ===')
  for (const p of problems) console.error('✗ ' + p)
  process.exit(1)
}
console.log(`=== CSP / 内联脚本护栏：通过 === ${configs.length + 1} 处配置同源 · dist 可执行内联脚本 0`)
