// 第三方披露护栏（G2）：package.json 依赖 ↔ THIRD_PARTY_NOTICES.md ↔ public/ 内核目录三方一致。
// 新增依赖漏披露、删除依赖留僵尸条目、内核目录未披露许可，都会在此处变红。
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(join(root, p), 'utf8')
const exists = (p) => fs.existsSync(join(root, p))

const pkg = JSON.parse(read('package.json'))
const deps = Object.keys(pkg.dependencies || {})
const notices = read('THIRD_PARTY_NOTICES.md')

const problems = []
const ok = (label, cond, detail = '') => {
  if (!cond) problems.push(`${label}${detail ? ' — ' + detail : ''}`)
}

// 1) 每个运行时依赖都必须在 NOTICES 里被点名
for (const d of deps) {
  ok(`依赖 ${d} 已在 THIRD_PARTY_NOTICES.md 披露`, notices.includes('`' + d + '`'))
}

// 2) 反向：NOTICES 里点名的包不得是幽灵条目（不在 deps，也不在随包内核白名单）
const KERNEL_ONLY = new Set([
  '@ffmpeg/core', '@ffmpeg/core-mt', '@mediapipe/tasks-vision', '@jspawn/qpdf-wasm', 'qpdf',
])
const named = new Set()
for (const m of notices.matchAll(/\|\s*`([^`]+)`/g)) {
  for (const piece of m[1].split(/\s+/)) {
    if (/^[a-z0-9@][a-z0-9@._/-]*$/i.test(piece) && (piece.startsWith('@') || /\.(js|com)$/.test(piece) || /^[a-z-]+$/.test(piece))) {
      named.add(piece)
    }
  }
}
for (const n of named) {
  if (KERNEL_ONLY.has(n)) continue
  const inDeps = deps.includes(n) || deps.some((d) => n === d + '.js' || d === n.replace(/\.js$/, ''))
  // 目录/路径类条目（如 public/qpdf/）跳过
  if (n.includes('/')) continue
  ok(`NOTICES 条目 ${n} 对应真实依赖或白名单`, inDeps, '既不在 package.json dependencies，也不在白名单')
}

// 3) public/ 下随包内核目录必须在 NOTICES 署明
const kernelDirs = ['ffmpeg', 'ffmpeg-st', 'tesseract', 'pdfjs', 'libarchive', 'qpdf', 'mediapipe']
let checkedKernels = 0
for (const dir of kernelDirs) {
  if (!exists(`public/${dir}`)) continue
  checkedKernels += 1
  ok(`内核目录 public/${dir}/ 已在 NOTICES 披露`, notices.includes(`public/${dir}/`))
}

// 4) 许可全文链接仍在（防止误删）
for (const link of ['MIT', 'Apache-2.0', 'GPL-2.0-or-later']) {
  ok(`NOTICES 保留 ${link} 许可链接`, notices.includes(link))
}

if (problems.length) {
  console.error('=== 第三方披露护栏：失败 ===')
  for (const p of problems) console.error('✗ ' + p)
  process.exit(1)
}
console.log(`=== 第三方披露护栏：通过 === ${deps.length} 个依赖 + ${checkedKernels} 个随包内核全部披露`)
