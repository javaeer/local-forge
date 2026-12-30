// SEO 元数据单元测试
// 覆盖：全路由各自独立的 title / description / canonical / keywords、五语标题规范、
// 规范路径、HTML/JSON-LD 转义、静态外壳包含全站内链。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SITE_ORIGIN, buildSeoMeta, renderSeoHead, renderSeoShell,
  seoRoutes, normalizePath, escapeHtml,
} from '../../src/lib/seo.js'

const LOCALES = ['zh-CN', 'en', 'ja-JP', 'ko-KR', 'es-ES']
const ROUTES = seoRoutes()

test('路由表覆盖全部工具且包含条款页', () => {
  assert.ok(ROUTES.length >= 24)
  assert.ok(ROUTES.includes('/'))
  assert.ok(ROUTES.includes('/terms'))
  assert.equal(new Set(ROUTES).size, ROUTES.length, '路由不应重复')
})

test('normalizePath 规范 query/hash/尾斜杠', () => {
  assert.equal(normalizePath('/archive/'), '/archive')
  assert.equal(normalizePath('/archive?x=1#y'), '/archive')
  assert.equal(normalizePath(''), '/')
  assert.equal(normalizePath('/'), '/')
  assert.equal(normalizePath('unlock'), '/unlock')
})

test('每个路由在五种语言下都有完整且唯一的元数据', () => {
  for (const loc of LOCALES) {
    const titles = new Set()
    const canonicals = new Set()
    for (const route of ROUTES) {
      const m = buildSeoMeta(route, loc)
      assert.ok(m.title.length > 5, `${loc} ${route} title 过短`)
      assert.ok(m.title.includes('·'), `${loc} ${route} 标题缺少分隔符：${m.title}`)
      assert.ok(m.description.length > 10, `${loc} ${route} description 过短`)
      assert.ok(m.keywords.length > 5, `${loc} ${route} keywords 为空`)
      assert.equal(m.canonical, SITE_ORIGIN + (route === '/' ? '/' : route))
      assert.ok(!titles.has(m.title), `${loc} 标题重复：${route} / ${m.title}`)
      titles.add(m.title)
      assert.ok(!canonicals.has(m.canonical))
      canonicals.add(m.canonical)
      assert.equal(m.jsonLd['@context'], 'https://schema.org')
      // 可序列化且不会提前闭合 script
      const json = JSON.stringify(m.jsonLd)
      assert.ok(json.length > 40)
      assert.ok(JSON.parse(json)['@graph'])
    }
  }
})

test('工具页描述不等于首页描述，工具页文案来自各自词条', () => {
  const home = buildSeoMeta('/', 'zh-CN')
  const zip = buildSeoMeta('/archive-merge', 'zh-CN')
  const unlock = buildSeoMeta('/doc-unlock', 'zh-CN')
  assert.notEqual(zip.description, home.description)
  assert.notEqual(zip.description, unlock.description)
  assert.ok(zip.description.includes('归档'))
  assert.ok(zip.title.startsWith('合并归档'))
  assert.ok(zip.description.includes('本地处理'))
})

test('英文/西文标题不含中文字符（多语言 e2e 约束）', () => {
  for (const loc of ['en', 'es-ES']) {
    for (const route of ROUTES) {
      const m = buildSeoMeta(route, loc)
      assert.ok(!/[\u4e00-\u9fff]/.test(m.title), `${loc} ${route} 标题含中文：${m.title}`)
    }
  }
})

test('renderSeoHead 输出完整标签并转义特殊字符', () => {
  const meta = buildSeoMeta('/zip-compress', 'zh-CN')
  const head = renderSeoHead(meta)
  for (const frag of ['<title>', 'name="description"', 'name="keywords"', 'rel="canonical"', 'og:title', 'twitter:card', 'application/ld+json']) {
    assert.ok(head.includes(frag), `缺少 ${frag}`)
  }
  assert.ok(head.includes('og:image:width'), '缺少 og:image:width')
  assert.ok(head.includes('og:image:height'), '缺少 og:image:height')
  assert.ok(head.includes('summary_large_image'), 'twitter:card 应为 summary_large_image')
  assert.equal(escapeHtml('<script>"&\''), '&lt;script&gt;&quot;&amp;&#39;')
  const xss = buildSeoMeta('/zip-compress', 'zh-CN')
  xss.title = '</script><script>alert(1)</script>'
  const h = renderSeoHead(xss)
  assert.ok(!h.includes('</script><script>alert(1)'))
})

test('静态外壳包含标题、描述与全站工具内链，且不含未转义标记', () => {
  const meta = buildSeoMeta('/doc-unlock', 'zh-CN')
  const shell = renderSeoShell(meta, 'zh-CN')
  assert.ok(shell.includes('id="seo-shell"'))
  assert.ok(shell.includes('<h1>'))
  assert.ok(shell.includes(meta.label))
  assert.ok(shell.includes('href="/zip-compress"'))
  assert.ok(shell.includes('href="/doc-unlock"'))
  assert.ok(!shell.includes('<script'))
})

test('首帧主题脚本与关键样式先于样式表/入口脚本（防冷启动闪黑）', async () => {
  const { readFileSync } = await import('node:fs')
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
  const boot = readFileSync(new URL('../../public/theme-boot.js', import.meta.url), 'utf8')
  const bootIdx = html.indexOf('<script src="/theme-boot.js"></script>')
  const styleIdx = html.indexOf('html.has-js #seo-shell')
  const entryIdx = html.indexOf('<script type="module"')
  assert.ok(bootIdx > 0, '缺少首帧主题同步脚本引用')
  assert.ok(boot.includes("localStorage.getItem('lf-theme')"), 'theme-boot.js 缺少主题读取')
  assert.ok(boot.includes("setAttribute('data-theme'"), 'theme-boot.js 未写入 data-theme')
  assert.ok(styleIdx > 0, '缺少首帧关键样式')
  assert.ok(bootIdx < entryIdx, '主题脚本必须先于入口模块执行')
  assert.ok(!/localStorage\.getItem\('lf-theme'\)/.test(html.replace(/<script src="\/theme-boot\.js"><\/script>/, '')), '可执行主题脚本不得内联（CSP）')
  assert.ok(html.includes('html[data-theme="light"] { background: #faf6ef'), '缺少浅色首帧背景')
  const manifest = JSON.parse(readFileSync(new URL('../../public/manifest.webmanifest', import.meta.url), 'utf8'))
  assert.equal(manifest.background_color.toLowerCase(), '#faf6ef', 'manifest 启动背景应与浅色主题一致，避免 PWA 窗口闪黑')
})

test('OG 分享图：指向 1200×630 专用图且文件真实存在', async () => {
  const { SITE_IMAGE } = await import('../../src/lib/seo.js')
  assert.ok(SITE_IMAGE.endsWith('/og/og-1200x630.png'), `SITE_IMAGE 应指向 OG 图：${SITE_IMAGE}`)
  const { readFileSync, existsSync } = await import('node:fs')
  const { join, dirname } = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
  const file = join(root, 'public/og/og-1200x630.png')
  assert.ok(existsSync(file), '缺 public/og/og-1200x630.png')
  const buf = readFileSync(file)
  assert.equal(buf.subarray(1, 4).toString('ascii'), 'PNG', '应为 PNG 文件')
  // PNG IHDR：8 字节签名 + 4 长度 + 4 'IHDR'，随后宽高各 4 字节大端
  assert.equal(buf.readUInt32BE(16), 1200, 'OG 图宽应为 1200')
  assert.equal(buf.readUInt32BE(20), 630, 'OG 图高应为 630')
})
