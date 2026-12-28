<script setup>
import { prefs, updatePrefs, resetPrefs, FONT_SIZES, LEADINGS, MEASURES, THEMES } from '../../lib/reader-prefs.js'
import { pushToast } from '../../lib/toast.js'
import { T } from '../../lib/i18n.dev.js'

defineProps({ verse: { type: Boolean, default: false } })

const themeBtns = THEMES.map((id) => ({ id, key: 'theme' + id.charAt(0).toUpperCase() + id.slice(1) }))
const leadings = [
  { id: 1.65, key: 'leadingCompact' },
  { id: 1.85, key: 'leadingStandard' },
  { id: 2.05, key: 'leadingLoose' },
]
const measures = [
  { id: 30, key: 'measureCompact' },
  { id: 36, key: 'measureStandard' },
  { id: 42, key: 'measureWide' },
]
function step(delta) {
  updatePrefs({ size: Math.min(24, Math.max(14, prefs.size + delta)) })
}
function onReset() {
  resetPrefs()
  pushToast('ok', T('reader.resetDone'))
}
</script>

<template>
  <div class="rprefs" data-testid="reader-prefs">
    <div class="rp-row">
      <span class="rp-label">{{ T('reader.fontSize') }}</span>
      <button type="button" class="rp-step" :aria-label="T('reader.fontSize') + ' −'" @click="step(-1)">A−</button>
      <input class="rp-range" type="range" min="14" max="24" step="1" :value="prefs.size" :aria-label="T('reader.fontSize')"
        @input="updatePrefs({ size: Number($event.target.value) })" />
      <button type="button" class="rp-step" :aria-label="T('reader.fontSize') + ' +'" @click="step(1)">A+</button>
      <span class="rp-val">{{ prefs.size }}px</span>
    </div>
    <div class="rp-row">
      <span class="rp-label">{{ T('reader.leading') }}</span>
      <div class="rp-seg">
        <button v-for="x in leadings" :key="x.id" type="button" :class="{ on: prefs.leading === x.id }" @click="updatePrefs({ leading: x.id })">{{ T('reader.' + x.key) }}</button>
      </div>
    </div>
    <div class="rp-row">
      <span class="rp-label">{{ T('reader.measure') }}</span>
      <div class="rp-seg">
        <button v-for="x in measures" :key="x.id" type="button" :class="{ on: prefs.measure === x.id }" @click="updatePrefs({ measure: x.id })">{{ T('reader.' + x.key) }}</button>
      </div>
    </div>
    <div class="rp-row">
      <span class="rp-label">{{ T('reader.font') }}</span>
      <div class="rp-seg">
        <button type="button" :class="{ on: prefs.font === 'system' }" @click="updatePrefs({ font: 'system' })">{{ T('reader.fontSystem') }}</button>
        <button type="button" :class="{ on: prefs.font === 'serif' }" @click="updatePrefs({ font: 'serif' })">{{ T('reader.fontSerif') }}</button>
        <button type="button" :class="{ on: prefs.font === 'kai' }" @click="updatePrefs({ font: 'kai' })">{{ T('reader.fontKai') }}</button>
      </div>
    </div>
    <div class="rp-row">
      <span class="rp-label">{{ T('reader.theme') }}</span>
      <div class="rp-themes">
        <button v-for="t in themeBtns" :key="t.id" type="button" class="rp-theme" :class="['t-' + t.id, { on: prefs.theme === t.id }]"
          :title="T('reader.' + t.key)" :aria-pressed="prefs.theme === t.id" @click="updatePrefs({ theme: t.id })">{{ T('reader.' + t.key) }}</button>
      </div>
    </div>
    <div class="rp-row">
      <span class="rp-label">{{ T('reader.align') }}</span>
      <div class="rp-seg">
        <button type="button" :class="{ on: !verse && prefs.align === 'justify' }" :disabled="verse" @click="updatePrefs({ align: 'justify' })">{{ T('reader.alignJustify') }}</button>
        <button type="button" :class="{ on: verse || prefs.align === 'start' }" @click="updatePrefs({ align: 'start' })">{{ T('reader.alignStart') }}</button>
      </div>
      <label class="rp-indent"><input type="checkbox" :checked="prefs.indent" @change="updatePrefs({ indent: $event.target.checked })" /> {{ T('reader.indent') }}</label>
    </div>
    <p v-if="verse" class="rp-note">{{ T('reader.alignVerseNA') }}</p>
    <div class="rp-foot">
      <button type="button" class="btn ghost rp-reset" @click="onReset">{{ T('reader.reset') }}</button>
    </div>
  </div>
</template>

<style scoped>
.rprefs { display: flex; flex-direction: column; gap: 11px; padding: 4px 2px 2px; min-width: 280px; }
.rp-row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 12.5px; color: var(--muted); }
.rp-label { width: 62px; flex: none; }
.rp-step { min-height: 32px; min-width: 38px; border-radius: 8px; border: 1px solid var(--line); background: transparent; color: var(--txt); cursor: pointer; font-size: 12.5px; }
.rp-step:hover { border-color: var(--accent); color: var(--accent); }
.rp-range { flex: 1; min-width: 80px; accent-color: var(--accent); }
.rp-val { width: 42px; text-align: right; font-variant-numeric: tabular-nums; color: var(--txt); }
.rp-seg { display: inline-flex; border: 1px solid var(--line); border-radius: 9px; overflow: hidden; }
.rp-seg button { border: 0; background: transparent; color: var(--muted); font-size: 12.5px; padding: 6px 10px; cursor: pointer; min-height: 32px; }
.rp-seg button.on { background: var(--grad-soft); color: var(--accent); }
.rp-seg button:disabled { opacity: .45; cursor: not-allowed; }
.rp-themes { display: flex; gap: 5px; flex-wrap: wrap; }
.rp-theme { border: 1px solid var(--line); border-radius: 8px; padding: 5px 8px; font-size: 12px; cursor: pointer; min-height: 32px; }
.rp-theme.on { outline: 2px solid var(--accent); outline-offset: 1px; }
.rp-theme.t-auto { background: var(--bg-2); color: var(--txt); }
.rp-theme.t-paper { background: var(--rp-paper-bg); color: var(--rp-paper-txt); }
.rp-theme.t-sepia { background: var(--rp-sepia-bg); color: var(--rp-sepia-txt); }
.rp-theme.t-green { background: var(--rp-green-bg); color: var(--rp-green-txt); }
.rp-theme.t-night { background: var(--rp-night-bg); color: var(--rp-night-txt); }
.rp-indent { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; }
.rp-note { margin: 0; font-size: 11.5px; color: var(--faint); }
.rp-foot { display: flex; justify-content: flex-end; }
.rp-reset { min-height: 36px; font-size: 12.5px; }
@media (max-width: 599px) {
  .rp-step, .rp-seg button, .rp-theme, .rp-reset { min-height: 44px; }
}
</style>
