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

/* ---------------- L3 · AI 人脸检测（P2 / Pro） ----------------
 * 本段全部为纯函数（归一化 / 聚类 / 区域构造 / 配置构造），零依赖、Node 可测。
 * 真模型推理由执行层 videoprivacy.js 动态 import tasks-vision 后调用这里的结果。
 */

/** Tasks-Vision Detection → 归一化框 {t,x,y,w,h,score}；兼容 boundingBox{x,y,width,height} */
export function sanitizeDetections(raw, { minScore = 0.5 } = {}) {
  const arr = Array.isArray(raw) ? raw : []
  const out = []
  for (const d of arr) {
    const b = d?.boundingBox || d || {}
    const score = Number(d?.score ?? b.score ?? 1)
    if (!Number.isFinite(score) || score < minScore) continue
    const x = Number(b.x), y = Number(b.y), w = Number(b.width ?? b.w), h = Number(b.height ?? b.h)
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) continue
    const t = Number(d?.t ?? 0)
    out.push({
      t: Number.isFinite(t) && t >= 0 ? t : 0,
      x: clamp(x, 0, 1), y: clamp(y, 0, 1),
      w: clamp(w, 0, 1), h: clamp(h, 0, 1),
      score,
    })
  }
  return out
}

/** 两框交并比（把相邻帧同一张脸聚成一条轨迹） */
export function boxIoU(a, b) {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y)
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h)
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1)
  const union = a.w * a.h + b.w * b.h - inter
  return union > 0 ? inter / union : 0
}

/**
 * 逐帧检测 → 人脸轨迹。相邻帧 IoU ≥ 阈值且时间间隔 ≤ maxGap 视为同一张脸。
 * @returns {Array<{id:string, points:Array}>} 每条轨迹带稳定 id
 */
export function clusterDetections(detections, { iouThreshold = 0.4, maxGap = 1.5 } = {}) {
  const pts = (Array.isArray(detections) ? detections : [])
    .map((d) => ({
      t: Number(d.t), x: Number(d.x), y: Number(d.y),
      w: Number(d.w), h: Number(d.h), score: Number(d.score ?? 1),
    }))
    .filter((d) => Number.isFinite(d.t) && d.t >= 0 && d.w > 0 && d.h > 0)
    .sort((a, b) => a.t - b.t)
  const tracks = []
  for (const p of pts) {
    let best = null, bestIou = iouThreshold
    for (const tr of tracks) {
      const last = tr.points[tr.points.length - 1]
      if (p.t - last.t > maxGap) continue
      const iou = boxIoU(last, p)
      if (iou > bestIou) { bestIou = iou; best = tr }
    }
    if (best) best.points.push(p)
    else tracks.push({ id: `face-${tracks.length}`, points: [p] })
  }
  return tracks
}

/**
 * 单条轨迹 → 打码区域：坐标取所有框的并集（外扩 pad），时段取首末帧。
 * 区域数 = 人脸数，避免逐帧生成把 filter_complex 撑爆。
 */
export function trackToRegion(track, { mode = 'blur', intensity = 20, pad = 0.005, tail = 0.5 } = {}) {
  const pts = track?.points || []
  if (!pts.length) return null
  let x1 = 1, y1 = 1, x2 = 0, y2 = 0
  for (const p of pts) {
    x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y)
    x2 = Math.max(x2, p.x + p.w); y2 = Math.max(y2, p.y + p.h)
  }
  const cx1 = clamp(x1 - pad, 0, 1), cy1 = clamp(y1 - pad, 0, 1)
  return {
    id: track.id,
    x: cx1, y: cy1,
    w: clamp(clamp(x2 + pad, 0, 1) - cx1, 0.01, 1),
    h: clamp(clamp(y2 + pad, 0, 1) - cy1, 0.01, 1),
    start: pts[0].t,
    end: Number((pts[pts.length - 1].t + tail).toFixed(3)),
    mode, intensity,
  }
}

/** 逐帧检测结果 → 可直接喂 buildBlurArgs 的候选区域序列（半自动确认前） */
export function detectionsToRegions(detections, opts = {}) {
  const clean = sanitizeDetections(detections, { minScore: opts.minScore })
  const tracks = clusterDetections(clean, {
    iouThreshold: opts.iouThreshold, maxGap: opts.maxGap,
  })
  return tracks
    .map((tr) => trackToRegion(tr, {
      mode: opts.mode, intensity: opts.intensity, pad: opts.pad, tail: opts.tail,
    }))
    .filter(Boolean)
}

/**
 * FaceDetector 初始化配置纯函数。路径全部指向 public/mediapipe/ 静态资源。
 * bundle 走运行时 import(/* @vite-ignore *\/)，WASM/模型走 FilesetResolver。
 */
export function faceDetectorConfig({
  bundlePath = '/mediapipe/vision_bundle.mjs',
  wasmDir = '/mediapipe/',
  modelPath = '/mediapipe/blaze_face_short_range.tflite',
  score = 0.5,
  delegate = 'GPU',
} = {}) {
  return {
    bundlePath,
    wasmDir,
    options: {
      baseOptions: { modelAssetPath: modelPath, delegate },
      runningMode: 'VIDEO',
      minDetectionConfidence: clamp(score, 0, 1),
    },
  }
}

/* ---------------- 可视化选区 · 坐标换算（纯函数，Node 可测） ----------------
 * 供 VideoRegionEditor.vue 把「归一化 region」与「屏幕像素」互转。
 * 关键点：<video object-fit:contain> 会在容器内留黑边，框必须按真实绘制矩形换算，
 * 否则框与画面错位。所有函数零依赖、不碰 DOM。
 */

/**
 * contain 模式下视频在容器内的实际绘制矩形（处理 letterbox 黑边）。
 * @returns {{left:number, top:number, width:number, height:number}}
 */
export function containRect(videoW, videoH, stageW, stageH) {
  const vw = Math.max(1, Number(videoW) || 0)
  const vh = Math.max(1, Number(videoH) || 0)
  const sw = Math.max(0, Number(stageW) || 0)
  const sh = Math.max(0, Number(stageH) || 0)
  if (!sw || !sh) return { left: 0, top: 0, width: 0, height: 0 }
  const s = Math.min(sw / vw, sh / vh)
  const w = vw * s, h = vh * s
  return { left: (sw - w) / 2, top: (sh - h) / 2, width: w, height: h }
}

/** 容器内指针坐标 → 归一化 0..1（越界 clamp；绘制矩形为 0 时返回 0） */
export function pointToNorm(px, py, rect) {
  if (!rect || !rect.width || !rect.height) return { x: 0, y: 0 }
  return {
    x: clamp((Number(px) - rect.left) / rect.width, 0, 1),
    y: clamp((Number(py) - rect.top) / rect.height, 0, 1),
  }
}

/** 归一化 → 绘制矩形内的 CSS 像素坐标（供 overlay 框定位） */
export function normToPoint(nx, ny, rect) {
  const r = rect || { left: 0, top: 0, width: 0, height: 0 }
  return {
    x: r.left + clamp(nx, 0, 1) * r.width,
    y: r.top + clamp(ny, 0, 1) * r.height,
  }
}

/** 由两个归一化角点构造规范 region（保证 x<w 顺序、宽高下限、clamp 在画面内） */
export function normRectToRegion(x1, y1, x2, y2, base = {}) {
  const ax = clamp(x1, 0, 1), ay = clamp(y1, 0, 1)
  const bx = clamp(x2, 0, 1), by = clamp(y2, 0, 1)
  const x = Math.min(ax, bx), y = Math.min(ay, by)
  const w = Math.max(0.02, Math.abs(bx - ax))
  const h = Math.max(0.02, Math.abs(by - ay))
  return {
    ...base,
    x: clamp(x, 0, 1 - w),
    y: clamp(y, 0, 1 - h),
    w,
    h,
  }
}
