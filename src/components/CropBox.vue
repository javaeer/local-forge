<script setup>
// 轻量裁剪框组件：在 canvas 上绘制图片 + 半透明遮罩 + 可拖拽裁剪框。
// 两种模式：readonly（预览墙画框，只读）与交互模式（拖拽移动 / 四角缩放，锁定比例）。
// 归一化 rect（0..1）进出，与 crop.js 的 rect 语义一致；预览与成品共用同一套换算。
import { ref, watch, onMounted, nextTick } from 'vue'

const props = defineProps({
  imageData: { type: Object, default: null },      // { data, width, height }
  rect: { type: Object, default: () => ({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 }) },
  ratio: { type: String, default: '1:1' },          // 锁定比例
  readonly: { type: Boolean, default: false },
  displayW: { type: Number, default: 220 },         // 显示宽度（高度按比例）
})
const emit = defineEmits(['update:rect'])

const canvas = ref(null)
const drag = ref(null) // { mode:'move'|'nw'|'ne'|'sw'|'se'|'draw', start, rect0 }

const ratioVal = () => {
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(props.ratio)
  return m ? Number(m[1]) / Number(m[2]) : 1
}
const displayH = () => {
  if (!props.imageData) return Math.round(props.displayW * 0.75)
  return Math.round(props.displayW * props.imageData.height / props.imageData.width)
}

function cssVar(name, fallback) {
  try {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
  } catch { return fallback }
}

function draw() {
  const c = canvas.value
  if (!c || !props.imageData) return
  const W = c.width, H = c.height
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, W, H)
  // 底图：用临时 canvas 承载 ImageData 再缩放绘制
  const tmp = document.createElement('canvas')
  tmp.width = props.imageData.width; tmp.height = props.imageData.height
  tmp.getContext('2d').putImageData(new ImageData(props.imageData.data, props.imageData.width, props.imageData.height), 0, 0)
  ctx.drawImage(tmp, 0, 0, W, H)

  const { x, y, w, h } = props.rect
  const rx = x * W, ry = y * H, rw = w * W, rh = h * H
  // 遮罩（框外压暗）：四块矩形
  ctx.fillStyle = 'rgba(0,0,0,0.55)'
  ctx.fillRect(0, 0, W, ry)
  ctx.fillRect(0, ry + rh, W, H - ry - rh)
  ctx.fillRect(0, ry, rx, rh)
  ctx.fillRect(rx + rw, ry, W - rx - rw, rh)
  const accent = cssVar('--accent', 'rgb(180, 85, 31)')
  // 裁剪框
  ctx.strokeStyle = accent
  ctx.lineWidth = 2
  ctx.strokeRect(rx, ry, rw, rh)
  // 三分线
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'
  ctx.lineWidth = 1
  for (let i = 1; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(rx + (rw * i) / 3, ry); ctx.lineTo(rx + (rw * i) / 3, ry + rh); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(rx, ry + (rh * i) / 3); ctx.lineTo(rx + rw, ry + (rh * i) / 3); ctx.stroke()
  }
  if (!props.readonly) {
    ctx.fillStyle = accent
    const hs = 7
    for (const [hx, hy] of [[rx, ry], [rx + rw, ry], [rx, ry + rh], [rx + rw, ry + rh]]) {
      ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs)
    }
  }
}

function emitRect(r) {
  // 钳制在 0..1，保持比例（以 rect 中心为基准缩放）
  const ar = ratioVal()
  let w = Math.max(0.05, Math.min(1, r.w))
  let h = Math.max(0.05, Math.min(1, r.h))
  // 归一化坐标要考虑显示宽高比：比例锁定按「像素」而非归一化值
  const c = canvas.value
  const pxW = c ? c.width : 1, pxH = c ? c.height : 1
  let pxWidth = w * pxW, pxHeight = h * pxH
  if (pxWidth / pxHeight > ar) pxHeight = pxWidth / ar
  else pxWidth = pxHeight * ar
  w = Math.min(1, pxWidth / pxW); h = Math.min(1, pxHeight / pxH)
  // [B] move 模式：当 rect 覆盖整图（w≈1 或 h≈1）时，1-w=0 会让 x 被钳死为 0，
  // 整框无法移动。仅在此情形放宽钳制上限到 1（越界由 crop.js 的 manual 分支 clamp 兜底）；
  // 框小于整图时仍用 1-w 钳制，避免预览框越界。draw 模式从零画框，左上角本就落在 0..1。
  const relaxing = drag.value && (drag.value.mode === 'draw'
    || (drag.value.mode === 'move' && w >= 0.999))
  const maxX = relaxing ? 1 : 1 - w
  const maxY = relaxing ? 1 : 1 - h
  let x = Math.max(0, Math.min(maxX, r.x))
  let y = Math.max(0, Math.min(maxY, r.y))
  emit('update:rect', { x, y, w, h })
}

function point(e) {
  const c = canvas.value
  const r = c.getBoundingClientRect()
  const src = e.touches ? e.touches[0] : e
  return { x: (src.clientX - r.left) / r.width, y: (src.clientY - r.top) / r.height }
}

function onDown(e) {
  if (props.readonly) return
  const p = point(e)
  const { x, y, w, h } = props.rect
  // 判断命中：四角 9px 容差 → 缩放；框内 → 移动
  const tol = 12 / canvas.value.clientWidth
  let mode = null
  if (Math.abs(p.x - x) < tol && Math.abs(p.y - y) < tol) mode = 'nw'
  else if (Math.abs(p.x - (x + w)) < tol && Math.abs(p.y - y) < tol) mode = 'ne'
  else if (Math.abs(p.x - x) < tol && Math.abs(p.y - (y + h)) < tol) mode = 'sw'
  else if (Math.abs(p.x - (x + w)) < tol && Math.abs(p.y - (y + h)) < tol) mode = 'se'
  else if (p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h) mode = 'move'
  // [B] 框外空白：进入 draw 模式，从按下点拖出一个全新的框（不再直接 return）
  if (!mode) mode = 'draw'
  drag.value = { mode, start: p, rect0: { x, y, w, h }, canvas: canvas.value }
  e.preventDefault()
}

function onMove(e) {
  if (!drag.value) return
  const p = point(e)
  const { mode, start, rect0 } = drag.value
  const dx = p.x - start.x, dy = p.y - start.y
  if (mode === 'draw') {
    // [B] 框外拖新框：以按下点为左上角，拖到当前点形成新框，交 emitRect 锁比例
    let nx = Math.min(start.x, p.x), ny = Math.min(start.y, p.y)
    let nw = Math.abs(dx), nh = Math.abs(dy)
    // 拖动距离过小视为误点，忽略
    if (nw * (canvas.value?.width || 1) < 8 && nh * (canvas.value?.height || 1) < 8) return
    emitRect({ x: nx, y: ny, w: nw, h: nh })
  } else if (mode === 'move') {
    emitRect({ ...rect0, x: rect0.x + dx, y: rect0.y + dy })
  } else {
    // 角点缩放：以对角为锚，改 w/h，再由 emitRect 锁定比例
    let x = rect0.x, y = rect0.y, w = rect0.w, h = rect0.h
    if (mode === 'se') { w = rect0.w + dx; h = rect0.h + dy }
    else if (mode === 'nw') { x = rect0.x + dx; y = rect0.y + dy; w = rect0.w - dx; h = rect0.h - dy }
    else if (mode === 'ne') { y = rect0.y + dy; w = rect0.w + dx; h = rect0.h - dy }
    else if (mode === 'sw') { x = rect0.x + dx; w = rect0.w - dx; h = rect0.h + dy }
    if (w < 0.05) { x = rect0.x + rect0.w - 0.05; w = 0.05 }
    if (h < 0.05) { y = rect0.y + rect0.h - 0.05; h = 0.05 }
    emitRect({ x, y, w, h })
  }
}

function onUp() { drag.value = null }

function onKey(e) {
  if (props.readonly) return
  const step = e.shiftKey ? 0.05 : 0.01
  const { x, y, w, h } = props.rect
  let r = { x, y, w, h }
  if (e.key === 'ArrowLeft') r.x -= step
  else if (e.key === 'ArrowRight') r.x += step
  else if (e.key === 'ArrowUp') r.y -= step
  else if (e.key === 'ArrowDown') r.y += step
  else return
  e.preventDefault()
  emitRect(r)
}

watch(() => [props.rect, props.imageData, props.ratio], () => nextTick(draw), { deep: true })
onMounted(draw)
</script>

<template>
  <canvas
    ref="canvas"
    class="crop-box"
    :class="{ readonly }"
    :width="displayW"
    :height="displayH()"
    :style="{ width: displayW + 'px', height: displayH() + 'px' }"
    :tabindex="readonly ? -1 : 0"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @pointerleave="onUp"
    @keydown="onKey"
  ></canvas>
</template>

<style scoped>
.crop-box {
  display: block;
  border-radius: 8px;
  border: 1px solid var(--line, rgba(120, 150, 200, .18));
  background: var(--panel-2, rgba(28, 37, 60, .55));
  touch-action: none;
  max-width: 100%;
}
.crop-box:not(.readonly) { cursor: crosshair; }
.crop-box:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
