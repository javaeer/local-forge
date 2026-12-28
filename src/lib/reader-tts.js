// 阅读朗读（Web Speech API，本地语音，无网络请求）：分段队列 + 状态机 + 可注入 mock。
import { reactive } from 'vue'

export const ttsState = reactive({ status: 'idle', para: -1, rate: 1, supported: true })

let engine = null
let queue = []
let qIndex = 0
let gen = 0

export function ttsAvailable() {
  if (engine) return true
  return typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined' && typeof window.SpeechSynthesisUtterance !== 'undefined'
}

export function setSpeechEngine(e) {
  engine = e || null
  if (engine) ttsState.supported = true
}

function getEngine() {
  if (engine) return engine
  if (typeof window !== 'undefined' && window.speechSynthesis) return window.speechSynthesis
  return null
}

export function chunkText(text, max = 240) {
  const s = String(text ?? '').trim()
  if (!s) return []
  if (s.length <= max) return [s]
  const out = []
  let rest = s
  while (rest.length > max) {
    let cut = -1
    for (let i = max; i > Math.floor(max * 0.5); i--) {
      if ('。！？；.!?;，,、'.includes(rest[i - 1])) { cut = i; break }
    }
    if (cut < 0) cut = max
    out.push(rest.slice(0, cut))
    rest = rest.slice(cut)
  }
  if (rest) out.push(rest)
  return out
}

export function stopSpeech() {
  gen++
  queue = []
  qIndex = 0
  try { getEngine()?.cancel?.() } catch { /* ignore */ }
  ttsState.status = 'idle'
  ttsState.para = -1
}

export function pauseSpeech() {
  if (ttsState.status !== 'playing') return
  try { getEngine()?.pause?.() } catch { /* ignore */ }
  ttsState.status = 'paused'
}

export function resumeSpeech() {
  if (ttsState.status !== 'paused') return
  try { getEngine()?.resume?.() } catch { /* ignore */ }
  ttsState.status = 'playing'
}

export function setSpeechRate(rate) {
  ttsState.rate = rate
}

// 返回 { ok, reason? }：'unsupported' | 'novoice'
export function speakParagraphs(paragraphs, { lang = 'zh-CN', rate = ttsState.rate } = {}) {
  const eng = getEngine()
  if (!eng || typeof eng.speak !== 'function') {
    ttsState.supported = false
    return { ok: false, reason: 'unsupported' }
  }
  const voices = typeof eng.getVoices === 'function' ? (eng.getVoices() || []) : []
  if (!voices.length || !voices.some((v) => /^zh/i.test(String(v.lang || '')))) {
    return { ok: false, reason: 'novoice' }
  }
  try { eng.cancel?.() } catch { /* ignore */ }
  const myGen = ++gen
  queue = []
  ;(paragraphs || []).forEach((text, para) => {
    for (const chunk of chunkText(text)) queue.push({ text: chunk, para })
  })
  if (!queue.length) return { ok: false, reason: 'empty' }
  qIndex = 0
  ttsState.status = 'playing'
  ttsState.rate = rate
  const Utter = (typeof window !== 'undefined' && window.SpeechSynthesisUtterance) || globalThis.SpeechSynthesisUtterance
  const speakNext = () => {
    if (myGen !== gen || qIndex >= queue.length) {
      if (myGen === gen) { ttsState.status = 'idle'; ttsState.para = -1 }
      return
    }
    const item = queue[qIndex++]
    ttsState.para = item.para
    const u = Utter ? new Utter(item.text) : { text: item.text }
    try { u.lang = lang; u.rate = rate; u.pitch = 1 } catch { /* mock */ }
    u.onend = () => { if (myGen === gen) speakNext() }
    u.onerror = () => { if (myGen === gen) speakNext() }
    try { eng.speak(u) } catch { if (myGen === gen) { ttsState.status = 'idle' }; }
  }
  speakNext()
  return { ok: true }
}
