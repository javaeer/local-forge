// 视频隐私清理 —— 纯逻辑核心（零依赖，Node 可直接单测）。
//
// 设计约束：本文件绝不 import media.js / ffmpeg —— ffmpeg.wasm 不支持 Node，
// 一旦顶层 import 会让所有 unit test 崩在导入阶段。执行层（videoprivacy.js）
// 才 import media.js 并把这里的纯函数结果喂给 execMedia。
//
// 所有函数只做「参数构造 / 坐标换算 / 数据插值」，不碰 DOM、不发请求、不写文件。

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number(n) || 0))

/** ffmpeg 虚拟文件系统文件名清洗（与 mediapro.js 的 sanitize 同规格） */
export function sanitizeName(name) {
  return String(name).replace(/[^\w.-]/g, '_').slice(-60) || 'in.media'
}

/**
 * L1 · 元数据 / GPS 清理命令。
 * -map 0 保留全部流；-map_metadata -1 清容器级；
 * -map_metadata:s:v/a -1 清流级（部分手机把 GPS 写在 ©xyz 流 tag）；
 * -c copy 流拷贝，零重编码、秒级、画质无损。
 */
export function buildMetaArgs(inName, outName, { streamTags = true } = {}) {
  const args = ['-i', inName, '-map', '0', '-map_metadata', '-1']
  if (streamTags) args.push('-map_metadata:s:v', '-1', '-map_metadata:s:a', '-1')
  args.push('-c', 'copy', outName)
  return args
}

/** L1 · 声音脱敏：静音（去音轨，视频流拷贝无损） */
export function buildMuteArgs(inName, outName, { streamTags = true } = {}) {
  const args = ['-i', inName, '-map', '0', '-map_metadata', '-1']
  if (streamTags) args.push('-map_metadata:s:v', '-1', '-map_metadata:s:a', '-1')
  args.push('-c:v', 'copy', '-an', outName)
  return args
}

/** L1 · 声音脱敏：变声（改音高保时长；音轨重编码有损，视频流仍 copy） */
export function buildPitchArgs(inName, outName, { pitch = 0.9, rate = 44100, streamTags = true } = {}) {
  const p = clamp(pitch, 0.5, 2)
  const r = clamp(rate, 8000, 96000)
  const tempo = (1 / p).toFixed(4)
  const af = `asetrate=${r}*${p},aresample=${r},atempo=${tempo}`
  const args = ['-i', inName, '-map', '0', '-map_metadata', '-1']
  if (streamTags) args.push('-map_metadata:s:v', '-1', '-map_metadata:s:a', '-1')
  args.push('-c:v', 'copy', '-af', af, '-c:a', 'aac', outName)
  return args
}

/**
 * 区域归一化坐标 → 像素框（供 crop / drawbox 使用）。
 * 全部 clamp 到画面内，且宽高向下取偶数（避免部分编码器/滤镜要求偶数尺寸）。
 */
export function regionBox(region, W, H) {
  const fw = Math.max(1, Number(W) || 0)
  const fh = Math.max(1, Number(H) || 0)
  const even = (n) => Math.max(2, Math.floor(n / 2) * 2)
  const x = clamp(Math.round((region.x || 0) * fw), 0, fw - 2)
  const y = clamp(Math.round((region.y || 0) * fh), 0, fh - 2)
  const w = even(clamp(Math.round((region.w || 0) * fw), 2, fw - x))
  const h = even(clamp(Math.round((region.h || 0) * fh), 2, fh - y))
  return { x, y, w, h }
}

/** boxblur 半径必须显著小于区域尺寸，否则 ffmpeg 报 "Too many neighbors" */
export function safeRadius(intensity, w, h) {
  return clamp(Math.floor((Number(intensity) || 20) / 4), 1, Math.max(1, Math.floor(Math.min(w, h) / 2) - 1))
}

/** 单区域生效时间段 → ffmpeg enable 表达式（无 shell，单引号由 ffmpeg 滤镜解析器处理） */
export function enableExpr(region) {
  const s = Number(region.start)
  const e = Number(region.end)
  if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e <= s) return ''
  return `:enable='between(t,${s},${e})'`
}

/**
 * L2 · 构建 filter_complex 图：多区域静态打码。
 * 结构：[0:v]split=N[base][s0]...；每区域 crop → 滤镜 → overlay 回主图。
 * black 模式直接 drawbox 到主链（不消耗 split 分支，更省内存）。
 *
 * @returns {{ graph: string, outLabel: string, regions: number }}
 */
export function buildFilterChain(regions, W, H) {
  const list = (Array.isArray(regions) ? regions : []).filter((r) => r && r.mode)
  if (!list.length) return { graph: '', outLabel: '0:v', regions: 0 }

  const effRegions = list.filter((r) => r.mode !== 'black')
  const chains = []
  const splitLabels = ['base', ...effRegions.map((_, i) => `src${i}`)]
  chains.push(`[0:v]split=${splitLabels.length}[${splitLabels.join('][')}]`)

  let main = 'base'
  let effIdx = 0
  list.forEach((r, order) => {
    const box = regionBox(r, W, H)
    const enable = enableExpr(r)
    if (r.mode === 'black') {
      const draw = `drawbox=x=${box.x}:y=${box.y}:w=${box.w}:h=${box.h}:color=black@1:t=fill${enable}`
      chains.push(`[${main}]${draw}[m${order}]`)
      main = `m${order}`
      return
    }
    const src = `src${effIdx++}`
    // pixelate 在多数 ffmpeg.wasm 内核未编译 pixelize → 回退强 boxblur（等效马赛克观感）
    const radius = safeRadius(r.mode === 'pixelate' ? (r.intensity || 20) * 2 : r.intensity, box.w, box.h)
    const eff = r.mode === 'pixelate'
      ? `boxblur=${radius}:1`
      : `boxblur=${radius}:2`
    // overlay 的 enable 写法：overlay=x:y:enable='between(t,a,b)'
    const overlayTail = enable ? `:enable='between(t,${Number(r.start)},${Number(r.end)})'` : ''
    chains.push(`[${src}]crop=${box.w}:${box.h}:${box.x}:${box.y},${eff}[e${order}]`)
    chains.push(`[${main}][e${order}]overlay=${box.x}:${box.y}${overlayTail}[m${order}]`)
    main = `m${order}`
  })

  return { graph: chains.join(';'), outLabel: main, regions: list.length }
}

/** L2 · 完整编码命令（重编码视频、音轨原样拷贝） */
export function buildBlurArgs(inName, outName, { regions = [], width = 1280, height = 720, preset = 'ultrafast' } = {}) {
  const { graph, outLabel } = buildFilterChain(regions, width, height)
  if (!graph) return null
  return [
    '-i', inName,
    '-filter_complex', graph,
    '-map', `[${outLabel}]`,
    '-map', '0:a?',
    '-c:v', 'libx264', '-preset', preset, '-crf', '23',
    '-c:a', 'copy',
    '-movflags', '+faststart',
    outName,
  ]
}

/** L3 预留 · 关键帧线性插值（P2 使用；P0/P1 不调用，先落纯函数便于后续单测） */
export function interpolateTracks(detections, step = 0.5) {
  const pts = (Array.isArray(detections) ? detections : [])
    .map((d) => ({ t: Number(d.t), x: Number(d.x), y: Number(d.y), w: Number(d.w), h: Number(d.h) }))
    .filter((d) => Number.isFinite(d.t))
    .sort((a, b) => a.t - b.t)
  if (!pts.length) return []
  if (pts.length === 1) return [{ ...pts[0], id: 'face-0' }]
  const out = []
  let j = 0
  const last = pts[pts.length - 1].t
  for (let t = pts[0].t; t <= last + 1e-6; t += step) {
    while (j < pts.length - 2 && pts[j + 1].t < t) j++
    const a = pts[j], b = pts[j + 1] || a
    const span = b.t - a.t
    const k = span > 0 ? clamp((t - a.t) / span, 0, 1) : 0
    const r4 = (n) => Number(n.toFixed(4))
    out.push({
      id: `face-${out.length}`,
      t: Number(t.toFixed(3)),
      x: r4(a.x + (b.x - a.x) * k),
      y: r4(a.y + (b.y - a.y) * k),
      w: r4(a.w + (b.w - a.w) * k),
      h: r4(a.h + (b.h - a.h) * k),
    })
  }
  return out
}
