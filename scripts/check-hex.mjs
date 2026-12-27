// 硬编码颜色护栏：旧文件只减不增，新文件必须为零。
// 基线见 scripts/hex-baseline.json（node scripts/check-hex.mjs --update 重建）。
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const baselineFile = join(root, 'scripts/hex-baseline.json')
const SCAN_DIRS = ['src/views', 'src/components', 'src/styles']
const SCAN_TOP = ['src/App.vue']

function walk(dir) {
  const out = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...walk(p))
    else if (e.name.endsWith('.vue') || e.name.endsWith('.css')) out.push(p)
  }
  return out
}
const files = [...SCAN_TOP.map((f) => join(root, f)), ...SCAN_DIRS.flatMap((d) => walk(join(root, d)))]
const counts = {}
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8')
  const n = (src.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length
  if (n) counts[relative(root, f)] = n
}

if (process.argv.includes('--update')) {
  fs.writeFileSync(baselineFile, JSON.stringify(counts, null, 2) + '\n')
  console.log(`已写入基线：${Object.keys(counts).length} 个文件 / ${Object.values(counts).reduce((a, b) => a + b, 0)} 处`)
  process.exit(0)
}

let baseline = {}
try { baseline = JSON.parse(fs.readFileSync(baselineFile, 'utf8')) } catch { baseline = {} }
const bad = []
const improved = []
for (const [f, n] of Object.entries(counts)) {
  if (!(f in baseline)) bad.push(`新增硬编码色：${f} (${n} 处)`)
  else if (n > baseline[f]) bad.push(`硬编码色增加：${f} ${baseline[f]} → ${n}`)
  else if (n < baseline[f]) improved.push(`${f} ${baseline[f]}→${n}`)
}
const total = Object.values(counts).reduce((a, b) => a + b, 0)
const baseTotal = Object.values(baseline).reduce((a, b) => a + b, 0)
if (bad.length) {
  console.error('=== 硬编码色护栏：失败 ===')
  for (const b of bad) console.error('✗ ' + b)
  process.exit(1)
}
console.log(`=== 硬编码色护栏：通过 === 当前 ${total} 处（基线 ${baseTotal}）· 文件 ${Object.keys(counts).length}` + (improved.length ? ` · 已减少：${improved.slice(0, 4).join(', ')}` : ''))
