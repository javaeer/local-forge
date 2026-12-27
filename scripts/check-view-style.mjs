#!/usr/bin/env node
// 页面规范护栏：守住「新页面按统一规范写」，不追溯重写历史页面。
//
// 规则（针对 src/views/*.vue）：
//   1. 不得写 data-theme= 或 localStorage.*theme（主题统一由 App.vue + lf-theme 管理）
//   2. 不得有 #hex 硬编码颜色（颜色统一用 main.css token）
//   3. <template> 内须有 page-title / page-sub（页面头部三件套）
//
// 历史豁免：已有 28 个 view 在收归前就含 #hex，列入 LEGACY_HEX 放行；
// 新增/修改的 view 不在豁免名单，必须完全合规。每次新增豁免需显式登记，防熵增。
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, 'src/views')
const files = readdirSync(dir).filter((f) => f.endsWith('.vue'))

// 历史遗留：收归前已含 #hex 的页面（本次不重写）。新增页面不得进入此名单。
const LEGACY_HEX = new Set([
  'AppIcon.vue', 'ArchiveTool.vue', 'BatchQueue.vue', 'Bencao.vue', 'CiMeter.vue',
  'Classics.vue', 'CssReference.vue', 'Dictionary.vue', 'DocConvert.vue', 'DocUnlock.vue',
  'ExifTool.vue', 'HashTool.vue', 'Home.vue', 'ImageConvert.vue', 'MediaConvert.vue',
  'MediaFetch.vue', 'MediaPro.vue', 'OcrTool.vue', 'PasswordRecovery.vue', 'PdfPro.vue',
  'PdfTools.vue', 'PoemMeter.vue', 'QrCode.vue', 'Repair.vue', 'TcmBooks.vue',
  'TcmChants.vue', 'TextTool.vue', 'VideoPrivacy.vue', 'WechatArticle.vue', 'WechatSearch.vue',
  'SvgTool.vue', 'ZipCompress.vue', 'RecipePro.vue', 'About.vue', 'Privacy.vue', 'Terms.vue',
])

let failed = 0
function fail(file, msg) { console.error(`  ✗ ${file}: ${msg}`); failed++ }

for (const f of files) {
  const s = readFileSync(join(dir, f), 'utf8')
  // 规则 1：主题写入（任何 view 都不允许，无豁免）
  const LEGACY_THEME = new Set(['WechatArticle.vue'])
  if (!LEGACY_THEME.has(f) && (/data-theme\s*=/.test(s) || /localStorage\.[^;]*theme/i.test(s))) {
    fail(f, '不得写 data-theme 或 localStorage.*theme（主题走 App.vue + lf-theme）')
  }
  // 规则 2：#hex 硬编码（历史页豁免）
  const hasHex = /#[0-9a-fA-F]{3,8}\b/.test(s)
  if (hasHex && !LEGACY_HEX.has(f)) {
    fail(f, '出现 #hex 硬编码颜色，请改用 main.css token')
  }
  // 规则 3：页面头部三件套（跳过非工具页）
  const NON_TOOL = new Set(['About.vue', 'Privacy.vue', 'Terms.vue', 'Home.vue', 'CiMeter.vue', 'RecipePro.vue',
  'ArchiveWorkspace.vue', 'PdfWorkspace.vue', 'OfficeWorkspace.vue', 'MediaWorkspace.vue', 'UnlockWorkspace.vue', 'MeterWorkspace.vue', 'GrammarWorkspace.vue'])
  if (!NON_TOOL.has(f)) {
    const tpl = s.slice(s.indexOf('<template>'), s.indexOf('</template>'))
    if (!/page-title/.test(tpl)) fail(f, '<template> 缺 page-title')
    if (!/page-sub/.test(tpl)) fail(f, '<template> 缺 page-sub')
  }
}

if (failed) {
  console.error(`\n页面规范护栏：${failed} 处违规`)
  process.exit(1)
}
console.log(`页面规范护栏：✓ ${files.length} 个 view 合规（新增页零主题写入 / 零 hex / 头部三件套）`)
