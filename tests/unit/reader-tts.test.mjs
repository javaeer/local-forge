import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ttsState, ttsAvailable, setSpeechEngine, chunkText, speakParagraphs, stopSpeech, pauseSpeech, resumeSpeech, setSpeechRate,
} from '../../src/lib/reader-tts.js'

function mockEngine({ voices = [{ lang: 'zh-CN' }], autoEnd = true } = {}) {
  const spoken = []
  return {
    spoken,
    cancelled: 0,
    paused: 0,
    resumed: 0,
    getVoices: () => voices,
    speak(u) { spoken.push(u); if (autoEnd) u.onend && u.onend() },
    cancel() { this.cancelled++ },
    pause() { this.paused++ },
    resume() { this.resumed++ },
  }
}

test('chunkText：短文本原样、长文本按上限切块且优先在标点处断开', () => {
  assert.deepEqual(chunkText(''), [])
  assert.deepEqual(chunkText('   '), [])
  assert.deepEqual(chunkText('床前明月光', 240), ['床前明月光'])
  const long = '春眠不觉晓，处处闻啼鸟。'.repeat(40) // 480 字
  const chunks = chunkText(long, 100)
  assert.ok(chunks.length >= 2)
  for (const c of chunks) assert.ok(c.length <= 100, `块过长: ${c.length}`)
  assert.equal(chunks.join(''), long)
  // 每块（除最后一块）末尾应为切分点附近的标点
  for (const c of chunks.slice(0, -1)) assert.ok(/[。！？；，、]$/.test(c), `未在标点处断开: ${c.slice(-4)}`)
  // 无标点的超长串也按上限硬切
  const raw = 'a'.repeat(600)
  const parts = chunkText(raw, 240)
  assert.equal(parts.length, 3)
  assert.ok(parts.every((p) => p.length <= 240))
  assert.equal(parts.join(''), raw)
})

test('无引擎 / 无中文语音：明确返回降级原因，不抛错', () => {
  setSpeechEngine(null)
  stopSpeech()
  const unsupported = speakParagraphs(['床前明月光'])
  assert.deepEqual(unsupported, { ok: false, reason: 'unsupported' })
  assert.equal(ttsState.status, 'idle')

  setSpeechEngine(mockEngine({ voices: [] }))
  assert.deepEqual(speakParagraphs(['床前明月光']), { ok: false, reason: 'novoice' })

  setSpeechEngine(mockEngine({ voices: [{ lang: 'en-US' }, { lang: 'ja-JP' }] }))
  assert.deepEqual(speakParagraphs(['床前明月光']), { ok: false, reason: 'novoice' })

  // 空段落列表
  setSpeechEngine(mockEngine())
  const empty = speakParagraphs([])
  assert.equal(empty.ok, false)
  assert.equal(empty.reason, 'empty')
})

test('朗读队列：逐段 utterances、结束后回到 idle、段落序号递增', () => {
  const eng = mockEngine()
  setSpeechEngine(eng)
  stopSpeech()
  const res = speakParagraphs(['第一段文字', '第二段文字'])
  assert.deepEqual(res, { ok: true })
  assert.equal(eng.spoken.length, 2)
  assert.equal(eng.spoken[0].text, '第一段文字')
  assert.equal(eng.spoken[1].text, '第二段文字')
  assert.equal(eng.spoken[0].lang, 'zh-CN')
  // mock 同步回调 onend → 全部播完后自动 idle
  assert.equal(ttsState.status, 'idle')
  assert.equal(ttsState.para, -1)
})

test('暂停 / 继续 / 停止 / 语速：状态机与引擎调用一致', () => {
  const eng = mockEngine({ autoEnd: false })
  setSpeechEngine(eng)
  speakParagraphs(['第一段', '第二段'])
  assert.equal(ttsState.status, 'playing')
  pauseSpeech()
  assert.equal(ttsState.status, 'paused')
  assert.equal(eng.paused, 1)
  resumeSpeech()
  assert.equal(ttsState.status, 'playing')
  assert.equal(eng.resumed, 1)
  setSpeechRate(1.25)
  assert.equal(ttsState.rate, 1.25)
  stopSpeech()
  assert.equal(ttsState.status, 'idle')
  assert.equal(ttsState.para, -1)
  assert.ok(eng.cancelled >= 1)
  // 停止后旧队列不再继续：手动触发旧 utterance 的 onend 不应重新进入 playing
  eng.spoken.at(-1).onend && eng.spoken.at(-1).onend()
  assert.equal(ttsState.status, 'idle')
})

test('ttsAvailable：无 window 环境（Node 单测）不谎称可用', () => {
  setSpeechEngine(null)
  assert.equal(ttsAvailable(), false)
})
