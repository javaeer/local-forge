// 批量裁剪内核 · 零依赖纯函数（Node 可直接单测，不依赖 DOM / 不联网）。
//
// 设计要点：
//  1) 裁剪在数学上只有两个自由度：窗口形状（ratio，全局统一）与窗口位置（每张不同）。
//     本内核把「形状」交给 parseRatio/computeCropRect 精确求解，把「位置」抽象为
//     smart（显著性主体）/ anchor（九宫格锚点）/ manual（手动框）三种策略，分层递降。
//  2) 主体定位用轻量显著性热力图（颜色偏差 + Sobel 梯度 + 盒式模糊 + 积分图滑窗），
//     纯 JS、零依赖、Worker 友好。人脸检测（mediapipe，Pro 门控 + 19MB 模型）不在此落地，
//     仅通过 subjectHints 入参预留 Pro 接缝。
//  3) 裁剪 + 缩放 + 透明合成一次完成（面积平均 box filter），不依赖 Canvas，
//     与 app-icon.js:scaleRgba 同一套像素语义，避免「预览与成品不一致」。
//  4) 禁止放大失真：目标尺寸大于裁剪窗口时回退到窗口原始尺寸并记 upscale-suppressed。
//  5) 可复现：纯函数，同一输入 + 同一 opts → 同一 rect，无随机、无副作用。

const DEFAULT_BG = [255, 255, 255]

/* ---------------- 比例 ---------------- */

/**
 * 解析比例：'1:1' | '4:3' | '16:9' | '9:16' | '3:2' | '2:3' 或数字（宽/高）。
 * 非法输入回退 1:1 并记 ratio-invalid issue。
 */
export function parseRatio(input, issues) {
  let w = 1, h = 1, bad = false
  if (typeof input === 'number' && Number.isFinite(input) && input > 0) {
    w = input; h = 1
  } else if (typeof input === 'string') {
    const m = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/.exec(input)
    if (m) { w = Number(m[1]); h = Number(m[2]) }
    else bad = true
  } else if (input != null) {
    bad = true
  }
  if (!bad && (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0)) bad = true
  if (bad) {
    w = 1; h = 1
    if (issues) issues.push({ code: 'ratio-invalid', level: 'warning', params: { value: String(input) } })
  }
  return { w, h }
}

/* ---------------- 九宫格锚点 ---------------- */

const AXIS = { left: 1 / 6, center: 1 / 2, right: 5 / 6 }
const AXIS_Y = { top: 1 / 6, middle: 1 / 2, bottom: 5 / 6 }

/** 九宫格锚点 → 归一化中心点（格子中心）。未知值回退正中。 */
export function anchorPoint(anchor) {
  const parts = String(anchor || '').split(/[-_\s]+/)
  const vy = AXIS_Y[parts[0]] != null ? AXIS_Y[parts[0]] : 1 / 2
  const vx = AXIS[parts[1]] != null ? AXIS[parts[1]] : 1 / 2
  return { x: vx, y: vy }
}

// 智能定位：把主体中心吸附到最近的三分线交点（构图更耐看）；极靠边时保持原位。
function snapThird(v) {
  if (v < 0.2 || v > 0.8) return v
  return Math.abs(v - 1 / 3) < Math.abs(v - 2 / 3) ? 1 / 3 : 2 / 3
}

/* ---------------- 裁剪窗口求解 ---------------- */

/**
 * 按 ratio 在源图内求最大内接窗口，按 location 策略定位，钳制不越界，解析 target。
 * src: { width, height }
 * opts: { ratio, location, anchor, rect, subject, safeArea, targetW, targetH }
 * 返回 { rect:{x,y,w,h}(像素整数), target:{w,h}, location, issues }
 */
export function computeCropRect(src, opts = {}) {
  const issues = []
  const sw = src.width, sh = src.height
  const ratio = parseRatio(opts.ratio, issues)
  const ar = ratio.w / ratio.h

  // 最大内接窗口：保证比例精确且不超源图边界
  let winW, winH
  if (sw / sh > ar) { winH = sh; winW = sh * ar }
  else { winW = sw; winH = sw / ar }
  winW = Math.max(1, Math.round(winW))
  winH = Math.max(1, Math.round(winH))

  // [A] 同源比例修正：当源比例≈目标比例时最大内接窗口会占满整图（winW≈sw && winH≈sh），
  // 导致默认裁剪框与图片边缘重合——看不见、也拖不动，用户体感"根本没法裁剪"。
  // 这里把默认窗口按 inset 系数收一圈（默认 0.9，即四周各留 5%），仍保持精确比例并居中。
  // 仅作用于默认框（smart/anchor）；manual 分支在下方用 opts.rect 自行求解，不受影响。
  const inset = opts.inset != null ? opts.inset : 0.9
  if (inset > 0 && inset < 1 && winW >= sw * 0.999 && winH >= sh * 0.999) {
    const iw = Math.max(1, Math.round(winW * inset))
    const ih = Math.max(1, Math.round(winH * inset))
    // 以收窄后的宽度为准重算高度，保持 ar 精确
    if (iw / ih > ar) { winH = Math.max(1, Math.round(iw / ar)); winW = iw }
    else { winW = Math.max(1, Math.round(ih * ar)); winH = ih }
  }

  let loc = opts.location || 'center'
  let cx = 0.5, cy = 0.5

  if (loc === 'manual' && opts.rect) {
    cx = opts.rect.x + opts.rect.w / 2
    cy = opts.rect.y + opts.rect.h / 2
  } else if (loc === 'anchor') {
    const p = anchorPoint(opts.anchor)
    cx = p.x; cy = p.y
  } else if (loc === 'smart' && opts.subject) {
    const s = opts.subject
    cx = snapThird(s.x + s.w / 2)
    cy = snapThird(s.y + s.h / 2)
  } else if (loc === 'smart') {
    // 无主体 → 降级为居中锚点，如实记录
    loc = 'anchor'
    issues.push({ code: 'no-subject', level: 'info', params: {} })
  }

  // 窗口中心像素，clamp 使窗口完整落在源图内
  let px = cx * sw, py = cy * sh
  px = Math.min(sw - winW / 2, Math.max(winW / 2, px))
  py = Math.min(sh - winH / 2, Math.max(winH / 2, py))

  const rect = { x: 0, y: 0, w: winW, h: winH }
  if (loc === 'manual' && opts.rect) {
    // 手动框：以用户框选范围为基准，按 ratio 取内接（保持中心、不越界）
    let mw = opts.rect.w * sw, mh = opts.rect.h * sh
    if (mw / mh > ar) mh = mw / ar; else mw = mh * ar
    mw = Math.max(1, Math.min(sw, Math.round(mw)))
    mh = Math.max(1, Math.min(sh, Math.round(mh)))
    rect.w = mw; rect.h = mh
    let mx = cx * sw - mw / 2, my = cy * sh - mh / 2
    mx = Math.max(0, Math.min(sw - mw, mx))
    my = Math.max(0, Math.min(sh - mh, my))
    rect.x = Math.round(mx); rect.y = Math.round(my)
  } else {
    rect.x = Math.max(0, Math.min(sw - winW, Math.round(px - winW / 2)))
    rect.y = Math.max(0, Math.min(sh - winH, Math.round(py - winH / 2)))
  }

  // safeArea：主体（含外扩边距）是否完整落在窗口内 → 供质检标记
  if (opts.safeArea > 0 && opts.subject) {
    const s = opts.subject
    const padX = s.w * opts.safeArea, padY = s.h * opts.safeArea
    const sx = (s.x - padX) * sw, sy = (s.y - padY) * sh
    const ex = (s.x + s.w + padX) * sw, ey = (s.y + s.h + padY) * sh
    if (sx < rect.x || sy < rect.y || ex > rect.x + rect.w || ey > rect.y + rect.h) {
      issues.push({ code: 'subject-out-of-bounds', level: 'warning', params: {} })
    }
  }

  // 输出尺寸：默认跟随窗口；禁止放大（回退到窗口尺寸，按 ratio 精确化）
  let tw = opts.targetW || 0, th = opts.targetH || 0
  if (tw && th) {
    if (tw / th > ar) tw = Math.round(th * ar); else th = Math.round(tw / ar)
    if (tw > rect.w || th > rect.h) {
      issues.push({
        code: 'upscale-suppressed', level: 'warning',
        params: { requested: [tw, th], window: [rect.w, rect.h] },
      })
      tw = rect.w; th = rect.h
      if (tw / th > ar) tw = Math.round(th * ar); else th = Math.round(tw / ar)
    }
  } else {
    tw = rect.w; th = rect.h
  }
  tw = Math.max(1, Math.round(tw)); th = Math.max(1, Math.round(th))

  return { rect, target: { w: tw, h: th }, location: loc, issues }
}

/* ---------------- 轻量显著性检测 ---------------- */

function boxBlur(src, w, h, radius) {
  const r = Math.max(0, Math.round(radius))
  if (r === 0) return src.slice()
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, n = 0
      for (let k = -r; k <= r; k++) {
        const xx = x + k
        if (xx >= 0 && xx < w) { s += src[y * w + xx]; n++ }
      }
      tmp[y * w + x] = s / n
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, n = 0
      for (let k = -r; k <= r; k++) {
        const yy = y + k
        if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; n++ }
      }
      out[y * w + x] = s / n
    }
  }
  return out
}

/**
 * 轻量显著性：降采样 → 灰度 → (色差 + Sobel 梯度) → 盒式模糊 → 积分图滑窗取能量最大窗口。
 * 返回归一化 { x, y, w, h, score }（0..1）。纯 JS，确定性，可单测。
 */
export function detectSalientRegion(imageData, opts = {}) {
  const { data, width: sw, height: sh } = imageData
  if (!sw || !sh || !data) return { x: 0, y: 0, w: 1, h: 1, score: 0 }
  const maxEdge = opts.maxEdge || 256
  const scale = Math.min(1, maxEdge / Math.max(sw, sh))
  const w = Math.max(1, Math.round(sw * scale))
  const h = Math.max(1, Math.round(sh * scale))

  const gray = new Float32Array(w * h)
  let sum = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.min(sw - 1, Math.floor(x / scale))
      const sy = Math.min(sh - 1, Math.floor(y / scale))
      const i = (sy * sw + sx) * 4
      const g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      gray[y * w + x] = g
      sum += g
    }
  }
  const mean = sum / (w * h)

  const sal = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const dev = Math.abs(gray[i] - mean)
      const gx = (gray[y * w + Math.min(w - 1, x + 1)] - gray[y * w + Math.max(0, x - 1)]) / 2
      const gy = (gray[Math.min(h - 1, y + 1) * w + x] - gray[Math.max(0, y - 1) * w + x]) / 2
      sal[i] = dev + Math.hypot(gx, gy) * 0.5
    }
  }
  const blur = boxBlur(sal, w, h, opts.blurRadius || 2)

  // 滑窗大小：占图约 60%，按 ratio 内接
  const ratio = parseRatio(opts.ratio)
  const ar = ratio.w / ratio.h
  let winW, winH
  const cover = 0.6
  if (w / h > ar) { winH = Math.max(1, Math.round(h * cover)); winW = Math.min(w, Math.round(winH * ar)) }
  else { winW = Math.max(1, Math.round(w * cover)); winH = Math.min(h, Math.round(winW / ar)) }
  winW = Math.max(1, Math.min(w, winW)); winH = Math.max(1, Math.min(h, winH))

  // 积分图加速滑窗能量求和
  const integ = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      integ[(y + 1) * (w + 1) + x + 1] =
        blur[y * w + x] + integ[y * (w + 1) + x + 1] + integ[(y + 1) * (w + 1) + x] - integ[y * (w + 1) + x]
    }
  }
  let best = -1, bx = 0, by = 0
  const step = Math.max(1, Math.floor(Math.min(w, h) / 64))
  for (let y = 0; y + winH <= h; y += step) {
    for (let x = 0; x + winW <= w; x += step) {
      const s = integ[(y + winH) * (w + 1) + x + winW]
        - integ[y * (w + 1) + x + winW]
        - integ[(y + winH) * (w + 1) + x]
        + integ[y * (w + 1) + x]
      if (s > best) { best = s; bx = x; by = y }
    }
  }
  return {
    x: bx / w, y: by / h, w: winW / w, h: winH / h,
    score: best > 0 ? best / (winW * winH) : 0,
  }
}

/* ---------------- 裁剪 + 缩放 + 合成 ---------------- */

/**
 * 从 imageData 的 rect 区域采样到 target 尺寸，面积平均（box filter）+ 透明合成到背景。
 * 不放大：调用方（computeCropRect）已钳制 target ≤ 窗口，这里再做一次防御性钳制。
 * 输出 ImageData 兼容结构 { data: Uint8ClampedArray, width, height, colorSpace }。
 */
export function cropImageData(src, rect, target, opts = {}) {
  const bg = opts.background || DEFAULT_BG
  const outW = Math.max(1, Math.round(target.w))
  const outH = Math.max(1, Math.round(target.h))
  const out = new Uint8ClampedArray(outW * outH * 4)
  const rx = rect.x, ry = rect.y, rw = Math.max(1, rect.w), rh = Math.max(1, rect.h)
  const [br, bc, bb] = bg

  for (let dy = 0; dy < outH; dy++) {
    const sy0 = ry + (dy * rh) / outH
    const sy1 = ry + ((dy + 1) * rh) / outH
    const yi0 = Math.max(0, Math.floor(sy0))
    const yi1 = Math.min(src.height, Math.ceil(sy1))
    for (let dx = 0; dx < outW; dx++) {
      const sx0 = rx + (dx * rw) / outW
      const sx1 = rx + ((dx + 1) * rw) / outW
      const xi0 = Math.max(0, Math.floor(sx0))
      const xi1 = Math.min(src.width, Math.ceil(sx1))
      let pr = 0, pg = 0, pb = 0, pa = 0, wsum = 0
      for (let py = yi0; py < yi1; py++) {
        const oy = Math.min(sy1, py + 1) - Math.max(sy0, py)
        if (oy <= 0) continue
        for (let px = xi0; px < xi1; px++) {
          const ox = Math.min(sx1, px + 1) - Math.max(sx0, px)
          if (ox <= 0) continue
          const wt = ox * oy
          const i = (py * src.width + px) * 4
          const a = src.data[i + 3] / 255
          pr += src.data[i] * a * wt
          pg += src.data[i + 1] * a * wt
          pb += src.data[i + 2] * a * wt
          pa += a * wt
          wsum += wt
        }
      }
      const o = (dy * outW + dx) * 4
      if (wsum <= 0) {
        out[o] = br; out[o + 1] = bc; out[o + 2] = bb; out[o + 3] = 255
        continue
      }
      const cr = pr / wsum, cg = pg / wsum, cb = pb / wsum, ca = pa / wsum
      out[o] = cr + br * (1 - ca)
      out[o + 1] = cg + bc * (1 - ca)
      out[o + 2] = cb + bb * (1 - ca)
      out[o + 3] = 255
    }
  }
  return { data: out, width: outW, height: outH, colorSpace: 'srgb' }
}

/* ---------------- 统一执行计划 ---------------- */

/**
 * 统一执行计划（视图与单测共用）：串起显著性检测与窗口求解。
 * opts: { ratio, location, anchor, rect, safeArea, targetW, targetH, subjectHints, background }
 * subjectHints 为 Pro 接缝：外部主体框 [{x,y,w,h,score}]（归一化），命中则跳过内置显著性检测。
 * 返回 { rect, target, location, subject, ratio, issues }
 */
export function planCrop(imageData, opts = {}) {
  const issues = []
  const ratio = parseRatio(opts.ratio, issues)
  let subject = null

  if (opts.location === 'smart') {
    if (Array.isArray(opts.subjectHints) && opts.subjectHints.length) {
      const s = opts.subjectHints[0]
      subject = { x: s.x, y: s.y, w: s.w, h: s.h, score: s.score != null ? s.score : 1 }
    } else {
      subject = detectSalientRegion(imageData, { ratio: opts.ratio })
      if (!subject || subject.score <= 0) {
        issues.push({ code: 'low-salience', level: 'info', params: {} })
        subject = null
      }
    }
  }

  // [BUGFIX] computeCropRect 期望 ratio 为「字符串」（它内部自行 parseRatio）。
  // 早期这里误把上面 parseRatio 解析出的对象 {w,h} 传回去，导致 computeCropRect
  // 二次解析时判为非法 → 回退 1:1 —— 所有非 1:1 比例（2:3 / 9:16 / 16:9…）实际
  // 都按 1:1 裁剪，且带一条 ratio-invalid 警告。这里必须传原始 opts.ratio。
  const plan = computeCropRect(imageData, { ...opts, subject, ratio: opts.ratio })
  issues.push(...plan.issues)
  return {
    rect: plan.rect,
    target: plan.target,
    location: plan.location,
    subject,
    ratio,
    issues,
  }
}

/** 比例 → 稳定文件名片段（1:1 → 1x1，9:16 → 9x16） */
export function ratioSlug(input) {
  const r = parseRatio(input)
  const fmt = (n) => (Number.isInteger(n) ? String(n) : String(n).replace('.', 'p'))
  return fmt(r.w) + 'x' + fmt(r.h)
}
