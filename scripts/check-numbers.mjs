// 工序数字护栏：工序数只允许从 formats.js 的 PROCESS_COUNT 派生。
// 禁止在 i18n / SEO / 静态模板中手写「N 道工序」类数字，占位符必须存在。
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(join(root, p), 'utf8')
const { PROCESS_COUNT, TOOL_COUNT, TOOLS } = await import(join(root, 'src/lib/formats.js'))

const bad = []
if (!(PROCESS_COUNT > 0)) bad.push('PROCESS_COUNT 未导出或为 0')
if (PROCESS_COUNT !== TOOL_COUNT) bad.push(`PROCESS_COUNT(${PROCESS_COUNT}) ≠ TOOL_COUNT(${TOOL_COUNT})`)
const cards = TOOLS.reduce((n, g) => n + g.items.length, 0)
if (cards !== PROCESS_COUNT) bad.push(`卡片实际 ${cards} ≠ PROCESS_COUNT ${PROCESS_COUNT}`)

// 1) 动态文案包：禁止手写工序数字，且必须有 {n} 占位
const countRe = /\d+\s*(?:道工序|道本地工序|道本地|の工程|のローカル工程|개\s*공정|개\s*로컬\s*공정|local processes|processes|tools|herramientas|procesos)/
// i18n.pro.js 仅私有版存在，开源版按存在与否跳过
const dynRules = [
  ['src/lib/i18n.js', 5],
  ['src/lib/i18n.tasks.js', 5],
  ['src/lib/i18n.pro.js', 15],
  ['src/lib/i18n.pro-promo.js', 5],
]
const dynFiles = dynRules.map(([f]) => f).filter((f) => fs.existsSync(join(root, f)))
for (const [f, min] of dynRules) {
  if (!fs.existsSync(join(root, f))) continue
  const src = read(f)
  const hit = src.match(countRe)
  if (hit) bad.push(`${f} 残留手写数字：${hit[0]}`)
  const placeholders = (src.match(/\{n\}/g) || []).length
  if (placeholders < min) bad.push(`${f} 的 {n} 占位不足 ${min} 处（实 ${placeholders}）`)
}

// 2) 运行时 SEO：必须引用 PROCESS_COUNT，且无手写数字
const seo = read('src/lib/seo.js')
if (!/from '\.\/formats\.js'/.test(seo) || !/PROCESS_COUNT/.test(seo)) bad.push('seo.js 未引用 PROCESS_COUNT')
if ((seo.match(/\$\{PROCESS_COUNT\}/g) || []).length < 10) bad.push('seo.js 中 PROCESS_COUNT 插值不足 10 处')
const seoHit = seo.match(countRe)
if (seoHit) bad.push(`seo.js 残留手写数字：${seoHit[0]}`)

// 3) 构建期 SEO / llms：引用 PROCESS_COUNT
const gen = read('scripts/generate-seo.mjs')
if (!/PROCESS_COUNT/.test(gen)) bad.push('generate-seo.mjs 未引用 PROCESS_COUNT')
if (countRe.test(gen)) bad.push('generate-seo.mjs 残留手写数字：' + gen.match(countRe)[0])

// 4) 静态模板：只允许占位符 %PROCESS_COUNT%
for (const f of ['index.html', 'public/manifest.webmanifest']) {
  const src = read(f)
  if (countRe.test(src)) bad.push(`${f} 残留手写数字：${src.match(countRe)[0]}`)
  if (!src.includes('%PROCESS_COUNT%')) bad.push(`${f} 缺少 %PROCESS_COUNT% 占位`)
}

// 5) README：允许写数字，但必须等于 PROCESS_COUNT
const readme = read('README.md')
for (const m of readme.matchAll(/(\d+)\s*道工序/g)) {
  if (Number(m[1]) !== PROCESS_COUNT) bad.push(`README 工序数 ${m[1]} ≠ ${PROCESS_COUNT}`)
}

if (bad.length) {
  console.error('=== 工序数字护栏：失败 ===')
  for (const b of bad) console.error('✗ ' + b)
  process.exit(1)
}
console.log(`=== 工序数字护栏：通过 === PROCESS_COUNT=${PROCESS_COUNT} · 文案动态化 ${dynFiles.length} 包 · SEO/模板派生一致`)
