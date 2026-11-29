<script setup>
// 视频区域编辑器：本地 <video> 预览 + contain 叠框 + 拖拽画框 / 移动 / 缩放 + 时间轴选帧。
// 零上传、零新增依赖；坐标换算复用 videoprivacy-core.js 的纯函数。
// region 结构：{ id, x, y, w, h, start, end, mode, intensity }（归一化 0..1）。
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { containRect, pointToNorm, normToPoint, normRectToRegion } from '../lib/videoprivacy-core.js'
import { T } from '../lib/i18n.dev.js'

const props = defineProps({
  src: { type: String, default: '' },
  videoW: { type: Number, default: 0 },
  videoH: { type: Number, default: 0 },
  duration: { type: Number, default: 0 },
  modelValue: { type: Array, default: () => [] },
  readonly: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'change-time', 'select'])

function selectRegion(id) {
  selectedId.value = id
  emit('select', id)
}

const stage = ref(null)
const vid = ref(null)
const curTime = ref(0)
const stageSize = ref({ w: 0, h: 0 })
const draft = ref(null)
const selectedId = ref(null)
let ro = null
let drag = null // { kind:'draw'|'move'|'resize', id, handle, startNorm, orig }

const drawRect = computed(() => containRect(props.videoW, props.videoH, stageSize.value.w, stageSize.value.h))
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

function measure() {
  if (!stage.value) return
  stageSize.value = { w: stage.value.clientWidth, h: stage.value.clientHeight }
}
onMounted(() => {
  measure()
  try {
    ro = new ResizeObserver(measure)
    if (stage.value) ro.observe(stage.value)
  } catch { /* 老浏览器忽略，窗口 resize 时仍可手动触发 */ }
})
onBeforeUnmount(() => { if (ro) ro.disconnect() })

watch(() => props.src, () => { curTime.value = 0; selectedId.value = null; draft.value = null })

function localPoint(ev) {
  const el = stage.value
  if (!el) return { x: 0, y: 0 }
  const r = el.getBoundingClientRect()
  return { x: ev.clientX - r.left, y: ev.clientY - r.top }
}

/** region → overlay 内的 CSS 像素框（相对 stage 容器） */
function boxStyle(r) {
  const a = normToPoint(r.x, r.y, drawRect.value)
  const b = normToPoint(r.x + r.w, r.y + r.h, drawRect.value)
  return {
    left: a.x + 'px', top: a.y + 'px',
    width: Math.max(0, b.x - a.x) + 'px', height: Math.max(0, b.y - a.y) + 'px',
  }
}

function onDown(ev) {
  if (props.readonly || !props.src) return
  const p = localPoint(ev)
  const n = pointToNorm(p.x, p.y, drawRect.value)
  // 命中已有框？交给 handle / 框体拖动
  const hit = hitTest(p)
  if (hit) {
    selectRegion(hit.id)
    drag = { kind: 'move', id: hit.id, startNorm: n, orig: { ...hit.region }, startPx: p }
    bindMove()
    ev.preventDefault()
    return
  }
  selectRegion(null)
  drag = { kind: 'draw', startNorm: n }
  draft.value = { x: n.x, y: n.y, w: 0, h: 0 }
  bindMove()
  ev.preventDefault()
}

function onResizeDown(ev, region, handle) {
  if (props.readonly) return
  ev.stopPropagation()
  const p = localPoint(ev)
  const n = pointToNorm(p.x, p.y, drawRect.value)
  selectRegion(region.id)
  drag = { kind: 'resize', id: region.id, handle, startNorm: n, orig: { ...region } }
  bindMove()
  ev.preventDefault()
}

function hitTest(px) {
  // 从后往前命中（后画的在上层）
  const list = props.modelValue
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i]
    const a = normToPoint(r.x, r.y, drawRect.value)
    const b = normToPoint(r.x + r.w, r.y + r.h, drawRect.value)
    if (px.x >= a.x && px.x <= b.x && px.y >= a.y && px.y <= b.y) return { id: r.id, region: r }
  }
  return null
}

function bindMove() {
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp, { once: true })
}

function onMove(ev) {
  if (!drag) return
  const p = localPoint(ev)
  const n = pointToNorm(p.x, p.y, drawRect.value)
  if (drag.kind === 'draw') {
    draft.value = normRectToRegion(drag.startNorm.x, drag.startNorm.y, n.x, n.y)
  } else if (drag.kind === 'move') {
    const dx = n.x - drag.startNorm.x
    const dy = n.y - drag.startNorm.y
    const o = drag.orig
    const w = o.w, h = o.h
    const x = Math.max(0, Math.min(1 - w, o.x + dx))
    const y = Math.max(0, Math.min(1 - h, o.y + dy))
    updateRegion(drag.id, { x, y })
  } else if (drag.kind === 'resize') {
    applyResize(drag, n)
  }
}

/** 8 handle 缩放：按 handle 方向改对应边，保持对边不动 */
function applyResize(d, n) {
  const o = d.orig
  let { x, y, w, h } = o
  const hnd = d.handle
  if (hnd.includes('w')) { const nx = Math.min(n.x, x + w - 0.02); w = x + w - nx; x = nx }
  if (hnd.includes('e')) { w = Math.max(0.02, n.x - x) }
  if (hnd.includes('n')) { const ny = Math.min(n.y, y + h - 0.02); h = y + h - ny; y = ny }
  if (hnd.includes('s')) { h = Math.max(0.02, n.y - y) }
  x = Math.max(0, Math.min(x, 1 - 0.02))
  y = Math.max(0, Math.min(y, 1 - 0.02))
  w = Math.max(0.02, Math.min(w, 1 - x))
  h = Math.max(0.02, Math.min(h, 1 - y))
  updateRegion(d.id, { x, y, w, h })
}

function updateRegion(id, patch) {
  emit('update:modelValue', props.modelValue.map((r) => (r.id === id ? { ...r, ...patch } : r)))
}

function onUp() {
  window.removeEventListener('pointermove', onMove)
  if (!drag) return
  if (drag.kind === 'draw' && draft.value && draft.value.w > 0.02 && draft.value.h > 0.02) {
    emit('update:modelValue', [...props.modelValue, { ...draft.value }])
  }
  draft.value = null
  drag = null
}

function seek() {
  const v = vid.value
  if (!v) return
  v.pause()
  const t = Math.max(0, Math.min(props.duration || 0, Number(curTime.value) || 0))
  try { v.currentTime = t } catch { /* 忽略无效 seek */ }
  emit('change-time', t)
}

function removeSelected() {
  if (props.readonly || selectedId.value == null) return
  emit('update:modelValue', props.modelValue.filter((r) => r.id !== selectedId.value))
  selectRegion(null)
}

defineExpose({ seek, removeSelected })
</script>

<template>
  <div class="vre">
    <div
      ref="stage"
      class="vre-stage"
      :class="{ readonly }"
      @pointerdown="onDown"
    >
      <video
        ref="vid"
        class="vre-video"
        :src="src"
        muted
        playsinline
        preload="auto"
      />
      <div class="vre-overlay">
        <div
          v-for="r in modelValue"
          :key="r.id"
          class="vre-box"
          :class="{ selected: r.id === selectedId }"
          :style="boxStyle(r)"
          @pointerdown.stop="onDown"
        >
          <span class="vre-tag">#{{ r.id }}</span>
          <template v-if="!readonly && r.id === selectedId">
            <i
              v-for="hnd in HANDLES"
              :key="hnd"
              class="vre-handle"
              :class="'hre-' + hnd"
              @pointerdown.stop="onResizeDown($event, r, hnd)"
            />
          </template>
        </div>
        <div v-if="draft" class="vre-box vre-draft" :style="boxStyle(draft)" />
      </div>
    </div>
    <div v-if="src" class="vre-timeline">
      <input
        type="range"
        class="vre-seek"
        min="0"
        :max="duration || 0"
        step="0.1"
        v-model.number="curTime"
        @input="seek"
      />
      <span class="vre-time">{{ curTime.toFixed(1) }}s / {{ (duration || 0).toFixed(1) }}s</span>
      <button v-if="!readonly && selectedId != null" class="btn tiny" type="button" @click="removeSelected">
        {{ T('ui.videoPrivacy.vreRemove') }}
      </button>
      <span class="vre-hint">{{ T('ui.videoPrivacy.vreHint') }}</span>
    </div>
  </div>
</template>

<style scoped>
.vre { margin: 10px 0; }
.vre-stage {
  position: relative; width: 100%; aspect-ratio: 16 / 9; max-height: 460px;
  background: #000; border-radius: 10px; overflow: hidden; touch-action: none;
  border: 1px solid var(--line, rgba(120,150,200,.16)); cursor: crosshair;
}
.vre-stage.readonly { cursor: default; }
.vre-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; pointer-events: none; }
.vre-overlay { position: absolute; inset: 0; pointer-events: none; }
.vre-box {
  position: absolute; box-sizing: border-box;
  border: 2px solid rgba(255,196,64,.95); background: rgba(255,196,64,.14);
  pointer-events: auto; cursor: move; border-radius: 3px;
}
.vre-box.selected { border-color: #6cf; background: rgba(102,204,255,.16); }
.vre-draft { border-style: dashed; cursor: default; }
.vre-tag {
  position: absolute; top: -18px; left: -2px; font-size: 11px; line-height: 16px;
  padding: 0 5px; border-radius: 4px; background: rgba(0,0,0,.7); color: #ffd166; white-space: nowrap;
}
.vre-handle {
  position: absolute; width: 10px; height: 10px; background: #6cf; border: 1px solid #fff;
  border-radius: 2px; transform: translate(-50%, -50%);
}
.hre-nw { left: 0; top: 0; cursor: nwse-resize; }
.hre-n  { left: 50%; top: 0; cursor: ns-resize; }
.hre-ne { left: 100%; top: 0; cursor: nesw-resize; }
.hre-e  { left: 100%; top: 50%; cursor: ew-resize; }
.hre-se { left: 100%; top: 100%; cursor: nwse-resize; }
.hre-s  { left: 50%; top: 100%; cursor: ns-resize; }
.hre-sw { left: 0; top: 100%; cursor: nesw-resize; }
.hre-w  { left: 0; top: 50%; cursor: ew-resize; }
.vre-timeline { display: flex; align-items: center; gap: 10px; margin-top: 8px; flex-wrap: wrap; }
.vre-seek { flex: 1; min-width: 160px; }
.vre-time { font-size: 12px; color: var(--muted, #93a2bd); font-variant-numeric: tabular-nums; }
.vre-hint { font-size: 11.5px; color: var(--muted, #93a2bd); }
.btn.tiny { padding: 2px 8px; font-size: 11px; }
</style>
