// IndexNow 推送脚本（F2）：把 sitemap 里的 URL 提交给 IndexNow（Bing / Yandex / Seznam 等）。
// 注意：百度不支持 IndexNow，百度收录请走站长平台 sitemap 提交。
// 默认 dry-run（只读 dist/sitemap.xml 打印统计，不联网）；加 --submit 才真正 POST。
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const submit = args.includes('--submit')
const origin = (process.env.SITE_ORIGIN || 'https://lf.yunlou.net.cn').replace(/\/$/, '')

const sitemapPath = join(root, 'dist/sitemap.xml')
if (!fs.existsSync(sitemapPath)) {
  console.error('✗ 缺少 dist/sitemap.xml，请先执行 pnpm build')
  process.exit(1)
}
const xml = fs.readFileSync(sitemapPath, 'utf8')
const urls = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].trim())
if (!urls.length) {
  console.error('✗ sitemap 中没有 <loc> 条目')
  process.exit(1)
}

// Key 文件：public/<32位hex>.txt（内容即 key 本身，公开文件，不是密钥）
const keyFiles = fs.readdirSync(join(root, 'public')).filter((f) => /^[0-9a-f]{32}\.txt$/.test(f))
if (keyFiles.length !== 1) {
  console.error(`✗ public/ 下应有且仅有 1 个 32 位 hex 的 IndexNow key 文件，实际 ${keyFiles.length} 个`)
  process.exit(1)
}
const key = keyFiles[0].replace(/\.txt$/, '')
const keyContent = fs.readFileSync(join(root, 'public', keyFiles[0]), 'utf8').trim()
if (keyContent !== key) {
  console.error('✗ key 文件内容与文件名不一致')
  process.exit(1)
}

const urls_origin = urls.filter((u) => u.startsWith(origin + '/') || u === origin + '/')
if (!urls_origin.length) {
  console.error(`✗ sitemap 中没有以 ${origin} 开头的 URL（SITE_ORIGIN 设置是否正确？）`)
  process.exit(1)
}

console.log(`IndexNow ${submit ? '提交' : 'dry-run'}：${urls_origin.length} 条 URL（sitemap 共 ${urls.length} 条）`)
console.log(`  host: ${origin}`)
console.log(`  key location: ${origin}/${key}.txt`)
console.log(`  样例: ${urls_origin.slice(0, 3).join(' , ')}`)

if (!submit) {
  console.log('（未联网。加 --submit 才真正推送到 https://api.indexnow.org/index.php）')
  process.exit(0)
}

const payload = {
  host: new URL(origin).host,
  key,
  keyLocation: `${origin}/${key}.txt`,
  urlList: urls_origin,
}
const res = await fetch('https://api.indexnow.org/index.php', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify(payload),
}).catch((e) => { console.error('✗ 网络请求失败：' + (e.message || e)); process.exit(1) })
const body = await res.text().catch(() => '')
console.log(`HTTP ${res.status} ${res.statusText}${body ? ' · ' + body.slice(0, 200) : ''}`)
if (res.status !== 200 && res.status !== 202) {
  console.error('✗ IndexNow 返回非 200/202（站点需已上线且 key 文件可访问）')
  process.exit(1)
}
console.log('✓ 已提交')
