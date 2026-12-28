<script setup>
import { onMounted as _onMountedStaged } from 'vue'
import { consumeStagedFiles } from '../lib/drop-files.js'
import { usePane } from '../lib/pane.js'
const { pane, panes, hasPane, setPane } = usePane('edit', ['edit', 'preview'])
// 公众号排版：Markdown → 微信兼容内联样式 HTML，并支持多端输出 / 模板 / 自定义主题 /
// 图片压缩 / 粘贴截图 / SVG→PNG / 元数据校对 / 报告导出 / 批量 / 草稿 / 离线发布包。
// 纯浏览器本地编译：不联网、不上传、不调用微信接口；产物只写入剪贴板 / 下载为文件。
// 渲染内核见 src/lib/wechat.js（零依赖纯函数）+ src/lib/wechat-extra.js（多端 / 数据能力）。
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import HelpTip from '../components/HelpTip.vue'
import NextSteps from '../components/NextSteps.vue'
import { WECHAT_THEMES, WECHAT_SAMPLE, getTheme, parseDocument } from '../lib/wechat.js'
import {
  renderDocument, RENDER_TARGETS, targetLabel, targetHint,
  WECHAT_TEMPLATES, templateLabel,
  exportTheme, importTheme, checkMetadata,
  buildStoreZip, zipEntry, publishPackageFiles,
  describeIssue,
} from '../lib/wechat-extra.js'
import { downloadBlob } from '../utils.js'
import { pushToast } from '../lib/toast.js'
import { askConfirm } from '../lib/confirm.js'
import { T } from '../lib/i18n.dev.js'
import { locale } from '../lib/i18n.js'
import { consumePendingText, consumePending } from '../lib/workflow.js'

const md = ref(WECHAT_SAMPLE)
const theme = ref('ink')            // 主题 id（内置或自定义）
const target = ref('wechat')        // 输出平台
const templateId = ref('blank')     // 文章模板
const fontSize = ref(16)
const lineHeight = ref(1.75)
const smartSpace = ref(true)
const footnoteLinks = ref(true)
const macStyle = ref(true)
const images = ref({})
const previewOn = ref(true)
const fileInput = ref(null)
const imageInput = ref(null)
const themeInput = ref(null)
const batchInput = ref(null)
const customThemes = ref([])
const compressOn = ref(false)
const compressMaxEdge = ref(1200)
const compressQuality = ref(0.82)
const drafts = ref([])
const fullPreview = ref(false)
const isSample = computed(() => md.value === WECHAT_SAMPLE)
const pendingCount = computed(() => issues.value.length + metaIssues.value.length)
const themeName = computed(() => allThemes.value.find((t) => t.id === theme.value)?.name || theme.value)

const DRAFT_KEY = 'localforge.wechat.drafts'
const isWechat = computed(() => target.value === 'wechat')

// 主题对象（内置或自定义）；传对象给内核，getTheme 会先净化颜色
const themeValue = computed(() => {
  const c = customThemes.value.find((t) => t.id === theme.value)
  if (c) return c
  return WECHAT_THEMES.find((t) => t.id === theme.value) || WECHAT_THEMES[0]
})
const allThemes = computed(() => [...WECHAT_THEMES, ...customThemes.value])

// 统一多端渲染：wechat 走抗清洗内核，其余走通用语义渲染器
const result = computed(() => renderDocument(parseDocument(md.value), {
  target: target.value,
  options: {
    theme: themeValue.value,
    fontSize: fontSize.value,
    lineHeight: lineHeight.value,
    smartSpace: smartSpace.value,
    footnoteLinks: footnoteLinks.value,
    macStyle: macStyle.value,
    images: images.value,
  },
}))

const imageCount = computed(() => Object.keys(images.value).length)
// 诊断 code → 本地化文案（5 语言），errors/warnings 由内核派生，二者一致
const issues = computed(() => (result.value.report.issues || [])
  .map((i) => ({ level: i.level, text: describeIssue(i, locale.value) })))
const metadata = computed(() => checkMetadata(md.value))
const metaIssues = computed(() => (metadata.value.issues || [])
  .map((i) => ({ level: i.level, text: describeIssue(i, locale.value) })))
const targetNote = computed(() => targetHint(target.value, locale.value))

/* ---------------- 文件读取 / 图片处理 ---------------- */
function readAsText(file) { return file.text() }
function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result || ''))
    r.onerror = () => reject(new Error('FileReader failed'))
    r.readAsDataURL(file)
  })
}
function measure(url) {
  return new Promise((resolve) => {
    const im = new Image()
    im.onload = () => resolve({ w: im.naturalWidth, h: im.naturalHeight })
    im.onerror = () => resolve({ w: 0, h: 0 })
    im.src = url
  })
}
// SVG → Canvas → PNG：微信会清洗 SVG defs/marker/id，纯本地先栅格化再内嵌
function svgToPng(url) {
  return new Promise((resolve, reject) => {
    const im = new Image()
    im.onload = () => {
      const c = document.createElement('canvas')
      c.width = im.naturalWidth || 800
      c.height = im.naturalHeight || 600
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height)
      resolve(c.toDataURL('image/png'))
    }
    im.onerror = () => reject(new Error('SVG decode failed'))
    im.src = url
  })
}
// Canvas 有损压缩：等比缩放 + 白底 JPEG，显著降低 DataURL 体积（纯本地、零依赖）
function compressDataUrl(url) {
  return new Promise((resolve) => {
    const im = new Image()
    im.onload = () => {
      const scale = Math.min(1, compressMaxEdge.value / Math.max(im.naturalWidth, im.naturalHeight, 1))
      const w = Math.max(1, Math.round(im.naturalWidth * scale))
      const h = Math.max(1, Math.round(im.naturalHeight * scale))
      const c = document.createElement('canvas')
      c.width = w; c.height = h
      const cx = c.getContext('2d')
      cx.fillStyle = 'rgb(255, 255, 255)'; cx.fillRect(0, 0, w, h) // 透明 → 白底，避免 JPEG 变黑
      cx.drawImage(im, 0, 0, w, h)
      resolve({ src: c.toDataURL('image/jpeg', compressQuality.value), w, h })
    }
    im.onerror = () => resolve({ src: url, w: 0, h: 0 })
    im.src = url
  })
}

async function addImageFile(f) {
  if (!/^image\//.test(f.type) && !/\.svg$/i.test(f.name)) return
  const raw = await readAsDataUrl(f)
  let entry, toastKey
  if (/\.svg$/i.test(f.name) || f.type === 'image/svg+xml') {
    entry = { src: await svgToPng(raw), w: 0, h: 0 }
    toastKey = 'views.wechatArticle.toastSvgConverted'
  } else if (compressOn.value) {
    entry = await compressDataUrl(raw)
    toastKey = 'views.wechatArticle.toastCompressed'
  } else {
    const { w, h } = await measure(raw)
    entry = { src: raw, w, h }
    toastKey = 'views.wechatArticle.toastImage'
  }
  const key = f.name.replace(/\.svg$/i, '.png')
  images.value = { ...images.value, [key]: entry }
  pushToast('ok', T(toastKey, { name: f.name }))
  return key
}

function loadStagedFile(f) {
  if (!f) return
  readAsText(f).then((txt) => {
    md.value = txt
    pushToast('ok', T('views.wechatArticle.toastLoaded', { name: f.name }))
  })
}
function onFile(e) {
  const f = e.target.files && e.target.files[0]
  if (f) loadStagedFile(f)
  e.target.value = ''
}

async function onImages(e) {
  const list = Array.from((e.target && e.target.files) || [])
  for (const f of list) {
    try { await addImageFile(f) } catch (err) { pushToast('err', String(err.message || err)) }
  }
  if (e.target && 'value' in e.target) e.target.value = ''
}
function removeImage(name) {
  const next = { ...images.value }
  delete next[name]
  images.value = next
}

// 编辑区直接粘贴截图 → 本地化并插入 Markdown 引用
function onPaste(e) {
  const items = (e.clipboardData && e.clipboardData.items) || []
  for (const it of items) {
    if (!it.type || it.type.indexOf('image/') !== 0) continue
    const f = it.getAsFile()
    if (!f) continue
    e.preventDefault()
    const name = `pasted-${Date.now()}.png`
    readAsDataUrl(f).then(async (raw) => {
      let src = raw
      if (compressOn.value) src = (await compressDataUrl(raw)).src
      images.value = { ...images.value, [name]: { src, w: 0, h: 0 } }
      md.value += `\n![${name}](${name})\n`
      pushToast('ok', T('views.wechatArticle.toastPasted', { name }))
    })
    return
  }
}

/* ---------------- 富文本剪贴板 / 下载 ---------------- */
async function copyRich(html, plain) {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard && navigator.clipboard.write) {
    await navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([plain], { type: 'text/plain' }),
    })])
    return
  }
  const ta = document.createElement('textarea')
  ta.value = plain
  ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
  document.body.appendChild(ta)
  ta.focus(); ta.select()
  const handler = (ev) => {
    ev.preventDefault()
    ev.clipboardData.setData('text/html', html)
    ev.clipboardData.setData('text/plain', plain)
  }
  document.addEventListener('copy', handler, { once: true })
  let ok = false
  try { ok = document.execCommand('copy') } catch { /* 统一报错 */ }
  document.removeEventListener('copy', handler)
  ta.remove()
  if (!ok) throw new Error(T('views.wechatArticle.copyFallbackError'))
}
async function doCopy() {
  if (!result.value.report.ok) {
    pushToast('err', T('views.wechatArticle.toastErrors', { n: result.value.report.errors.length }))
    return
  }
  try {
    await copyRich(result.value.html, result.value.plain)
    pushToast('ok', T('views.wechatArticle.toastCopied'))
  } catch (e) {
    pushToast('err', T('views.wechatArticle.toastCopyFail', { msg: e.message || e }))
  }
}
function fullHtml() {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${result.value.title}</title></head><body style="max-width:677px;margin:24px auto;padding:0 16px">${result.value.html}</body></html>`
}
function doDownload() {
  downloadBlob(new Blob([fullHtml()], { type: 'text/html;charset=utf-8' }), 'wechat-article.html')
}
function loadSample() { md.value = WECHAT_SAMPLE; pushToast('ok', T('views.wechatArticle.toastSample')) }
function clearEditor() { md.value = '' }
function onKey(e) { if (e.key === 'Escape' && fullPreview.value) fullPreview.value = false }
watch(fullPreview, (on) => { document.body.style.overflow = on ? 'hidden' : '' })

/* ---------------- 模板 / 自定义主题 ---------------- */
function applyTemplate() {
  const tpl = WECHAT_TEMPLATES.find((t) => t.id === templateId.value)
  if (!tpl) return
  md.value = tpl.md
  pushToast('ok', T('views.wechatArticle.toastTemplate'))
}
async function importThemeFile(e) {
  const f = e.target.files && e.target.files[0]
  if (!f) return
  try {
    const res = importTheme(await readAsText(f))
    if (!res.ok || !res.theme) {
      pushToast('err', T('views.wechatArticle.toastThemeInvalid', { msg: describeIssue(res.issues[0], locale.value) }))
      return
    }
    customThemes.value = [...customThemes.value.filter((t) => t.id !== res.theme.id), res.theme]
    theme.value = res.theme.id
    pushToast('ok', T('views.wechatArticle.toastThemeImported'))
  } catch (err) {
    pushToast('err', T('views.wechatArticle.toastThemeInvalid', { msg: String(err.message || err) }))
  } finally { e.target.value = '' }
}
function exportThemeFile() {
  downloadBlob(new Blob([exportTheme(themeValue.value)], { type: 'application/json' }), `wechat-theme-${theme.value}.json`)
}

/* ---------------- 报告 / 离线发布包 / 批量 ---------------- */
function reportText() {
  const r = result.value.report
  const m = metadata.value
  return [
    `# ${T('views.wechatArticle.reportTitle')}`, '',
    `- target: ${target.value}`, `- title: ${result.value.title}`, `- ok: ${r.ok}`, '',
    `## errors`, ...(r.errors.length ? r.errors.map((x) => '- ' + x) : ['(none)']), '',
    `## warnings`, ...(r.warnings.length ? r.warnings.map((x) => '- ' + x) : ['(none)']), '',
    `## stats`, ...Object.entries(r.stats).map(([k, v]) => `- ${k}: ${v}`), '',
    `## metadata`, `- chars: ${m.chars}`, `- readMinutes: ${m.readMinutes}`,
    `- images: ${m.images}`, `- links: ${m.links}`,
    ...(metaIssues.value.map((i) => `- [${i.level}] ${i.text}`)), '',
    `Generated by LocalForge (offline, no network).`,
  ].join('\n')
}
function doReport() {
  downloadBlob(new Blob([reportText()], { type: 'text/markdown;charset=utf-8' }), 'wechat-report.md')
}
function doPackage() {
  const files = publishPackageFiles({
    md: md.value, html: result.value.html, images: images.value,
    report: result.value.report, meta: result.value.meta,
    title: result.value.title, target: target.value,
  })
  downloadBlob(new Blob([buildStoreZip(files)], { type: 'application/zip' }), 'wechat-package.zip')
}
async function doBatch(e) {
  const list = Array.from((e.target && e.target.files) || [])
  const out = []
  for (const f of list) {
    if (!/\.(md|markdown|txt)$/i.test(f.name)) continue
    try {
      const text = await readAsText(f)
      const r = renderDocument(parseDocument(text), {
        target: target.value,
        options: { theme: themeValue.value, fontSize: fontSize.value, lineHeight: lineHeight.value, images: {} },
      })
      out.push(zipEntry(f.name.replace(/\.[^.]+$/, '') + '.html', fullHtmlFor(r)))
    } catch (err) { out.push(zipEntry(f.name + '.error.txt', String(err.message || err))) }
  }
  if (out.length) {
    downloadBlob(new Blob([buildStoreZip(out)], { type: 'application/zip' }), 'wechat-batch.zip')
  }
  e.target.value = ''
}
function fullHtmlFor(r) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${r.title}</title></head><body style="max-width:677px;margin:24px auto;padding:0 16px">${r.html}</body></html>`
}

/* ---------------- 草稿历史（localStorage，纯本地） ---------------- */
function loadDrafts() {
  try { drafts.value = JSON.parse(localStorage.getItem(DRAFT_KEY) || '[]') } catch { drafts.value = [] }
}
function persistDrafts() {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts.value)) } catch { /* 隐私模式下忽略 */ }
}
function saveDraft() {
  drafts.value = [{
    id: String(Date.now()), title: result.value.title, md: md.value,
    theme: theme.value, target: target.value, ts: Date.now(),
  }, ...drafts.value].slice(0, 10)
  persistDrafts()
  pushToast('ok', T('views.wechatArticle.toastDraftSaved'))
}
function restoreDraft(d) {
  md.value = d.md; theme.value = d.theme || 'ink'; target.value = d.target || 'wechat'
  pushToast('ok', T('views.wechatArticle.toastDraftRestored'))
}
async function deleteDraft(id) {
  const ok = await askConfirm({
    title: T('ui.confirm.deleteDraft'), body: T('ui.confirm.deleteDraftBody'),
    okText: T('views.wechatArticle.btnDeleteDraft'), cancelText: T('ui.confirm.cancel'), danger: true,
  })
  if (!ok) return
  drafts.value = drafts.value.filter((d) => d.id !== id)
  persistDrafts()
}

/* ---------------- 站内工作流 ---------------- */
function collectResultFiles() {
  return [
    { name: 'article.html', blob: new Blob([fullHtml()], { type: 'text/html;charset=utf-8' }) },
    { name: 'article.md', blob: new Blob([md.value], { type: 'text/markdown;charset=utf-8' }) },
    { name: 'report.txt', blob: new Blob([reportText()], { type: 'text/plain;charset=utf-8' }) },
  ]
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  const t = consumePendingText()
  if (t && t.text) {
    md.value = t.text
    pushToast('ok', T('views.wechatArticle.toastLoaded', { name: t.from || 'text' }))
  }
  const p = consumePending()
  if (p && p.files && p.files.length) {
    let consumed = false
    for (const f of p.files) {
      if (/\.(md|markdown|txt)$/i.test(f.name) && !consumed) {
        readAsText(f).then((txt) => { md.value = txt })
        consumed = true
      } else if (/^image\//.test(f.type) || /\.svg$/i.test(f.name)) {
        addImageFile(f).catch(() => {})
      }
    }
  }
  loadDrafts()
})

onUnmounted(() => { window.removeEventListener('keydown', onKey); document.body.style.overflow = '' })

_onMountedStaged(() => {
  const staged = consumeStagedFiles()
  if (staged && staged.length) loadStagedFile(staged[0])
})
</script>

<template>
  <h1 class="page-title">
    {{ T('views.wechatArticle.title') }}
    <span v-if="isSample" class="wx-badge" data-testid="wx-sample-badge">{{ T('ui.wechat.sampleBadge') }}</span>
  </h1>
  <p class="page-sub" v-safe-html="T('views.wechatArticle.sub')"></p>

  <HelpTip :title="T('views.wechatArticle.helpTitle')" icon="bi-wechat" tone="tip">
    <div v-safe-html="T('views.wechatArticle.help')"></div>
  </HelpTip>

  <div class="panel wx-panel">
    <!-- 主操作条：常用动作前置，低频导出收进「更多导出」 -->
    <div class="wx-actions" data-testid="wx-actions">
      <button class="btn" @click="doCopy"><i class="bi bi-clipboard-check"></i> {{ T('views.wechatArticle.btnCopy') }}</button>
      <button class="btn ghost" @click="doDownload"><i class="bi bi-filetype-html"></i> {{ T('views.wechatArticle.btnDownload') }}</button>
      <button class="btn ghost" @click="fullPreview = true" data-testid="wx-fullscreen-btn"><i class="bi bi-arrows-fullscreen"></i> {{ T('ui.wechat.fullscreen') }}</button>
      <button class="btn ghost" @click="loadSample"><i class="bi bi-magic"></i> {{ T('views.wechatArticle.btnSample') }}</button>
      <button v-if="isSample" class="btn ghost" @click="clearEditor" data-testid="wx-clear-sample"><i class="bi bi-eraser"></i> {{ T('ui.wechat.clearSample') }}</button>
      <details class="wx-more" data-testid="wx-more">
        <summary class="btn ghost"><i class="bi bi-box-arrow-down"></i> {{ T('ui.wechat.moreExport') }} <i class="bi bi-chevron-down wx-caret"></i></summary>
        <div class="wx-menu">
          <button class="btn ghost" @click="doReport"><i class="bi bi-file-earmark-text"></i> {{ T('views.wechatArticle.btnReport') }}</button>
          <button class="btn ghost" @click="doPackage"><i class="bi bi-box-seam"></i> {{ T('views.wechatArticle.btnPackage') }}</button>
          <button class="btn ghost" @click="$refs.batchInput.click()"><i class="bi bi-collection"></i> {{ T('views.wechatArticle.btnBatch') }}</button>
          <button class="btn ghost" @click="$refs.fileInput.click()"><i class="bi bi-upload"></i> {{ T('views.wechatArticle.btnLoadMd') }}</button>
          <button class="btn ghost" @click="$refs.imageInput.click()"><i class="bi bi-image"></i> {{ T('views.wechatArticle.btnAddImages') }}</button>
        </div>
      </details>
      <span class="wx-state" :class="{ bad: !result.report.ok }">
        <i class="bi" :class="result.report.ok ? 'bi-shield-check' : 'bi-exclamation-triangle'"></i>
        {{ result.report.ok ? T('views.wechatArticle.selfOk') : T('views.wechatArticle.selfErrors', { n: result.report.errors.length }) }}
      </span>
    </div>

    <!-- 快速设置：主题 / 平台（保持在前两个 select，便于脚本与肌肉记忆） -->
    <div class="row wrap wx-quick">
      <div class="field">
        <label>{{ T('views.wechatArticle.themeLabel') }}</label>
        <select v-model="theme">
          <option v-for="t in allThemes" :key="t.id" :value="t.id">{{ t.name }}</option>
        </select>
      </div>
      <div class="field">
        <label>{{ T('views.wechatArticle.targetLabel') }}</label>
        <select v-model="target">
          <option v-for="t in RENDER_TARGETS" :key="t.id" :value="t.id">{{ targetLabel(t.id, locale) }}</option>
        </select>
      </div>
      <span class="hint wx-note"><i class="bi bi-broadcast"></i> {{ targetNote }}</span>
      <span class="tag" v-if="!isWechat"><i class="bi bi-info-circle"></i> {{ T('views.wechatArticle.genericNote') }}</span>
      <span class="tag"><i class="bi bi-blockquote-left"></i> {{ T('views.wechatArticle.stats', { blocks: result.stats.blocks, images: result.stats.images, links: result.stats.links }) }}</span>
    </div>

    <div class="b-pane-tabs">
      <div class="seg" role="tablist">
        <button v-if="hasPane('edit')" type="button" role="tab" :aria-selected="pane === 'edit'" :class="{ on: pane === 'edit' }" @click="setPane('edit')">{{ T('shell.paneEdit') }}</button>
        <button v-if="hasPane('preview')" type="button" role="tab" :aria-selected="pane === 'preview'" :class="{ on: pane === 'preview' }" @click="setPane('preview')">{{ T('shell.panePreview') }}</button>
        <button v-if="hasPane('props')" type="button" role="tab" :aria-selected="pane === 'props'" :class="{ on: pane === 'props' }" @click="setPane('props')">{{ T('shell.paneProps') }}</button>
      </div>
    </div>

    <div class="split">
      <div class="pane">
        <div class="pane-head">
          <label class="lbl">{{ T('views.wechatArticle.mdLabel') }}</label>
          <span v-if="isSample" class="wx-badge">{{ T('ui.wechat.sampleBadge') }}</span>
        </div>
        <textarea v-model="md" class="md-input" spellcheck="false" @paste="onPaste"></textarea>
        <p class="tiny-hint"><i class="bi bi-clipboard2-plus"></i> {{ T('views.wechatArticle.pasteHint') }}</p>
      </div>
      <div class="pane">
        <div class="pane-head">
          <label class="lbl">{{ T('views.wechatArticle.previewLabel') }}</label>
          <button class="btn ghost ws-mini" type="button" @click="fullPreview = true"><i class="bi bi-arrows-fullscreen"></i> {{ T('ui.wechat.fullscreen') }}</button>
        </div>
        <iframe v-if="previewOn" class="preview" :srcdoc="result.previewHtml" sandbox="" title="preview"></iframe>
      </div>
    </div>

    <input type="file" accept=".md,.markdown,.txt" class="sr-only" ref="fileInput" @change="onFile" />
    <input type="file" accept="image/*,.svg" multiple class="sr-only" ref="imageInput" @change="onImages" />
    <input type="file" accept=".json,application/json" class="sr-only" ref="themeInput" @change="importThemeFile" />
    <input type="file" accept=".md,.markdown,.txt" multiple class="sr-only" ref="batchInput" @change="doBatch" />

    <!-- 排版设置（默认折叠）：模板 / 字号 / 行高 / 开关 / 自定义主题 -->
    <details class="wx-fold wx-settings" data-testid="wx-settings">
      <summary>
        <i class="bi bi-sliders"></i>
        <strong>{{ T('ui.wechat.layoutSettings') }}</strong>
        <span class="wx-fold-hint">{{ themeName }} · {{ fontSize }}px · {{ lineHeight }} · {{ templateLabel(templateId, locale) }}</span>
        <i class="bi bi-chevron-down wx-caret"></i>
      </summary>
      <div class="wx-fold-body">
        <div class="row wrap">
          <div class="field">
            <label>{{ T('views.wechatArticle.templateLabel') }}</label>
            <select v-model="templateId">
              <option v-for="t in WECHAT_TEMPLATES" :key="t.id" :value="t.id">{{ templateLabel(t.id, locale) }}</option>
            </select>
          </div>
          <button type="button" class="btn ghost" @click="applyTemplate"><i class="bi bi-check2-square"></i> {{ T('views.wechatArticle.btnApplyTemplate') }}</button>
          <div class="field">
            <label>{{ T('views.wechatArticle.fontSizeLabel', { n: fontSize }) }}</label>
            <input type="range" min="14" max="20" step="1" v-model.number="fontSize" />
          </div>
          <div class="field">
            <label>{{ T('views.wechatArticle.lineHeightLabel', { n: lineHeight }) }}</label>
            <input type="range" min="1.5" max="2.1" step="0.05" v-model.number="lineHeight" />
          </div>
          <label class="chk"><input type="checkbox" v-model="smartSpace" /> {{ T('views.wechatArticle.smartSpace') }}</label>
          <label class="chk"><input type="checkbox" v-model="footnoteLinks" /> {{ T('views.wechatArticle.footnoteLinks') }}</label>
          <label class="chk"><input type="checkbox" v-model="macStyle" /> {{ T('views.wechatArticle.macStyle') }}</label>
        </div>
        <div class="row wrap">
          <strong class="sec-label"><i class="bi bi-palette"></i> {{ T('views.wechatArticle.customThemeLabel') }}</strong>
          <button type="button" class="btn ghost" @click="$refs.themeInput.click()"><i class="bi bi-upload"></i> {{ T('views.wechatArticle.btnImportTheme') }}</button>
          <button type="button" class="btn ghost" @click="exportThemeFile"><i class="bi bi-download"></i> {{ T('views.wechatArticle.btnExportTheme') }}</button>
        </div>
      </div>
    </details>

    <!-- 图片素材（默认折叠，已有图片时展开） -->
    <details class="wx-fold assets" :open="!!imageCount" @dragover.prevent @drop.prevent="onImages({ target: { files: $event.dataTransfer.files } })">
      <summary>
        <i class="bi bi-images"></i>
        <strong>{{ T('views.wechatArticle.assetsTitle') }}</strong>
        <span class="tag">{{ T('views.wechatArticle.assetsCount', { n: imageCount }) }}</span>
        <span class="hint">{{ T('views.wechatArticle.assetsHint') }}</span>
        <i class="bi bi-chevron-down wx-caret"></i>
      </summary>
      <div class="wx-fold-body">
        <label class="chk"><input type="checkbox" v-model="compressOn" /> {{ T('views.wechatArticle.compressImages') }}</label>
        <span class="hint" v-if="compressOn"> ≤ {{ compressMaxEdge }}px · {{ Math.round(compressQuality * 100) }}% </span>
        <div v-if="imageCount" class="chips">
          <span v-for="(v, k) in images" :key="k" class="chip">
            <i class="bi bi-image"></i> {{ k }} <small>{{ v.w || '?' }}×{{ v.h || '?' }}</small>
            <button class="chip-x" @click="removeImage(k)" title="remove"><i class="bi bi-x"></i></button>
          </span>
        </div>
        <p v-else class="hint" style="margin:6px 0 0">{{ T('views.wechatArticle.assetsEmpty') }}</p>
      </div>
    </details>

    <!-- 检查（合并元数据 + 渲染诊断）：摘要直接显示是否通过 -->
    <details class="wx-fold report wx-check" data-testid="wx-check">
      <summary>
        <i class="bi" :class="pendingCount ? 'bi-exclamation-triangle' : 'bi-shield-check'"></i>
        <strong>{{ T('ui.wechat.checkResult') }}</strong>
        <span class="tag" :class="{ warn: pendingCount > 0 }">
          {{ pendingCount ? T('ui.wechat.pending', { n: pendingCount }) : T('ui.wechat.pass') }}
        </span>
        <span class="hint">{{ T('views.wechatArticle.reportStats', { styles: result.report.stats.inlineStyles, leaf: result.report.stats.leafNodes, depth: result.report.stats.maxDepth }) }}</span>
        <i class="bi bi-chevron-down wx-caret"></i>
      </summary>
      <div class="wx-fold-body">
        <div class="meta-grid">
          <span class="tag">{{ T('views.wechatArticle.metaChars', { n: metadata.chars }) }}</span>
          <span class="tag">{{ T('views.wechatArticle.metaRead', { n: metadata.readMinutes }) }}</span>
          <span class="tag">{{ T('views.wechatArticle.metaImages', { n: metadata.images }) }}</span>
          <span class="tag">{{ T('views.wechatArticle.metaLinks', { n: metadata.links }) }}</span>
          <span class="meta-title">{{ T('views.wechatArticle.metaTitleLabel') }}：{{ metadata.title || '—' }}</span>
          <span class="meta-title">{{ T('views.wechatArticle.metaDigestLabel') }}：{{ metadata.digest || '—' }}</span>
        </div>
        <p v-if="!issues.length" class="ok-line"><i class="bi bi-check-circle"></i> {{ T('views.wechatArticle.reportOk') }}</p>
        <ul v-if="pendingCount" class="issue-list">
          <li v-for="(i, n) in metaIssues" :key="'m' + n" :class="i.level"><i class="bi" :class="i.level === 'error' ? 'bi-x-circle' : 'bi-exclamation-circle'"></i> {{ i.text }}</li>
          <li v-for="(i, n) in issues" :key="'r' + n" :class="i.level"><i class="bi" :class="i.level === 'error' ? 'bi-x-circle' : 'bi-exclamation-circle'"></i> {{ i.text }}</li>
        </ul>
      </div>
    </details>

    <!-- 草稿历史（默认折叠） -->
    <details class="wx-fold report wx-drafts" data-testid="wx-drafts">
      <summary>
        <i class="bi bi-folder2-open"></i>
        <strong>{{ T('ui.wechat.drafts') }}</strong>
        <span class="tag">{{ drafts.length }}</span>
        <span class="hint">localStorage</span>
        <i class="bi bi-chevron-down wx-caret"></i>
      </summary>
      <div class="wx-fold-body">
        <div class="row wrap">
          <button type="button" class="btn ghost" @click="saveDraft"><i class="bi bi-save"></i> {{ T('views.wechatArticle.btnSaveDraft') }}</button>
        </div>
        <p v-if="!drafts.length" class="hint" style="margin:6px 0 0">{{ T('views.wechatArticle.draftEmpty') }}</p>
        <div v-else class="draft-list">
          <div v-for="d in drafts" :key="d.id" class="draft-row">
            <i class="bi bi-file-earmark-text"></i>
            <span class="draft-name">{{ d.title || '(untitled)' }}</span>
            <button type="button" class="btn ghost mini" @click="restoreDraft(d)">{{ T('views.wechatArticle.btnRestoreDraft') }}</button>
            <button type="button" class="btn ghost mini" @click="deleteDraft(d.id)">{{ T('views.wechatArticle.btnDeleteDraft') }}</button>
          </div>
        </div>
      </div>
    </details>

    <NextSteps from="/wechat-article" :get-files="collectResultFiles" :title="T('views.wechatArticle.nextTitle')" />

    <!-- 全屏预览（Teleport 到 body，Esc 退出） -->
    <Teleport to="body">
      <div v-if="fullPreview" class="wx-fs" role="dialog" aria-modal="true" data-testid="wx-fullscreen">
        <div class="wx-fs-bar">
          <span class="wx-fs-title"><i class="bi bi-wechat"></i> {{ result.title || T('views.wechatArticle.previewLabel') }}</span>
          <button type="button" class="btn ghost" @click="fullPreview = false"><i class="bi bi-x-lg"></i> {{ T('ui.wechat.exitFullscreen') }}</button>
        </div>
        <iframe class="wx-fs-frame" :srcdoc="result.previewHtml" sandbox="" title="preview"></iframe>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.lbl { display: block; font-size: 13px; color: var(--muted); margin: 0; }
.md-input {
  width: 100%; min-height: 420px; resize: vertical; padding: 14px; border-radius: 10px;
  font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 13px; line-height: 1.7;
  background: var(--panel-2); color: var(--txt);
  border: 1px solid var(--line);
}
.md-input:focus { outline: none; border-color: var(--accent); }
.split { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 12px 0; }
.pane { min-width: 0; }
.pane-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.preview { width: 100%; height: 460px; border: 1px solid var(--line); border-radius: 10px; background: rgb(255 255 255); }
.chk { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; color: var(--muted); }
.chk input { accent-color: var(--accent); }
.field input[type=range] { width: 110px; vertical-align: middle; }
.tag.warn { color: var(--warn); border-color: var(--warn); }
.sec-label { font-size: 13px; color: var(--muted); font-weight: 600; }
.hint { color: var(--muted); font-size: 12px; }
.tiny-hint { color: var(--muted); font-size: 12px; margin: 6px 0 0; }

/* 标题示例徽标 */
.wx-badge {
  display: inline-flex; align-items: center; margin-left: 8px; padding: 2px 8px;
  font-size: 12px; font-weight: 500; border-radius: 999px; vertical-align: middle;
  color: var(--accent-ink); background: var(--bg-2); border: 1px solid var(--accent);
}

/* 主操作条 */
.wx-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 10px; }
.wx-state { display: inline-flex; align-items: center; gap: 5px; margin-left: auto; font-size: 12.5px; color: var(--accent-2); }
.wx-state.bad { color: var(--danger); }
.wx-quick { margin-bottom: 4px; }
.wx-note { display: inline-flex; align-items: center; gap: 4px; }

/* 更多导出菜单 */
.wx-more { position: relative; }
.wx-more > summary { list-style: none; cursor: pointer; }
.wx-more > summary::-webkit-details-marker { display: none; }
.wx-more > summary .wx-caret { transition: transform .15s; font-size: 11px; }
.wx-more[open] > summary .wx-caret { transform: rotate(180deg); }
.wx-menu {
  position: absolute; left: 0; top: calc(100% + 6px); z-index: 40;
  display: flex; flex-direction: column; gap: 4px; padding: 8px;
  min-width: 210px; max-width: calc(100vw - 32px);
  background: var(--panel-solid); border: 1px solid var(--line-strong); border-radius: 10px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, .28);
}
.wx-menu .btn { justify-content: flex-start; width: 100%; min-height: 38px; }

/* 折叠区块 */
.wx-fold { margin-top: 14px; padding: 0; border: 1px solid var(--line); border-radius: 10px; background: var(--panel-solid); }
.wx-fold > summary {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 10px 14px; min-height: 44px; cursor: pointer; list-style: none; font-size: 13.5px;
}
.wx-fold > summary::-webkit-details-marker { display: none; }
.wx-fold > summary strong { font-weight: 600; color: var(--txt); }
.wx-fold > summary > i:first-child { color: var(--accent); }
.wx-fold .wx-caret { margin-left: auto; color: var(--muted); font-size: 12px; transition: transform .15s; }
.wx-fold[open] .wx-caret { transform: rotate(180deg); }
.wx-fold-hint { font-size: 12px; color: var(--muted); }
.wx-fold-body { padding: 4px 14px 14px; border-top: 1px dashed var(--line); }
.wx-fold-body > .row { margin-top: 8px; }

.assets-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 6px; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 14px; background: var(--panel-2); font-size: 12px; }
.chip small { color: var(--muted); }
.chip-x { background: none; border: 0; color: inherit; cursor: pointer; padding: 0 2px; }
.meta-grid { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 10px; }
.meta-title { font-size: 12px; color: var(--muted); }
.draft-list { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.draft-row { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.draft-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.btn.mini { padding: 2px 8px; font-size: 12px; }
.ws-mini { min-height: 36px; padding: 4px 10px; font-size: 12px; }
.issue-list { margin: 8px 0 0; padding-left: 18px; font-size: 13px; }
.issue-list li { margin: 4px 0; }
.issue-list li.error { color: var(--danger); }
.issue-list li.warning { color: var(--warn); }
.ok-line { color: var(--accent-2); font-size: 13px; margin: 8px 0 0; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }

/* 全屏预览 */
.wx-fs { position: fixed; inset: 0; z-index: 95; display: flex; flex-direction: column; background: var(--bg); }
.wx-fs-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 16px; border-bottom: 1px solid var(--line); background: var(--panel-solid); }
.wx-fs-title { font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wx-fs-frame { flex: 1; width: 100%; border: 0; background: rgb(255 255 255); }

@media (max-width: 900px) { .split { grid-template-columns: 1fr; } .preview { height: 380px; } }
@media (max-width: 599px) {
  .wx-actions .btn { min-height: 44px; }
  .wx-state { margin-left: 0; width: 100%; }
  .wx-menu .btn { min-height: 44px; }
  .wx-more { width: 100%; }
  .wx-more > summary { width: 100%; justify-content: center; }
  .wx-menu { left: 0; right: 0; min-width: 0; }
  .wx-fold > summary { font-size: 14px; }
  .ws-mini { min-height: 44px; }
}
</style>
