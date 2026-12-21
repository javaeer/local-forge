// 卡片唯一性护栏：首页每张工序卡的去向必须唯一，且数量等于宣称工序数。
// 曾经 /archive?mode=extract 出现 4 次、/zip-extract 出现 2 次，导致「58 道」名不副实。
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { TOOLS, PROCESS_COUNT } = await import(join(root, 'src/lib/formats.js'))

const seen = new Map()
const dup = []
for (const g of TOOLS) {
  for (const it of g.items) {
    const n = (seen.get(it.to) || 0) + 1
    seen.set(it.to, n)
    if (n === 2) dup.push(it.to)
  }
}
const total = TOOLS.reduce((n, g) => n + g.items.length, 0)
const bad = []
if (dup.length) bad.push('重复去向：' + dup.join(', '))
if (seen.size !== total) bad.push(`唯一去向 ${seen.size} ≠ 卡片总数 ${total}`)
if (total !== PROCESS_COUNT) bad.push(`卡片总数 ${total} ≠ PROCESS_COUNT ${PROCESS_COUNT}`)

if (bad.length) {
  console.error('=== 卡片唯一性护栏：失败 ===')
  for (const b of bad) console.error('✗ ' + b)
  process.exit(1)
}
console.log(`=== 卡片唯一性护栏：通过 === ${total} 张卡 / ${seen.size} 个唯一去向`)
