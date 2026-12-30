<script setup>
import { onMounted as _onMountedStaged } from 'vue'
import { consumeStagedFiles } from '../../lib/drop-files.js'
import { ref, shallowRef, computed } from 'vue'
import DropZone from '../../components/DropZone.vue'
import HelpTip from '../../components/HelpTip.vue'
import StatusPill from '../../components/StatusPill.vue'
import { T } from '../../lib/i18n.dev.js'
import { formatSize, downloadBlob, basename } from '../../utils.js'
import {
  detectFile, recoverPassword, exportHash, decryptWithPassword,
  buildCharset,
} from '../../lib/recover/index.js'
import { stripApplicable } from '../../lib/recover/paperlock.js'
defineProps({ locked: { type: Boolean, default: false }, preset: { type: String, default: '' } })

// shallowRef：文件字节/检测结果无需深度响应式；也避免 Vue 代理 TypedArray/嵌套对象
// 导致 postMessage(structured clone) 失败（"could not be cloned"）。
const file = ref(null)
const bytes = shallowRef(null)
const info = shallowRef(null)
const busy = ref(false)
const detecting = ref(false)
const message = ref(null) // {type, text}
const progress = ref('')
const foundPw = ref('')
const hashText = ref('')

function setMsg(type, text) { message.value = { type, text } }
function errText(e) {
  if (e && e.code) {
    const k = 'docUnlock.errCodes.' + e.code
    const v = T(k)
    if (v && v !== k) return v
  }
  return (e && e.message) || String(e)
}

async function onFiles(list) {
  const f = (list && list[0]) || null
  file.value = f
  info.value = null
  bytes.value = null
  foundPw.value = ''
  hashText.value = ''
  progress.value = ''
  message.value = null
  if (!f) return
  detecting.value = true
  try {
    const b = new Uint8Array(await f.arrayBuffer())
    bytes.value = b
    info.value = detectFile(b, f.name)
  } catch (e) {
    setMsg('err', T('docUnlock.errRead', { e: errText(e) }))
  } finally {
    detecting.value = false
  }
}

const verdictText = computed(() => {
  if (!info.value) return ''
  return T('docUnlock.verdict.' + (info.value.kind || 'no'))
})
const verdictState = computed(() => {
  const k = info.value?.kind
  if (k === 'full' || k === 'password' || k === 'paper') return 'done'
  if (k === 'no' || k === 'soon') return 'error'
  return 'idle'
})

/* ---------- ① 纸锁移除 ---------- */
const paperBusy = ref(false)
async function runPaperLock() {
  if (!file.value) { setMsg('err', T('docUnlock.errNoFile')); return }
  paperBusy.value = true
  setMsg('info', T('docUnlock.paperBusy'))
  try {
    const r = await stripApplicable(file.value)
    downloadBlob(r.blob, r.name)
    if (r.kind === 'ooxml') {
      setMsg('ok', T('docUnlock.paperOkOoxml', { n: r.removed, parts: (r.parts || []).join(', ') }))
    } else if (r.kind === 'zip-fake') {
      setMsg('ok', T('docUnlock.paperOkZip', { n: r.cleared }))
    } else if (r.kind === 'pdf-perms') {
      setMsg('ok', T('docUnlock.paperOkPdf'))
    } else {
      setMsg('ok', T('docUnlock.paperOk'))
    }
  } catch (e) {
    setMsg('err', errText(e))
  } finally {
    paperBusy.value = false
  }
}

/* ---------- ② 密码恢复 ---------- */
const custom = ref('')
const useDictionary = ref(false)
const dictionaryText = ref('')
const mangle = ref(false)
const numWorkers = ref(Math.min(16, Math.max(1, Math.floor((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4))))
const brute = ref(false)
const csLower = ref(true), csUpper = ref(true), csDigits = ref(true), csSymbols = ref(false)
const minLen = ref(1), maxLen = ref(4)
let engineRef = null

async function runRecover() {
  if (busy.value) return
  if (!info.value || !info.value.canRecover) { setMsg('err', verdictText.value); return }
  busy.value = true
  foundPw.value = ''
  progress.value = ''
  setMsg('info', T('docUnlock.recovering'))
  const customWords = (custom.value || '').split(/\s+/).filter(Boolean)
  const dictionary = (dictionaryText.value || '').split(/\s+/).filter(Boolean)
  const opts = {
    useCommon: true,
    useDictionary: useDictionary.value,
    dictionary,
    customWords,
    mangle: mangle.value,
    numWorkers: numWorkers.value,
    brute: brute.value ? {
      charset: buildCharset({ lower: csLower.value, upper: csUpper.value, digits: csDigits.value, symbols: csSymbols.value }),
      minLen: Math.max(1, Number(minLen.value) || 1),
      maxLen: Math.min(12, Math.max(Number(minLen.value) || 1, Number(maxLen.value) || 1)),
    } : null,
  }
  try {
    const r = await recoverPassword(info.value, opts, {
      onProgress: (p) => { progress.value = T('docUnlock.progress', { n: p.totalChecked, t: p.elapsed.toFixed(1) }) },
      onFound: (pw) => { foundPw.value = pw === '' ? T('docUnlock.foundPlain') : pw },
      onEngine: (eng) => { engineRef = eng },
    })
    engineRef = null
    if (r.found !== null && r.found !== undefined) {
      foundPw.value = r.found === '' ? T('docUnlock.foundPlain') : r.found
      setMsg('ok', T('docUnlock.foundTitle', { pw: foundPw.value }))
    } else if (r.error) {
      setMsg('err', r.error)
    } else {
      setMsg('err', T('docUnlock.failTitle', { n: r.totalChecked }))
    }
  } catch (e) {
    setMsg('err', errText(e))
  } finally {
    busy.value = false
    progress.value = ''
    engineRef = null
  }
}
function stopRecover() {
  if (engineRef && typeof engineRef.stop === 'function') engineRef.stop()
}

/* ---------- ③ hash 导出 ---------- */
function runExportHash() {
  if (!bytes.value || !info.value) { setMsg('err', T('docUnlock.errNoFile')); return }
  const h = exportHash(bytes.value, info.value, file.value.name)
  if (!h) { setMsg('err', T('docUnlock.hashNone')); return }
  hashText.value = h
  downloadBlob(new Blob([h], { type: 'text/plain' }), basename(file.value.name) + '.hash.txt')
  setMsg('ok', T('docUnlock.hashCopied'))
}

/* ---------- ④ 已知密码解密 ---------- */
const knownPw = ref('')
const decryptBusy = ref(false)
async function runDecrypt() {
  if (!bytes.value || !info.value) { setMsg('err', T('docUnlock.errNoFile')); return }
  decryptBusy.value = true
  try {
    const r = await decryptWithPassword(bytes.value, info.value, knownPw.value, file.value.name)
    if (!r) { setMsg('err', T('docUnlock.decryptNone')); return }
    downloadBlob(r.blob, r.name)
    setMsg('ok', T('docUnlock.decryptOk'))
  } catch (e) {
    setMsg('err', errText(e))
  } finally {
    decryptBusy.value = false
  }
}

_onMountedStaged(() => {
  const staged = consumeStagedFiles()
  if (staged && staged.length) onFiles(staged)
})
</script>

<template>
  <h1 v-if="!locked" class="page-title">{{ T('docUnlock.title') }}</h1>
  <p v-if="!locked" class="page-sub" v-safe-html="T('docUnlock.sub')"></p>

  <HelpTip :title="T('docUnlock.helpTitle')" icon="bi-shield-lock" tone="warn">
    <div v-safe-html="T('docUnlock.help')"></div>
    <p style="margin:10px 0 0"><b>{{ T('docUnlock.disclaimer') }}</b></p>
  </HelpTip>

  <DropZone
    :multiple="false" :single="T('docUnlock.dropSingle')"
    :hint="T('docUnlock.dropHint')" :formats="T('docUnlock.dropFormats')"
    accept=".doc,.docx,.docm,.xls,.xlsx,.xlsm,.ppt,.pptx,.pptm,.zip,.pdf"
     :picked="file ? [file] : []" @clear="onFiles([])" @files="onFiles"
  />

  <div v-if="detecting" class="panel"><StatusPill state="working" :label="T('docUnlock.detecting')" /></div>

  <div v-if="info && !detecting" class="panel">
    <div class="row wrap" style="margin-top:0">
      <StatusPill :state="verdictState" :label="verdictText" />
    </div>
    <div class="status">
      {{ T('docUnlock.target') }}：<b style="color:var(--txt)">{{ file.name }}</b> · {{ formatSize(file.size) }}
      &nbsp;·&nbsp; {{ T('docUnlock.format') }} {{ info.format }}
      <span v-if="info.scheme"> · {{ T('docUnlock.scheme') }} {{ info.scheme }}</span>
    </div>

    <!-- ① 纸锁移除 -->
    <section class="du-section">
      <h3>{{ T('docUnlock.paperLockTitle') }}</h3>
      <p class="hint">{{ T('docUnlock.paperLockDesc') }}</p>
      <button class="btn green" :disabled="paperBusy || !info.canPaperLock" @click="runPaperLock">
        <i class="bi bi-unlock"></i> {{ paperBusy ? T('docUnlock.paperBusy') : T('docUnlock.btnPaperLock') }}
      </button>
      <p v-if="!info.canPaperLock" class="hint">{{ T('docUnlock.paperLockNone') }}</p>
    </section>

    <!-- ② 密码恢复 -->
    <section class="du-section" v-if="info.canRecover">
      <h3>{{ T('docUnlock.recoverTitle') }}</h3>
      <p class="hint">{{ T('docUnlock.recoverDesc') }}</p>
      <div class="row wrap">
        <div class="field">
          <label>{{ T('docUnlock.wordsLabel') }}</label>
          <textarea v-model="custom" rows="2" style="width:260px"></textarea>
        </div>
        <div class="field">
          <label>{{ T('docUnlock.workersLabel') }} · {{ numWorkers }}</label>
          <input type="range" min="1" max="16" step="1" v-model.number="numWorkers" style="width:160px" />
        </div>
      </div>
      <div class="row wrap">
        <label class="check"><input type="checkbox" v-model="useDictionary" /> {{ T('docUnlock.dictLabel') }}</label>
        <label class="check"><input type="checkbox" v-model="mangle" /> {{ T('docUnlock.mangleLabel') }}</label>
      </div>
      <div class="field" v-if="useDictionary">
        <textarea v-model="dictionaryText" rows="2" style="width:100%" :placeholder="T('docUnlock.dictPlaceholder')"></textarea>
      </div>
      <details class="region-advanced">
        <summary>{{ T('docUnlock.bruteTitle') }}</summary>
        <label class="check"><input type="checkbox" v-model="brute" /> {{ T('docUnlock.bruteTitle') }}</label>
        <div class="row wrap" v-if="brute">
          <label class="check"><input type="checkbox" v-model="csLower" /> {{ T('docUnlock.charsetLower') }}</label>
          <label class="check"><input type="checkbox" v-model="csUpper" /> {{ T('docUnlock.charsetUpper') }}</label>
          <label class="check"><input type="checkbox" v-model="csDigits" /> {{ T('docUnlock.charsetDigits') }}</label>
          <label class="check"><input type="checkbox" v-model="csSymbols" /> {{ T('docUnlock.charsetSymbols') }}</label>
          <div class="field"><label>{{ T('docUnlock.minLen') }}</label><input type="number" min="1" max="12" v-model.number="minLen" style="width:60px" /></div>
          <div class="field"><label>{{ T('docUnlock.maxLen') }}</label><input type="number" min="1" max="12" v-model.number="maxLen" style="width:60px" /></div>
          <p class="hint">{{ T('docUnlock.bruteHint') }}</p>
        </div>
      </details>
      <div class="row wrap" style="margin-top:10px">
        <button v-if="!busy" class="btn green" @click="runRecover">
          <i class="bi bi-key"></i> {{ T('docUnlock.btnRecover') }}
        </button>
        <button v-else class="btn" @click="stopRecover">
          <i class="bi bi-stop-circle"></i> {{ T('docUnlock.btnStop') }}
        </button>
        <StatusPill v-if="busy" state="working" :label="progress || T('docUnlock.recovering')" />
      </div>
    </section>

    <!-- ③ hash 导出 -->
    <section class="du-section">
      <h3>{{ T('docUnlock.hashTitle') }}</h3>
      <p class="hint">{{ T('docUnlock.hashDesc') }}</p>
      <button class="btn" @click="runExportHash"><i class="bi bi-clipboard"></i> {{ T('docUnlock.btnExportHash') }}</button>
      <textarea v-if="hashText" v-model="hashText" rows="2" readonly style="width:100%;margin-top:8px"></textarea>
    </section>

    <!-- ④ 已知密码解密 -->
    <section class="du-section">
      <h3>{{ T('docUnlock.decryptTitle') }}</h3>
      <p class="hint">{{ T('docUnlock.decryptDesc') }}</p>
      <div class="row wrap">
        <div class="field">
          <label>{{ T('docUnlock.pwLabel') }}</label>
          <input type="text" v-model="knownPw" style="width:220px" />
        </div>
        <button class="btn" :disabled="decryptBusy || !knownPw" @click="runDecrypt">
          <i class="bi bi-file-earmark-arrow-down"></i> {{ T('docUnlock.btnDecrypt') }}
        </button>
      </div>
    </section>

    <div v-if="message" class="msg" :class="message.type">{{ message.text }}</div>
  </div>
</template>

<style scoped>
.du-section { margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--line); }
.du-section h3 { margin: 0 0 6px; font-size: 15px; color: var(--txt); }
.row.wrap { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; }
.check { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--muted); cursor: pointer; }
.field label { font-size: 12px; }
</style>
