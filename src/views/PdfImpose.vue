<script setup>
import { ref, watch } from 'vue'
import DropZone from '../components/DropZone.vue'
import StatusPill from '../components/StatusPill.vue'
import { imposeImages, getImposePreset } from '../lib/impose.js'
import { toEmbeddableBytes } from '../lib/pdfpro.js'
import { downloadBlob, formatSize } from '../utils.js'
import { T } from '../lib/i18n.dev.js'

const busy = ref(false)
const state = ref('idle')
const progress = ref(0)
const message = ref(null)
function setMsg(t, text) { message.value = { type: t, text } }

/* ---------------- M4/C3：A4 / 4×6 拼版打印 ---------------- */
const imposeFiles = ref([])
const imposePreset = ref('a4-8')
const imposeMargin = ref(6)
const imposeGap = ref(4)
const cutLines = ref(true)
watch(imposePreset, (id) => {
  try {
    const p = getImposePreset(id)
    imposeMargin.value = p.defaultMarginMm
    imposeGap.value = p.defaultGapMm
  } catch { /* 未知预设保留当前值 */ }
})

async function runImpose() {
  if (!imposeFiles.value.length) { setMsg('err', T('ui.pdfpro.errSelectImage')); return }
  busy.value = true; state.value = 'working'; progress.value = 0
  setMsg('info', T('ui.pdfpro.runImposing'))
  try {
    const items = []
    for (const f of imposeFiles.value) {
      const e = await toEmbeddableBytes(f)
      items.push({ bytes: e.bytes, kind: e.kind })
    }
    const res = await imposeImages(items, {
      preset: imposePreset.value,
      marginMm: Number(imposeMargin.value),
      gapMm: Number(imposeGap.value),
      cutLines: cutLines.value,
      onprogress: (p) => (progress.value = p),
    })
    downloadBlob(new Blob([res.bytes], { type: 'application/pdf' }), `imposed-${res.count}-${res.pages}p.pdf`)
    state.value = 'done'
    setMsg('ok', T('ui.pdfpro.okImposed', { n: res.count, p: res.pages, size: formatSize(res.bytes.length) }))
  } catch (e) {
    state.value = 'error'
    setMsg('err', T('ui.pdfpro.errImpose', { msg: e.message }))
  } finally { busy.value = false }
}
</script>

<template>
  <h1 class="page-title">{{ T('ui.pdfpro.imposeTitle') }}</h1>
  <p class="page-sub">{{ T('ui.pdfpro.imposeSub') }}</p>

  <div class="panel">
    <DropZone multiple accept="image/*" :single="T('ui.pdfpro.dropImposeSingle')" :hint="T('ui.pdfpro.dropImposeHint')" :formats="T('ui.pdfpro.dropImposeFormats')" :picked="imposeFiles" @clear="imposeFiles = []" @files="(fs) => (imposeFiles = fs)" />
    <div class="row wrap" style="margin-top:12px">
      <div class="field">
        <label>{{ T('ui.pdfpro.labelImposePreset') }}</label>
        <select v-model="imposePreset" data-testid="impose-preset">
          <option value="a4-8">{{ T('ui.pdfpro.optImposeA4') }}</option>
          <option value="4x6-6">{{ T('ui.pdfpro.optImpose4x6') }}</option>
        </select>
      </div>
      <div class="field"><label>{{ T('ui.pdfpro.labelMargin', { n: imposeMargin }) }}</label><input type="number" min="0" max="20" step="0.5" v-model.number="imposeMargin" style="width:90px" /></div>
      <div class="field"><label>{{ T('ui.pdfpro.labelGap', { n: imposeGap }) }}</label><input type="number" min="0" max="20" step="0.5" v-model.number="imposeGap" style="width:90px" /></div>
      <div class="field"><label class="chk"><input type="checkbox" v-model="cutLines" data-testid="impose-cutlines" /> {{ T('ui.pdfpro.labelCutLines') }}</label></div>
      <div class="field">
        <label>&nbsp;</label>
        <button class="btn" data-testid="pdf-impose-run" :disabled="busy || !imposeFiles.length" @click="runImpose"><i class="bi bi-grid-3x3"></i> {{ T('ui.pdfpro.btnImpose') }}</button>
      </div>
      <StatusPill :state="state" :label="state === 'working' ? T('ui.pdfpro.stWorking', { n: progress }) : state === 'done' ? T('ui.pdfpro.stDone') : T('ui.pdfpro.stIdle')" />
    </div>
    <p class="hint">{{ T('ui.pdfpro.hintImpose') }}</p>
    <div v-if="state === 'working'" class="progress"><span :style="{ width: progress + '%' }"></span></div>
  </div>

  <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
</template>

<style scoped>
.chk { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--txt); }
</style>
