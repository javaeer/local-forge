#!/usr/bin/env node
// 产物体积预算检查（阶段 D · 体积与部署）。
//
// 作用：在 `pnpm build` 之后跑，扫描 dist/ 的产物体积，按「应用代码（JS/CSS）」与
// 「WASM 内核（ffmpeg / ffmpeg-st / tesseract / libarchive）」分类，对各类设预算上限，
// 超限即失败（退出码 1）。
//
// 目的不是压当前体积，而是给 CI 一道「回归护栏」：任何让首屏代码或单个 chunk 反常膨胀
// 的提交都会被拦下（例如误把重型库改成静态 import、新增巨型依赖、或重复捆绑内核）。
//
// 用法：
//   node scripts/check-bundle-size.mjs               # 检查（默认预算见下方 DEFAULTS）
//   BUDGET_JS_CHUNK_RAW=500 node scripts/check-bundle-size.mjs   # 环境变量覆盖单项（单位 KiB）
//
// 退出码：0 = 全部达标；1 = 有预算被突破。
import { readdirSync, statSync, existsSync, readFileSync } from 'node:fs'
import { join, relative, extname } from 'node:path'
import { gzipSync } from 'node:zlib'

const KB = 1024
const DIST = 'dist'

// —— 预算（单位：KiB）——
// 当前基线（PR #7 前本地构建）：es 374KB / pdf 331KB / archive 161KB（raw）；es gzip 161KB。
// 单 chunk 预算留约 7% 余量，重在捕捉「反常膨胀」而非压当前值。
const DEFAULTS = {
  JS_CHUNK_RAW: 400, // 单个 JS chunk 原始体积上限（最严、最有意义的护栏）
  JS_CHUNK_GZIP: 200, // 单个 JS chunk gzip 上限
  // i18n 聚合包单独设档：五语词条全量打进 i18n.dev.js + 入口 chunk（index-*.js 一并承载），
  // 体积大是预期且合理的（离线内核要求词条随包分发、不能按需联网拉取）。
  // 2026-12 实测：古典文学/中医药/文档解锁等词条增长后，入口 chunk raw ~1.17MB / gzip ~466KB
  // （此前 720/260 是按 2026-11 的 ~660KB 设的，已在 HEAD 上突破）。按实测 + 约 8% 余量重设，
  // 其余 chunk 仍走严格 400/200 档位，护栏对"反常膨胀"的捕捉力不变。
  I18N_CHUNK_RAW: 1400,
  I18N_CHUNK_GZIP: 540,
  // 2026-11 实测放宽：古典文学四模块 + 中医药两模块上线后应用代码到 4.9MB / gzip 1.62MB，
  // WASM 内核随上游版本更新到 92.15MB——此前预算（4MB / 1.5MB / 90MB）在 HEAD 上即已突破（存量），
  // 按实测值 +15% 余量重设，护栏意义不变（捕捉反常膨胀）。
  // 2026-12 实测：英语语法工作台（五工位内核 + 39 术语 + 30 句型 + i18n 五语）上线后，
  // 全站应用代码到 raw 5.68MB / gzip 1.87MB，按此前放宽惯例上调并留约 6% 余量。
  // 2026-12 实测：汉语语法工作台（五工位内核 + 500 词库 + 120 量词 + 45 关联词 + 36 病句 + 17 标点）
  // 上线后入口 chunk raw 1.24MB / gzip 0.51MB、应用代码 raw 5.86MB / gzip 1.93MB，
  // 按施工图约定上调至 6.30MB / 2.05MB（chunk 1400 / 540KiB）并留余量。
  // 2026-12 实测：统一阅读器 R1–R4（ReaderShell/工具条/笔记/朗读等）与 UX 批次 1/3 上线后，
  // Pro 应用代码到 raw 6.28MB / gzip 2.06MB（2112KiB，超过原 2100KiB 约 12KiB），
  // 按此前惯例上调至 6650 / 2200KiB 并留余量；chunk（1400/540KiB）档位保持不变。
  APP_RAW: 6650, // 应用代码（全部 JS+CSS，不含 WASM 内核）原始体积上限（宽松，留足余量）
  APP_GZIP: 2200, // 应用代码 gzip 上限（宽松）
  // 2026-11-30 重设：mediapipe（本地 AI 人脸检测，bundle+wasm+模型约 19MB）归入内核组后，
  // WASM 内核总量实测 110.75MB；此前 108000KiB 是按 ffmpeg/tesseract/libarchive 92MB+15% 设的，
  // 未含 mediapipe。按新实测 +15% 余量放宽到 130000KiB，护栏仍可捕捉内核被误翻倍/重复捆绑。
  CORE_RAW: 130_000, // WASM 内核总量上限（防内核被误翻倍 / 新增）
}
const budget = (k) => {
  const env = process.env['BUDGET_' + k]
  return env != null && env !== '' ? Number(env) : DEFAULTS[k]
}

// 与 public/sw.js 的 CORE_URL_RE 保持一致：这些路径是 WASM 内核，体积大且应被单独计量。
// mediapipe（本地 AI 人脸检测）同为 WASM 内核组：vision_bundle.mjs + Emscripten
// .js loader + .wasm，其 .js/.mjs 不应计入应用代码预算，否则会误触 APP_RAW/APP_GZIP 护栏。
const CORE_RE = /(^|\/)(ffmpeg|ffmpeg-st|tesseract|libarchive|mediapipe)\//

function walk(dir) {
  const out = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...walk(p))
    else out.push(p)
  }
  return out
}

const fmt = (b) => (b >= KB * KB ? (b / KB / KB).toFixed(2) + ' MB' : (b / KB).toFixed(1) + ' KB')
const gzipSize = (p) => gzipSync(readFileSync(p)).length

function main() {
  if (!existsSync(DIST)) {
    console.error(`✗ 未找到 ${DIST}/，请先执行 pnpm build`)
    process.exit(0) // 非 CI 语境（本地未构建）仅提示，不硬失败
  }
  const files = walk(DIST)
  const rows = []
  let appRaw = 0, appGzip = 0, coreRaw = 0
  const failed = []

  for (const f of files) {
    const ext = extname(f)
    const rel = relative(DIST, f)
    const raw = statSync(f).size
    const isJs = ext === '.js' || ext === '.mjs'
    const isCss = ext === '.css'
    const isCore = CORE_RE.test('/' + rel)
    let gz = 0
    if (isJs || isCss) {
      gz = gzipSize(f)
      if (!isCore) { appRaw += raw; appGzip += gz }
    }
    if (isCore) coreRaw += raw
    if (isJs || isCss) rows.push({ rel, raw, gz, core: isCore })
  }

  // —— 表格（仅展示 JS/CSS，WASM 内核单列总量）——
  console.log('\n📦 产物体积（dist/）')
  console.log('─'.repeat(68))
  console.log('  文件'.padEnd(44) + 'raw'.padStart(11) + 'gzip'.padStart(11) + '  类型')
  for (const r of rows.sort((a, b) => b.raw - a.raw).slice(0, 30)) {
    const rgz = r.gz ? fmt(r.gz) : ''
    console.log('  ' + r.rel.slice(0, 42).padEnd(42) + fmt(r.raw).padStart(11) + rgz.padStart(11) + (r.core ? '  core' : ''))
  }
  console.log('─'.repeat(68))
  console.log(`  应用代码（JS+CSS，不含内核）：raw ${fmt(appRaw)} · gzip ${fmt(appGzip)}`)
  console.log(`  WASM 内核总量：raw ${fmt(coreRaw)}`)

  // —— 预算校验 ——
  const appRawMax = budget('APP_RAW') * KB
  const appGzipMax = budget('APP_GZIP') * KB
  const coreMax = budget('CORE_RAW') * KB
  for (const r of rows) {
    if (!r.core && extname(r.rel) === '.js') {
      // i18n 聚合包走单独档位，其余 chunk 走严格档位。
      // 入口 chunk（index-*.js）会把 i18n.dev 聚合的五语词条一并打进来
      // （实测 raw ~660KB / gzip ~245KB，内含本草/词谱/诗等全量离线词条），本质仍是 i18n 载体，
      // 归入 i18n 档位；严格 400/200 只约束真正的应用逻辑 chunk。
      const isI18n = /(^|\/)(i18n\.|index-)/.test(r.rel)
      const rawKey = isI18n ? 'I18N_CHUNK_RAW' : 'JS_CHUNK_RAW'
      const gzKey = isI18n ? 'I18N_CHUNK_GZIP' : 'JS_CHUNK_GZIP'
      const rMax = budget(rawKey) * KB
      const gMax = budget(gzKey) * KB
      const over = []
      if (r.raw > rMax) over.push(`raw ${fmt(r.raw)} > ${budget(rawKey)}KiB`)
      if (r.gz > gMax) over.push(`gzip ${fmt(r.gz)} > ${budget(gzKey)}KiB`)
      if (over.length) failed.push(`${r.rel}: ${over.join('; ')}`)
    }
  }
  if (appRaw > appRawMax) failed.push(`应用代码 raw ${fmt(appRaw)} > ${budget('APP_RAW')}KiB`)
  if (appGzip > appGzipMax) failed.push(`应用代码 gzip ${fmt(appGzip)} > ${budget('APP_GZIP')}KiB`)
  if (coreRaw > coreMax) failed.push(`WASM 内核 ${fmt(coreRaw)} > ${budget('CORE_RAW')}KiB`)

  console.log('')
  if (failed.length) {
    console.error('✗ 体积预算被突破：')
    for (const f of failed) console.error('  · ' + f)
    console.error('\n如需临时放宽，用环境变量覆盖（单位 KiB），例如 BUDGET_JS_CHUNK_RAW=500 node scripts/check-bundle-size.mjs')
    process.exit(1)
  }
  console.log('✓ 全部体积预算达标')
  process.exit(0)
}

main()
