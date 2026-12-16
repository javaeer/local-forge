<script setup>
// 后台任务中心 UI（阶段二 B-4）：顶栏角标 + 抽屉。
// 任务脱离页面在后台跑，用户可自由切工具；这里统一看进度/下载/取消/重试。
import { ref, computed } from 'vue'
import {
  allTasks, activeCount, doneCount, requestCancel, retry, clearDone, removeTask,
} from '../lib/task-store.js'
import { downloadBlob, formatSize } from '../utils.js'
import { T } from '../lib/i18n.dev.js'

const open = ref(false)
const toggle = () => { open.value = !open.value }
const close = () => { open.value = false }
const hasFinished = computed(() => allTasks.value.some(
  (t) => t.status === 'done' || t.status === 'error' || t.status === 'cancelled',
))

const STATUS = {
  queued: { cls: 'queued', icon: 'bi-hourglass-split', key: 'taskCenter.queued' },
  running: { cls: 'running', icon: 'bi-arrow-repeat', key: 'taskCenter.active' },
  done: { cls: 'done', icon: 'bi-check-circle-fill', key: 'taskCenter.done' },
  error: { cls: 'error', icon: 'bi-exclamation-triangle-fill', key: 'taskCenter.error' },
  cancelled: { cls: 'cancelled', icon: 'bi-slash-circle', key: 'taskCenter.cancelled' },
}
const statusOf = (s) => STATUS[s] || STATUS.queued
const fileCount = (t) => (t && t.files ? t.files.length : 0)
const pct = (t) => Math.round((t.progress || 0) * 100)
const resultName = (t) => (t.result && t.result.name) || (t.tool || 'result')
const resultSize = (t) => (t.result && t.result.blob ? formatSize(t.result.blob.size) : '')

function downloadOne(t) {
  if (t.result && t.result.blob) downloadBlob(t.result.blob, t.result.name)
}
function downloadMulti(t) {
  if (!t.results) return
  for (const r of t.results) if (r && r.blob) downloadBlob(r.blob, r.name)
}
</script>

<template>
  <div class="tc-wrap">
    <button
      class="tc-badge" type="button" data-testid="task-center-toggle"
      :title="T('taskCenter.open')" :aria-label="T('taskCenter.open')"
      :aria-expanded="open" @click="toggle"
    >
      <i class="bi bi-list-task"></i>
      <span v-if="activeCount" class="tc-count" data-testid="task-center-count">{{ activeCount }}</span>
    </button>

    <!-- 抽屉必须 Teleport 到 body：顶栏有 backdrop-filter，会为 fixed 后代创建包含块，
         抽屉不逃离就会被压在 60px 高的顶栏里无法展开（任务中心积压在头部）。 -->
    <Teleport to="body">
      <transition name="tc">
        <div v-if="open" class="tc-scrim" @click.self="close">
          <aside class="tc-panel" role="dialog" :aria-label="T('taskCenter.title')">
            <header class="tc-head">
              <h2><i class="bi bi-list-task"></i> {{ T('taskCenter.title') }}</h2>
              <button class="tc-x" type="button" @click="close" :aria-label="T('app.keyClose')"><i class="bi bi-x-lg"></i></button>
            </header>
            <p class="tc-note"><i class="bi bi-shield-lock"></i> {{ T('taskCenter.sessionOnly') }}</p>

            <div class="tc-list">
              <div v-if="!allTasks.length" class="tc-empty" data-testid="task-center-empty">
                <i class="bi bi-inbox"></i>
                <span>{{ T('taskCenter.empty') }}</span>
              </div>

              <div v-for="t in allTasks" :key="t.id" class="tc-item" :class="statusOf(t.status).cls" :data-status="t.status">
                <div class="tc-row">
                  <span class="tc-status"><i class="bi" :class="statusOf(t.status).icon"></i> {{ T(statusOf(t.status).key) }}</span>
                  <span class="tc-label">{{ t.label || t.tool }}</span>
                  <span class="tc-files">{{ fileCount(t) }} {{ T(fileCount(t) === 1 ? 'taskCenter.file' : 'taskCenter.files') }}</span>
                </div>

                <div v-if="t.status === 'running' || t.status === 'queued'" class="tc-progress">
                  <span :style="{ width: pct(t) + '%' }"></span>
                </div>
                <div v-if="t.status === 'error'" class="tc-error">{{ t.error }}</div>

                <div class="tc-actions">
                  <button
                    v-if="t.status === 'queued' || t.status === 'running'"
                    class="tc-btn" type="button" @click="requestCancel(t.id)"
                  >{{ T('taskCenter.cancel') }}</button>
                  <button
                    v-if="t.status === 'error' || t.status === 'cancelled'"
                    class="tc-btn" type="button" @click="retry(t.id)"
                  >{{ T('taskCenter.retry') }}</button>
                  <button
                    v-if="t.status === 'done' && t.result"
                    class="tc-btn primary" type="button" data-testid="task-center-download"
                    @click="downloadOne(t)"
                  ><i class="bi bi-download"></i> {{ T('taskCenter.download') }} · {{ resultSize(t) }}</button>
                  <button
                    v-if="t.status === 'done' && t.results"
                    class="tc-btn primary" type="button" data-testid="task-center-download-multi"
                    @click="downloadMulti(t)"
                  ><i class="bi bi-download"></i> {{ T('taskCenter.download') }} ({{ t.results.length }})</button>
                  <button
                    v-if="t.status !== 'queued' && t.status !== 'running'"
                    class="tc-btn ghost" type="button" @click="removeTask(t.id)"
                  >{{ T('taskCenter.remove') }}</button>
                </div>
              </div>
            </div>

            <footer v-if="hasFinished" class="tc-foot">
              <button class="tc-btn ghost" type="button" @click="clearDone">{{ T('taskCenter.clearDone') }}</button>
            </footer>
          </aside>
        </div>
      </transition>
    </Teleport>
  </div>
</template>

<style scoped>
.tc-wrap { display: inline-flex; }
.tc-badge {
  position: relative; display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 38px; height: 38px; border-radius: 10px; cursor: pointer; font-size: 17px;
  border: 1px solid var(--line-strong, rgba(120,150,200,.32));
  background: var(--panel-2, rgba(28,37,60,.75)); color: var(--txt, #e8edf7); transition: .15s;
}
.tc-badge:hover { border-color: var(--accent, #38bdf8); color: var(--accent, #38bdf8); }
.tc-count {
  position: absolute; top: -5px; right: -5px; min-width: 18px; height: 18px; padding: 0 4px;
  display: inline-flex; align-items: center; justify-content: center;
  border-radius: 9px; font-size: 11px; font-weight: 800; color: #fff;
  background: var(--accent, #38bdf8); border: 2px solid var(--panel-solid, #121a2c);
}
.tc-scrim {
  position: fixed; inset: 0; z-index: 65; background: rgba(4,8,16,.5); backdrop-filter: blur(2px);
  display: flex; justify-content: flex-end;
}
.tc-panel {
  width: min(94vw, 420px); height: 100%; overflow: auto;
  background: var(--panel-solid, #121a2c); color: var(--txt, #e8edf7);
  border-left: 1px solid var(--line-strong, rgba(120,150,200,.32));
  box-shadow: -12px 0 40px rgba(0,0,0,.45);
  display: flex; flex-direction: column;
}
.tc-head {
  display: flex; align-items: center; gap: 8px; padding: 16px 16px 10px;
  border-bottom: 1px solid var(--line, rgba(120,150,200,.16));
}
.tc-head h2 { flex: 1; margin: 0; font-size: 16px; display: flex; align-items: center; gap: 8px; }
.tc-head h2 i { color: var(--accent, #38bdf8); }
.tc-x { border: none; background: transparent; color: var(--muted, #93a2bd); font-size: 17px; cursor: pointer; padding: 4px 6px; border-radius: 8px; }
.tc-x:hover { color: var(--txt); background: var(--panel-2); }
.tc-note {
  margin: 0; padding: 10px 16px; font-size: 12px; line-height: 1.5;
  color: var(--muted, #93a2bd); background: var(--panel-2, rgba(28,37,60,.5));
  border-bottom: 1px solid var(--line);
}
.tc-note i { color: var(--accent-2, #34d399); margin-right: 4px; }
.tc-list { flex: 1; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.tc-empty {
  display: flex; flex-direction: column; align-items: center; gap: 10px;
  padding: 48px 16px; color: var(--faint, #6b7a96); font-size: 13px;
}
.tc-empty i { font-size: 30px; }
.tc-item {
  padding: 12px; border-radius: 12px; font-size: 13px;
  border: 1px solid var(--line, rgba(120,150,200,.16)); background: var(--panel-2, rgba(28,37,60,.5));
}
.tc-item.done { border-color: rgba(52,211,153,.4); }
.tc-item.error { border-color: rgba(248,113,113,.45); }
.tc-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.tc-status { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; white-space: nowrap; }
.tc-item.running .tc-status { color: var(--accent, #38bdf8); }
.tc-item.queued .tc-status { color: var(--muted, #93a2bd); }
.tc-item.done .tc-status { color: var(--accent-2, #34d399); }
.tc-item.error .tc-status { color: var(--danger, #f87171); }
.tc-item.cancelled .tc-status { color: var(--faint, #6b7a96); }
.tc-item.running .tc-status i { animation: tc-spin 1.1s linear infinite; }
@keyframes tc-spin { to { transform: rotate(360deg); } }
.tc-label { flex: 1; font-weight: 600; word-break: break-word; }
.tc-files { color: var(--faint, #6b7a96); white-space: nowrap; }
.tc-progress { margin-top: 10px; height: 6px; border-radius: 3px; overflow: hidden; background: rgba(120,150,200,.2); }
.tc-progress span { display: block; height: 100%; background: var(--grad, linear-gradient(120deg,#38bdf8,#a78bfa)); transition: width .2s; }
.tc-error { margin-top: 8px; color: var(--danger, #f87171); font-size: 12px; word-break: break-word; }
.tc-actions { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
.tc-btn {
  padding: 6px 11px; border-radius: 8px; font-size: 12px; cursor: pointer; transition: .12s;
  border: 1px solid var(--line-strong, rgba(120,150,200,.32));
  background: var(--panel-solid, #121a2c); color: var(--txt, #e8edf7);
}
.tc-btn:hover { border-color: var(--accent, #38bdf8); color: var(--accent, #38bdf8); }
.tc-btn.primary { border-color: var(--accent, #38bdf8); color: var(--accent, #38bdf8); }
.tc-btn.ghost { border-color: transparent; background: transparent; color: var(--faint, #6b7a96); }
.tc-foot { padding: 10px 12px 18px; border-top: 1px solid var(--line); }
.tc-enter-active, .tc-leave-active { transition: .18s ease; }
.tc-enter-from .tc-panel, .tc-leave-to .tc-panel { transform: translateX(30px); opacity: 0; }
.tc-enter-from, .tc-leave-to { opacity: 0; }
</style>
