// 第三方审查复核（第二轮）回归测试：
// 1) SW 签名碰撞 / 空闲重启（详见 offline-groups.test.mjs）
// 2) PDF 页码双重缩放与 1× 发虚
// 3) ShareFiles 异常路径与 ICE 配置
// 4) 死文件 ArchiveExtract.vue 清理
// 5) 分卷 oversize 重复提示
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { addPageNumbers } from '../../src/lib/pdfpro.js'
import { createZipVolumes } from '../../src/lib/archive.js'
import { UI_C_MESSAGES } from '../../src/lib/i18n.ui.c.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

// 合法 1×1 透明 PNG，供 pdf-lib embedPng 校验
const PNG_1X1 = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
))

test('PDF 页码：固定 2× 高清渲染，绘制尺寸与 fontSize 线性一致（无双重缩放）', async () => {
  const src = read('src/lib/pdfpro.js')
  assert.ok(src.includes('const LABEL_SCALE = 2'), '必须固定 2× 像素密度')
  assert.ok(src.includes('const dw = e.width / e.scale'), '绘制时必须按 scale 还原为 pt')
  assert.ok(!src.includes('size / 10'), '禁止沿用按 fontSize 二次放大的旧逻辑')

  const fonts = []
  const origDoc = globalThis.document
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') throw new Error('unexpected element: ' + tag)
      const ctx = {
        font: '',
        measureText(text) {
          fonts.push({ text, font: this.font })
          const px = parseFloat(this.font) || 10
          return { width: text.length * px * 0.5 }
        },
        fillText() {},
      }
      return {
        width: 0, height: 0,
        getContext: () => ctx,
        toBlob: (cb) => cb(new Blob([PNG_1X1], { type: 'image/png' })),
      }
    },
  }
  const origLoad = PDFDocument.load
  const drawn = []
  PDFDocument.load = async function (...args) {
    const doc = await origLoad.apply(this, args)
    for (const p of doc.getPages()) {
      const orig = p.drawImage.bind(p)
      p.drawImage = (img, opts) => { drawn.push(opts); return orig(img, opts) }
    }
    return doc
  }
  try {
    const base = await PDFDocument.create()
    base.addPage([595, 842])
    const bytes = await base.save()
    const file = { name: 'a.pdf', arrayBuffer: async () => bytes }
    await addPageNumbers(file, { fontSize: 10, showTotal: false, prefix: '第 ' })
    await addPageNumbers(file, { fontSize: 20, showTotal: false, prefix: '第 ' })
  } finally {
    PDFDocument.load = origLoad
    globalThis.document = origDoc
  }
  assert.equal(drawn.length, 2)
  assert.equal(fonts.length, 2)
  assert.equal(fonts[0].font, '20px sans-serif', 'fontSize=10 必须以 2× 像素渲染')
  assert.equal(fonts[1].font, '40px sans-serif', 'fontSize=20 必须以 2× 像素渲染')
  // 扣除固定 8pt 边距后，字号翻倍 → 文字绘制宽度恰好翻倍（旧实现按 size/10 二次放大，会变成 4 倍）
  const ratio = (drawn[1].width - 8) / (drawn[0].width - 8)
  assert.ok(Math.abs(ratio - 2) < 0.01, `文字绘制宽度应为 2 倍，实测 ${ratio}`)
})

test('ShareFiles：SDP 解析失败、通道关闭、连接异常与 ICE 配置均有正确处理', () => {
  const src = read('src/views/ShareFiles.vue')
  assert.ok(src.includes("fail(T('ui.share.stInvalidSdp'))"), 'SDP 解析失败必须提示格式无效')
  assert.ok(!src.includes("catch { fail(T('ui.share.stAnswerPrompt')) }"), '不得把解析失败误报为「复制应答」')
  assert.ok(!src.includes("catch { return fail(T('ui.share.stAnswerPrompt')) }"), '接收端同样不得误报')
  assert.ok(src.includes("if (ch.readyState !== 'open') throw new Error('通道已关闭，无法发送结束标记')"), '排空后必须检查通道状态')
  assert.ok(src.includes('iceconnectionstatechange') && src.includes('connectionstatechange'), '必须监听连接失败状态')
  assert.ok(src.includes('parseIceServers'), 'ICE 服务器不得写死 Google STUN')
  assert.ok(!src.includes('stun.l.google.com'), '不得残留写死的 Google STUN')
  assert.ok(src.includes('async function startSend()') && src.includes('async function startReceive()'))
  const catchCount = (src.match(/catch \(e\)/g) || []).length
  assert.ok(catchCount >= 4, `startSend / startReceive / acceptSendAnswer / sendFile 都应有异常处理，实测 ${catchCount}`)
  for (const key of ['stInvalidSdp', 'stConnFail', 'iceLabel', 'icePh']) {
    for (const [lang, dict] of Object.entries(UI_C_MESSAGES)) {
      assert.ok(dict.ui?.share?.[key], `${lang} 缺少 ui.share.${key}`)
    }
  }
})

test('死文件清理：ArchiveExtract.vue 与其五语词条均已移除', () => {
  assert.ok(!existsSync(join(ROOT, 'src/views/ArchiveExtract.vue')), '未挂载路由的 ArchiveExtract.vue 必须删除')
  assert.ok(!read('src/lib/i18n.views.js').includes('archiveExtract'), '不得残留 views.archiveExtract 词条')
  const check = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) check(full)
      else assert.ok(!readFileSync(full, 'utf8').includes('ArchiveExtract'), `残留引用：${full}`)
    }
  }
  check(join(ROOT, 'src'))
})

test('分卷 ZIP：oversize 全局名单只挂首卷，避免按卷展示重复提示', async () => {
  const files = [
    new File([new Uint8Array(10)], 'small.txt'),
    new File([new Uint8Array(64)], 'big.bin'),
  ]
  const vols = await createZipVolumes(files, { volumeSize: 30, outputName: 'out.zip' })
  assert.ok(vols.length >= 2, '应生成多个分卷')
  assert.deepEqual(vols[0].oversize, ['big.bin'])
  for (let i = 1; i < vols.length; i++) assert.deepEqual(vols[i].oversize, [])
})
