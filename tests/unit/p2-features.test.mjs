// 本轮 P2 落地项单测：排律 / ZIP雕刻在 ziprepair.test / PDF 范围提取 / HTML→Markdown /
// EXIF 格式嗅探与重编码标记 / m3u8 解析 / prepare-data 并发脚本 / 图片工具模式
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parsePageRange } from '../../src/lib/pdf.js'
import { htmlToMarkdown, parseMarkdown } from '../../src/lib/docconvert.js'
import { sniffImageFormat, readMetadata, stripMetadata } from '../../src/lib/exif.js'
import { parseM3u8, isM3u8Url } from '../../src/lib/mediadl.js'
import { analyzePoem, buildIndex, kindsOf, isPailv } from '../../src/lib/poemmeter.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

/* ---------------- PDF 页码范围 ---------------- */
test('PDF 页码范围：单页/区间/混写/中文标点/去重排序', () => {
  assert.deepEqual(parsePageRange('1-3,5,8-10', 12), [1, 2, 3, 5, 8, 9, 10])
  assert.deepEqual(parsePageRange('3,1,2,2', 5), [1, 2, 3])
  assert.deepEqual(parsePageRange('2-2', 5), [2])
  assert.deepEqual(parsePageRange('1，3；5、7', 10), [1, 3, 5, 7])
  assert.deepEqual(parsePageRange(' 4 - 6 ', 10), [4, 5, 6])
  for (const bad of ['', '  ', 'abc', '0', '0-3', '5-3', '1-', '-2', '1--3', '1-99', '1-9999']) {
    assert.throws(() => parsePageRange(bad, 10), `应拒绝：${bad}`)
  }
})
test('PDF 工具页已接入「按页提取」模式', () => {
  const src = read('src/views/parts/PdfTools.vue')
  assert.ok(src.includes('extractPdfPages'))
  assert.ok(src.includes("mode === 'extract'"))
  assert.ok(src.includes('data-testid="pdf-range"'))
})

/* ---------------- DocConvert HTML → Markdown ---------------- */
test('HTML → Markdown：标题/强调/代码/列表/引用/表格/链接/图片', () => {
  const html = [
    '<h1>Title &amp; 标题</h1>',
    '<p>This is <strong>bold</strong> and <em>it</em> and <code>a`b</code>.</p>',
    '<ul><li>one<ul><li>nested</li></ul></li><li>two</li></ul>',
    '<ol><li>first</li><li>second</li></ol>',
    '<blockquote><p>quote <a href="https://e.com">link</a></p></blockquote>',
    '<pre><code class="language-js">const x = 1\nconsole.log(x)</code></pre>',
    '<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1|x</td><td>2</td></tr></tbody></table>',
    '<hr><p>line<br>break</p><img src="a.png" alt="pic">',
  ].join('')
  const md = htmlToMarkdown(html)
  assert.ok(md.startsWith('# Title & 标题\n\n'))
  assert.ok(md.includes('**bold**'))
  assert.ok(md.includes('*it*'))
  assert.ok(md.includes('``a`b``'))
  assert.ok(md.includes('- one\n  - nested\n- two'), md)
  assert.ok(md.includes('1. first\n2. second'), md)
  assert.ok(md.includes('> quote [link](https://e.com)'))
  assert.ok(md.includes('```js\nconst x = 1\nconsole.log(x)\n```'))
  assert.ok(md.includes('| A | B |\n| --- | --- |\n| 1\\|x | 2 |'))
  assert.ok(md.includes('---'))
  assert.ok(md.includes('![pic](a.png)'))
})

test('HTML → Markdown：脚本/样式/注释被丢弃，内联样式不泄漏', () => {
  const md = htmlToMarkdown('<style>.a{color:red}</style><script>alert(1)</script><!-- c --><p style="color:red">保留正文</p>')
  assert.equal(md.trim(), '保留正文')
})

test('DocConvert 视图已接入 HTML→Markdown 入口', () => {
  const src = read('src/views/DocConvert.vue')
  assert.ok(src.includes('htmlToMarkdown'))
  assert.ok(src.includes('data-testid="doc-html-to-md"'))
})

/* ---------------- EXIF 格式嗅探 ---------------- */
const bytes = (arr) => new Uint8Array(arr)
const ascii = (s) => Array.from(s, (c) => c.charCodeAt(0))

function ftyp(brand) {
  const b = [0, 0, 0, 24, ...ascii('ftyp'), ...ascii(brand), 0, 0, 0, 0, ...ascii('isom'), 0, 0, 0, 0]
  b.push(...ascii(brand))
  return bytes(b)
}

test('sniffImageFormat：JPEG / PNG / WebP / AVIF / HEIC / GIF', () => {
  assert.equal(sniffImageFormat(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), 'jpeg')
  assert.equal(sniffImageFormat(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), 'png')
  const webp = bytes([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii('VP8 ')])
  assert.equal(sniffImageFormat(webp), 'webp')
  assert.equal(sniffImageFormat(ftyp('avif')), 'avif')
  assert.equal(sniffImageFormat(ftyp('heic')), 'heic')
  assert.equal(sniffImageFormat(bytes([...ascii('GIF8'), 0x39, 0x61, 0, 0, 0, 0])), 'gif')
  assert.equal(sniffImageFormat(bytes([1, 2, 3])), null)
})

test('readMetadata / stripMetadata：WebP/AVIF 标注重编码，HEIC 明确拒绝', async () => {
  const webp = new File([bytes([...ascii('RIFF'), 4, 0, 0, 0, ...ascii('WEBP'), ...ascii('VP8 '), 1, 2, 3, 4])], 'a.webp', { type: 'image/webp' })
  const meta = await readMetadata(webp)
  assert.equal(meta.kind, 'webp')
  assert.equal(meta.reencode, true)
  assert.equal(meta.hasMeta, true)

  const avif = new File([ftyp('avif')], 'a.avif', { type: 'image/avif' })
  assert.equal((await readMetadata(avif)).kind, 'avif')

  const heic = new File([ftyp('heic')], 'a.heic', { type: 'image/heic' })
  await assert.rejects(() => readMetadata(heic), /HEIC\/HEIF 暂不支持/)
  await assert.rejects(() => stripMetadata(heic), /HEIC\/HEIF 暂不支持/)

  const blank = new File([bytes([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])], 'x.bin')
  await assert.rejects(() => readMetadata(blank), /暂不支持该格式/)
})

test('ExifTool 视图：支持 WebP/AVIF 下载后缀与重编码提示词条', () => {
  const src = read('src/views/ExifTool.vue')
  assert.ok(src.includes('image/webp'))
  assert.ok(src.includes('image/avif'))
  assert.ok(src.includes('msgReencode'))
  assert.ok(src.includes('cleanExt'))
})

/* ---------------- m3u8 / HLS ---------------- */
test('m3u8：master 多码率变体与相对路径解析', () => {
  const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\nlow/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2400000,RESOLUTION=1280x720\nhigh.m3u8'
  const p = parseM3u8(master, 'https://cdn.test/v/master.m3u8')
  assert.equal(p.type, 'master')
  assert.equal(p.variants.length, 2)
  assert.deepEqual(p.variants.map((v) => v.url), ['https://cdn.test/v/low/index.m3u8', 'https://cdn.test/v/high.m3u8'])
  assert.equal(p.variants[1].bandwidth, 2400000)
  assert.equal(p.variants[1].resolution, '1280x720')
})

test('m3u8：media 分片按序解析、识别 AES-128 加密、拒绝非 m3u8 文本', () => {
  const media = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.0,\nseg1.ts\n#EXTINF:4.0,\n/abs/seg2.ts\n#EXT-X-ENDLIST'
  const p = parseM3u8(media, 'https://cdn.test/v/index.m3u8')
  assert.equal(p.type, 'media')
  assert.deepEqual(p.segments, ['https://cdn.test/v/seg1.ts', 'https://cdn.test/abs/seg2.ts'])
  assert.equal(p.encrypted, false)

  const enc = parseM3u8('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k.bin"\n#EXTINF:4,\na.ts', 'https://cdn.test/v/index.m3u8')
  assert.equal(enc.encrypted, true)
  const none = parseM3u8('#EXTM3U\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:4,\na.ts', 'https://cdn.test/v/index.m3u8')
  assert.equal(none.encrypted, false)

  assert.throws(() => parseM3u8('<html>not a playlist</html>'), /不是有效的 m3u8/)
  assert.throws(() => parseM3u8('#EXTM3U\n#EXT-X-ENDLIST'), /没有分片/)
})

test('isM3u8Url 与 MediaFetch 接入 fetchHls', () => {
  assert.equal(isM3u8Url('https://a.test/x/index.m3u8?token=1'), true)
  assert.equal(isM3u8Url('https://a.test/x/video.mp4'), false)
  assert.equal(isM3u8Url(''), false)
  const src = read('src/views/MediaFetch.vue')
  assert.ok(src.includes('fetchHls'))
  assert.ok(src.includes('isM3u8Url'))
  assert.ok(src.includes('hlsNote'))
})

/* ---------------- 排律 ---------------- */
function miniIndex() {
  return buildIndex({
    rhyme: { 上平声部: { 一东: '东同铜桐童' }, 下平声部: { 十一尤: '流楼愁秋' } },
    tone: ['东同铜桐童流楼愁秋山风声钟夫', '地意讲港棒蚌项白日一落客倚望夜半', '看思重过硬'],
  })
}
const PAILV10 = [
  '白日东流客', '东同白日愁', '流楼愁落客', '白日夜东秋', '白日山风客',
  '风声白日楼', '山风钟落夜', '夜半落流愁', '白日钟声客', '东同落日秋',
].join('\n')

test('排律：10 句五言排律识别、句式延续、对仗提示、零出律', () => {
  assert.equal(isPailv(10), true)
  assert.equal(isPailv(8), false)
  assert.equal(isPailv(9), false)
  assert.equal(isPailv(12), true)
  assert.equal(kindsOf('A', 10).join(''), 'ABCDABCDAB')
  assert.equal(kindsOf('D', 10).join(''), 'DBCDABCDAB')
  assert.equal(kindsOf('B', 12).join(''), 'BDABCDABCDAB')
  assert.equal(kindsOf('C', 4).join(''), 'CDAB')

  const r = analyzePoem(PAILV10, miniIndex())
  assert.equal(r.ok, true, `排律不应出律：${JSON.stringify(r.issues.filter((i) => i.level === 'error'))}`)
  assert.equal(r.form.type, '五言排律')
  assert.equal(r.form.key, '5-10')
  assert.equal(r.pattern.seq, 'ABCDABCDAB')
  assert.equal(r.pattern.score, 100)
  assert.ok(r.issues.some((i) => i.code === 'duizhangPailv' && i.level === 'info'))
})

test('排律：奇数句或少于 10 句仍报 lineCount；14 句长排律可校验', () => {
  const lines9 = PAILV10.split('\n').slice(0, 9).join('\n')
  assert.equal(analyzePoem(lines9, miniIndex()).fatal.code, 'lineCount')
  const lines11 = PAILV10 + '\n流楼愁落客'
  assert.equal(analyzePoem(lines11, miniIndex()).fatal.code, 'lineCount')
  // 14 句：前 10 句 + 续 A B C D
  // 第 11-14 句续 C D A B
  const lines14 = PAILV10 + '\n山风钟落夜\n夜半落流愁\n白日山风客\n风声白日楼'
  const r14 = analyzePoem(lines14, miniIndex())
  assert.equal(r14.ok, true)
  assert.equal(r14.form.key, '5-14')
  assert.equal(r14.form.type, '五言排律')
  assert.equal(r14.pattern.seq, 'ABCDABCDABCDAB')
})

/* ---------------- prepare-data 并发脚本 ---------------- */
test('prepare-data：predev/prebuild 统一为并发脚本，支持跳过开关', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.scripts.predev, 'node scripts/prepare-data.mjs')
  assert.equal(pkg.scripts.prebuild, 'node scripts/prepare-data.mjs')
  const src = read('scripts/prepare-data.mjs')
  assert.ok(src.includes('LF_SKIP_PREFETCH'))
  assert.ok(src.includes('Promise.all'))
  for (const s of ['fetch-wasm', 'fetch-dict', 'fetch-classics', 'fetch-citunes', 'fetch-poems', 'fetch-tcmchants', 'fetch-bencao', 'fetch-tcmbooks']) {
    assert.ok(src.includes(`scripts/${s}.mjs`), `缺少 ${s}`)
  }
  assert.ok(!pkg.scripts.prebuild.includes('&&'), '不得再串行 && 链')
})

/* ---------------- 图片工具模式与批处理 ---------------- */
test('图片工具已集成改尺寸/水印/裁剪/去 EXIF，并保留旧入口', () => {
  const src = read('src/views/ImageConvert.vue')
  for (const k of ['resizeImage', 'watermarkImage', 'stripMetadata', 'planCrop', 'cropImageData', 'CropBox']) {
    assert.ok(src.includes(k), `图片工具缺少 ${k}`)
  }
  for (const mode of ['convert', 'compress', 'view', 'resize', 'watermark', 'crop', 'exif']) {
    assert.ok(src.includes(`'${mode}'`), `缺少模式 ${mode}`)
  }
  assert.ok(src.includes('data-testid="image-add-queue"'))
})

test('批处理：归入常用工作区、首页卡片、可投递任务中心、输出格式可选、结果接 NextSteps', () => {
  const reg = read('src/lib/tool-registry.js')
  const fmt = read('src/lib/formats.js')
  const bq = read('src/views/BatchQueue.vue')
  const flow = read('src/lib/workflow.js')
  assert.ok(/id:\s*'batch'[^}]*workspace:\s*'common'/.test(reg), 'batch 应归 common 工作区')
  assert.ok(fmt.includes("to: '/batch'"), '首页应有批处理卡片')
  assert.ok(bq.includes('OUT_MIMES'), '应支持输出格式选择')
  assert.ok(bq.includes('enqueue'), '应可投递任务中心')
  assert.ok(bq.includes('<NextSteps'), '结果应接 NextSteps')
  assert.ok(flow.includes("'/batch'"), '工作流应有 /batch 出口')
})
