// 批处理队列（B-1）。
//
// 目标：把"一次一个文件"的操作升级为"一次一批"，用统一的队列模型串行执行，
// 逐项进度、可取消、可导出结果（单个下载 / 打包成 ZIP）。
//
// 设计：
//   - OP 注册表：每个操作声明 id / label / accept / 默认参数 / run(file, params, ctx) → {name, blob}
//   - runBatch(files, opId, params, hooks)：串行执行，逐项回调 onItem/onDone
//   - 复用既有引擎（image/archive/pdf/pdfpro/exif），不新增依赖
//
// 预设（PRESETS）是"操作 + 一组参数"的命名组合，方便一键套用。
import { compressImage, resizeImage, watermarkImage, decodeToImageData, encodeBlob } from './image.js'
import { planCrop, cropImageData, ratioSlug } from './crop.js'
import { compressPdf } from './pdf.js'
import { cleanPdfMeta } from './pdfprivacy.js'
import { qpdfEncrypt } from './recover/qpdf.js'
import { createZip } from './archive.js'
import { stripMetadata } from './exif.js'
import { compressToTarget } from './image.js'

const IMG_RE = /\.(png|jpe?g|webp|gif|bmp|avif)$/i
const EXT_OF = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/avif': 'avif' }
// 输出格式选项（单一来源：图片工具与批处理共用，避免各自硬编码）
export const OUT_MIMES = [
  { id: 'image/jpeg', label: 'JPG', ext: 'jpg' },
  { id: 'image/png', label: 'PNG', ext: 'png' },
  { id: 'image/webp', label: 'WEBP', ext: 'webp' },
  { id: 'image/avif', label: 'AVIF', ext: 'avif' },
]

/* ---------------- 操作注册表 ---------------- */
// run(file, params, ctx) → { name, blob }（blob 为处理结果）
export const OPS = {
  'image-compress': {
    id: 'image-compress',
    label: '图片压缩',
    accept: 'image/*',
    match: (f) => IMG_RE.test(f.name),
    defaults: { outMime: 'image/jpeg', quality: 0.8, losslessPng: false },
    async run(file, p, ctx) {
      const blob = await compressImage(file, p)
      const ext = EXT_OF[p.outMime] || 'jpg'
      return { name: file.name.replace(/\.[^.]+$/, '') + '-min.' + ext, blob }
    },
  },
  'image-convert': {
    id: 'image-convert',
    label: '图片转格式',
    accept: 'image/*',
    match: (f) => IMG_RE.test(f.name),
    defaults: { outMime: 'image/webp', quality: 0.9 },
    async run(file, p) {
      const blob = await compressImage(file, p)
      const ext = EXT_OF[p.outMime] || 'webp'
      return { name: file.name.replace(/\.[^.]+$/, '') + '.' + ext, blob }
    },
  },
  'exif-clean': {
    id: 'exif-clean',
    label: '清除 EXIF',
    accept: 'image/*',
    match: (f) => /\.(jpe?g|png)$/i.test(f.name),
    defaults: {},
    async run(file) {
      // stripMetadata 返回 {blob, removed, removedBytes, kind}，只取 blob。
      // 曾把整个结果对象当 blob 传给下游 → new File([对象]) 序列化成 "[object Object]"
      // → 后续图片工序解码失败 → 配方结果被过滤为空 → 下载按钮永不出现。
      const { blob } = await stripMetadata(file)
      return { name: file.name.replace(/(\.[^.]+)$/, '-clean$1'), blob }
    },
  },
  'image-resize': {
    id: 'image-resize',
    label: '图片改尺寸',
    accept: 'image/*',
    match: (f) => IMG_RE.test(f.name),
    defaults: { maxEdge: 1600, outMime: 'image/jpeg', quality: 0.85 },
    async run(file, p) {
      const blob = await resizeImage(file, p)
      const ext = EXT_OF[p.outMime] || 'jpg'
      return { name: file.name.replace(/\.[^.]+$/, '') + `-${p.maxEdge}.${ext}`, blob }
    },
  },
  'image-watermark': {
    id: 'image-watermark',
    label: '打水印',
    accept: 'image/*',
    match: (f) => IMG_RE.test(f.name),
    defaults: { text: 'LocalForge', position: 'bottom-right', opacity: 0.35, outMime: 'image/png' },
    async run(file, p) {
      const blob = await watermarkImage(file, p)
      const ext = EXT_OF[p.outMime] || 'png'
      return { name: file.name.replace(/\.[^.]+$/, '') + '-wm.' + ext, blob }
    },
  },
  'image-crop': {
    id: 'image-crop',
    label: '批量裁剪',
    accept: 'image/*',
    match: (f) => IMG_RE.test(f.name),
    // location: smart（显著性主体，默认）| anchor（九宫格锚点）| manual（手动框）
    // rects: { [文件名]: {x,y,w,h} } —— 手动框选按文件名注入，未命中的图走默认定位
    defaults: {
      ratio: '1:1', location: 'smart', anchor: 'center', safeArea: 0.08,
      targetW: 0, targetH: 0, outMime: 'image/jpeg', quality: 0.9,
    },
    async run(file, p, ctx) {
      const src = await decodeToImageData(file)
      const manualRect = p.rects && p.rects[file.name]
      const plan = planCrop(src, {
        ratio: p.ratio,
        location: manualRect ? 'manual' : p.location,
        anchor: p.anchor,
        rect: manualRect,
        safeArea: p.safeArea,
        targetW: p.targetW,
        targetH: p.targetH,
        subjectHints: p.subjectHints, // Pro 接缝：外部主体框，开源版不传
      })
      // 把内核诊断（禁止放大 / 主体越界 / 低显著度等）上抛给 UI 质检层
      for (const iss of plan.issues) {
        ctx && ctx.onIssue && ctx.onIssue(iss)
      }
      const out = cropImageData(src, plan.rect, plan.target)
      const blob = await encodeBlob(out, p.outMime, p.quality)
      const ext = p.outMime === 'image/png' ? 'png' : p.outMime === 'image/webp' ? 'webp' : 'jpg'
      return { name: file.name.replace(/\.[^.]+$/, '') + `-crop-${ratioSlug(p.ratio)}.${ext}`, blob }
    },
  },
  'pdf-compress': {
    id: 'pdf-compress',
    label: 'PDF 压缩',
    accept: 'application/pdf',
    match: (f) => /\.pdf$/i.test(f.name),
    defaults: { quality: 0.7 },
    async run(file, p) {
      const { blob } = await compressPdf(file, p)
      return { name: file.name.replace(/\.pdf$/i, '') + '-min.pdf', blob }
    },
  },
  'pdf-to-images': {
    id: 'pdf-to-images',
    label: 'PDF → 图片',
    accept: 'application/pdf',
    match: (f) => /\.pdf$/i.test(f.name),
    defaults: { scale: 2, format: 'image/png' },
    async run(file, p, ctx) {
      const { pdfToImages } = await import('./pdfpro.js')
      // pdfToImages 返回 { parts, pages }（不是数组）；旧实现 pages[0] 恒 undefined 会直接抛错。
      const { parts } = await pdfToImages(file, { scale: p.scale, format: p.format })
      const base = file.name.replace(/\.pdf$/i, '')
      if (parts.length === 1) return { name: base + '-p1.' + (p.format === 'image/jpeg' ? 'jpg' : 'png'), blob: parts[0].blob }
      // 多页：打包为 ZIP 一次产出，避免队列里只保留第一页造成误解
      const zipFiles = parts.map((pg) => new File([pg.blob], `${base}-${pg.name}`, { type: pg.blob.type || 'image/png' }))
      const blob = await createZip(zipFiles, { level: 4 })
      return { name: base + '-pages.zip', blob }
    },
  },
  'pdf-clean': {
    id: 'pdf-clean',
    label: 'PDF 清元数据',
    accept: 'application/pdf',
    match: (f) => /\.pdf$/i.test(f.name),
    defaults: {},
    async run(file) {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const out = await cleanPdfMeta(bytes)
      return { name: file.name.replace(/\.pdf$/i, '') + '-clean.pdf', blob: new Blob([out], { type: 'application/pdf' }) }
    },
  },
  'pdf-encrypt': {
    id: 'pdf-encrypt',
    label: 'PDF 加密',
    accept: 'application/pdf',
    match: (f) => /\.pdf$/i.test(f.name),
    defaults: { user: '', owner: '', allowPrint: true, allowModify: false, allowExtract: true },
    async run(file, p) {
      if (!(p.user || '').trim() && !(p.owner || '').trim()) {
        const e = new Error('需要打开密码或所有者密码')
        e.code = 'pdfEncryptNeedPwd'
        throw e
      }
      const bytes = new Uint8Array(await file.arrayBuffer())
      const out = await qpdfEncrypt(bytes, {
        user: p.user, owner: p.owner, bits: 256,
        allowPrint: p.allowPrint, allowModify: p.allowModify, allowExtract: p.allowExtract,
      })
      return { name: file.name.replace(/\.pdf$/i, '') + '-locked.pdf', blob: new Blob([out], { type: 'application/pdf' }) }
    },
  },
  'image-compress-target': {
    id: 'image-compress-target',
    label: '图片压到目标大小',
    accept: 'image/*',
    match: (f) => IMG_RE.test(f.name),
    defaults: { targetKB: 200, allowResize: false, outMime: 'image/jpeg' },
    async run(file, p, ctx) {
      const kb = Number(p.targetKB)
      if (!Number.isFinite(kb) || kb < 20 || kb > 5000) throw new Error('目标大小无效')
      const out = await compressToTarget(file, {
        targetKB: kb, allowResize: p.allowResize, outMime: p.outMime,
      })
      if (!out.met) {
        ctx && ctx.onIssue && ctx.onIssue({ code: 'size-not-met', sizeKB: Math.round(out.outSize / 1024) })
      }
      return { name: out.name, blob: out.blob }
    },
  },
  'zip-pack': {
    id: 'zip-pack',
    label: '打包为 ZIP',
    accept: '*',
    match: () => true,
    defaults: { level: 6 },
    async run(file, p, ctx) {
      const blob = await createZip([file], { level: p.level, onprogress: ctx && ctx.onProgress && ((r) => ctx.onProgress(r / 100)) })
      return { name: file.name.replace(/\.[^.]+$/, '') + '.zip', blob }
    },
  },
}

export const OP_LIST = Object.values(OPS)

/* ---------------- 预设（操作 + 参数命名组合） ---------------- */
export const PRESETS = [
  { id: 'web-optimize', label: '网页优化（转 JPG 80%）', op: 'image-compress', params: { outMime: 'image/jpeg', quality: 0.8 } },
  { id: 'webp-max', label: 'WebP 高质量（90%）', op: 'image-convert', params: { outMime: 'image/webp', quality: 0.9 } },
  { id: 'tiny', label: '极限压缩（JPG 60%）', op: 'image-compress', params: { outMime: 'image/jpeg', quality: 0.6 } },
  { id: 'privacy', label: '隐私清理（去 EXIF）', op: 'exif-clean', params: {} },
  { id: 'resize-1080', label: '改尺寸（长边 1080）', op: 'image-resize', params: { maxEdge: 1080, outMime: 'image/jpeg', quality: 0.85 } },
  { id: 'resize-800', label: '改尺寸（长边 800，省流量）', op: 'image-resize', params: { maxEdge: 800, outMime: 'image/jpeg', quality: 0.82 } },
  { id: 'watermark', label: '加文字水印', op: 'image-watermark', params: { text: 'LocalForge', position: 'bottom-right', opacity: 0.35 } },
  { id: 'crop-1x1', label: '裁剪 1:1（头像）', op: 'image-crop', params: { ratio: '1:1', location: 'smart' } },
  { id: 'crop-4x3', label: '裁剪 4:3（相册）', op: 'image-crop', params: { ratio: '4:3', location: 'smart' } },
  { id: 'crop-16x9', label: '裁剪 16:9（横屏）', op: 'image-crop', params: { ratio: '16:9', location: 'smart' } },
  { id: 'crop-9x16', label: '裁剪 9:16（竖屏短视频）', op: 'image-crop', params: { ratio: '9:16', location: 'smart' } },
  { id: 'pdf-shrink', label: 'PDF 瘦身（70%）', op: 'pdf-compress', params: { quality: 0.7 } },
  { id: 'image-200kb', label: '图片压到 200KB', op: 'image-compress-target', params: { targetKB: 200, allowResize: false, outMime: 'image/jpeg' } },
  { id: 'pack', label: '逐个打包 ZIP', op: 'zip-pack', params: { level: 6 } },
]

/* ---------------- 队列执行 ---------------- */
// files: File[]；opId；params；hooks: { onItem({index,total,file,status,progress,result,error}), shouldCancel() }
// 返回 { results: [{name, blob, ok, error}], cancelled }
export async function runBatch(files, opId, params = {}, hooks = {}) {
  const op = OPS[opId]
  if (!op) throw new Error('未知批处理操作：' + opId)
  const total = files.length
  const results = []
  let cancelled = false

  for (let i = 0; i < total; i++) {
    if (hooks.shouldCancel && hooks.shouldCancel()) { cancelled = true; break }
    const file = files[i]
    hooks.onItem && hooks.onItem({ index: i, total, file, status: 'running', progress: 0 })
    try {
      const { name, blob } = await op.run(file, { ...op.defaults, ...params }, {
        onProgress: (r) => hooks.onItem && hooks.onItem({ index: i, total, file, status: 'running', progress: r }),
        onIssue: (issue) => hooks.onIssue && hooks.onIssue({ index: i, total, file, issue }),
      })
      const item = { name, blob, ok: true, src: file.name }
      results.push(item)
      hooks.onItem && hooks.onItem({ index: i, total, file, status: 'done', progress: 1, result: item })
    } catch (e) {
      const item = { name: file.name, blob: null, ok: false, error: e.message || String(e), src: file.name }
      results.push(item)
      hooks.onItem && hooks.onItem({ index: i, total, file, status: 'error', error: item.error })
    }
  }
  hooks.onDone && hooks.onDone({ results, cancelled })
  return { results, cancelled }
}

// 按操作过滤可处理的文件（用于"拖入混合文件"时自动筛出可处理项）
export function filterAcceptable(files, opId) {
  const op = OPS[opId]
  if (!op) return files
  return files.filter((f) => op.match(f))
}
