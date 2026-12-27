// 对比度护栏：从 src/styles/main.css 解析双主题令牌，按 WCAG 2.1 计算对比度。
// 断言：正文/辅助文字 ≥4.5（正文 ≥7），主按钮文字压渐变每一段 ≥4.5，页标题渐变端点 ≥4.5。
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const css = fs.readFileSync(join(root, 'src/styles/main.css'), 'utf8')

function block(start) {
  const i = css.indexOf(start)
  if (i < 0) throw new Error('未找到样式块: ' + start)
  const open = css.indexOf('{', i)
  let depth = 0
  for (let j = open; j < css.length; j++) {
    if (css[j] === '{') depth++
    else if (css[j] === '}') { depth--; if (depth === 0) return css.slice(open + 1, j) }
  }
  throw new Error('样式块未闭合: ' + start)
}
const darkBlock = block(':root {')
const lightBlock = block(':root[data-theme="light"] {')

function token(src, name) {
  const m = src.match(new RegExp('--' + name + ':\\s*([^;]+);'))
  return m ? m[1].trim() : ''
}
const hexOf = (s) => (s.match(/#[0-9a-fA-F]{3,8}/g) || []).map((x) => x.toLowerCase())
const lum = (h) => {
  const c = h.replace('#', '').match(/../g).map((x) => parseInt(x, 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

const problems = []
function expect(label, fg, bg, min) {
  if (!fg || !bg || !fg.startsWith('#') || !bg.startsWith('#')) { problems.push(`${label}: 令牌不是十六进制色值 (${fg} / ${bg})`); return }
  const r = ratio(fg, bg)
  if (r < min) problems.push(`${label}: ${fg} on ${bg} = ${r.toFixed(2)} < ${min}`)
}

const report = []
for (const [name, src] of [['dark', darkBlock], ['light', lightBlock]]) {
  const t = {}
  for (const k of ['bg', 'txt', 'muted', 'faint', 'accent', 'accent-ink', 'accent-2', 'warn', 'danger', 'on-accent']) t[k] = token(src, k)
  for (const k of ['txt', 'muted', 'faint', 'accent', 'accent-ink', 'accent-2', 'warn', 'danger']) {
    expect(`${name}.${k}`, t[k], t.bg, k === 'txt' ? 7 : 4.5)
  }
  // 绿色（下载/完成态）按钮同样要求 ≥4.5，浅色下白字压橙渐变只有 3.1:1
  for (const [name2, fgKey, bgKey] of [['green', 'ok-fg', 'ok-bg']]) {
    expect(`${name}.${name2}`, token(src, fgKey), token(src, bgKey), 4.5)
  }

  const grad = hexOf(token(src, 'grad'))
  const titleGrad = hexOf(token(src, 'title-grad'))
  if (!grad.length) problems.push(`${name}.--grad 解析不到色值`)
  if (!titleGrad.length) problems.push(`${name}.--title-grad 解析不到色值`)
  for (const g of grad) expect(`${name}.on-accent 压 grad(${g})`, t['on-accent'], g, 4.5)
  for (const g of titleGrad) expect(`${name}.title-grad(${g})`, g, t.bg, 4.5)
  report.push(`${name}: txt ${ratio(t.txt, t.bg).toFixed(1)} · muted ${ratio(t.muted, t.bg).toFixed(1)} · faint ${ratio(t.faint, t.bg).toFixed(1)} · accent ${ratio(t.accent, t.bg).toFixed(1)} · grad 最低 ${Math.min(...grad.map((g) => ratio(t['on-accent'], g))).toFixed(1)}`)
}

if (problems.length) {
  console.error('=== 对比度护栏：失败 ===')
  for (const p of problems) console.error('✗ ' + p)
  process.exit(1)
}
console.log('=== 对比度护栏：通过 ===')
for (const r of report) console.log('✓ ' + r)
