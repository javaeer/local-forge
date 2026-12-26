// P2P 信令压缩 / ICE 配置 / 等待候选 / 同机信号总线 单测
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  P2P_SIGNAL_PREFIX,
  SIGNAL_MAX_LEN,
  DEFAULT_STUN,
  ICE_WAIT_MS,
  CHUNK_SIZE,
  BUFFER_HIGH,
  BUFFER_LOW,
  END_MARK,
  encodeSignal,
  decodeSignal,
  parseIceServers,
  waitIce,
  createSignalBus,
  newSessionId,
} from '../../src/lib/p2p.js'
import { UI_C_MESSAGES } from '../../src/lib/i18n.ui.c.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

const fakeSdp = (type) =>
  [
    'v=0',
    'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    'a=ice-ufrag:abcd',
    'a=ice-pwd:abcdefghijklmnopqrstuvwx',
    'a=fingerprint:sha-256 ' + 'AA:BB:CC:'.repeat(10) + 'AA',
    'a=setup:actpass',
    'a=mid:0',
    'a=sctp-port:5000',
    'a=candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host generation 0',
    'a=candidate:2 1 udp 1686052607 203.0.113.9 50001 typ srflx raddr 192.168.1.20 rport 50000',
    type === 'offer' ? 'a=sendrecv' : 'a=recvonly',
  ].join('\r\n') + '\r\n'

test('信号编码往返一致，且体积明显小于旧版 base64 SDP', () => {
  for (const type of ['offer', 'answer']) {
    const desc = { type, sdp: fakeSdp(type) }
    const code = encodeSignal(desc)
    assert.ok(code.startsWith(P2P_SIGNAL_PREFIX), '应带压缩前缀，便于扫码识别')
    assert.ok(/^[A-Za-z0-9_-]+$/.test(code.slice(P2P_SIGNAL_PREFIX.length)), '应为 base64url，不含 +/=')
    const back = decodeSignal(code)
    assert.equal(back.type, type)
    assert.equal(back.sdp, desc.sdp)
    const legacy = btoa(JSON.stringify(desc)).replace(/\s+/g, '')
    assert.ok(code.length < legacy.length, `压缩串应小于旧版（${code.length} vs ${legacy.length}）`)
  }
})

test('解码兼容旧版整段 base64，并忽略换行空白', () => {
  const desc = { type: 'offer', sdp: fakeSdp('offer') }
  const legacy = btoa(JSON.stringify(desc))
  const wrapped = legacy.slice(0, 40) + '\n' + legacy.slice(40)
  assert.equal(decodeSignal(wrapped).type, 'offer')
})

test('非法信号一律抛出格式错误（不泄漏底层异常）', () => {
  for (const bad of ['', '   ', 'not-a-signal', 'LF1:', 'LF1:@@@', btoa('{"type":"offer"}'), btoa(JSON.stringify({ type: 'offer', sdp: 'x' }))]) {
    assert.throws(() => decodeSignal(bad), /SDP 格式无效/, `应拒绝：${bad.slice(0, 20)}`)
  }
  assert.throws(() => encodeSignal({ type: 'pranswer', sdp: fakeSdp('offer') }), /SDP/)
  assert.throws(() => encodeSignal({ type: 'offer', sdp: '' }), /SDP/)
})

test('超长信号被拒绝，避免生成不可扫二维码', () => {
  // 随机不可压缩内容，模拟异常膨胀的 SDP
  const rand = Array.from({ length: 8000 }, () => Math.random().toString(36).slice(2, 10)).join('')
  const huge = { type: 'offer', sdp: fakeSdp('offer') + 'a=x:' + rand + '\r\n' }
  assert.throws(() => encodeSignal(huge), /信号串过长/)
  assert.ok(SIGNAL_MAX_LEN >= 1000 && SIGNAL_MAX_LEN <= 6000)
})

test('ICE 默认 STUN 池可关闭，自定义只放行 stun/turn/turns 且去重', () => {
  const on = parseIceServers('', { useStun: true }).iceServers
  assert.equal(on.length, DEFAULT_STUN.length, '默认启用内置 STUN 池')
  assert.ok(DEFAULT_STUN.length >= 2, '池内至少两个公共 STUN，避免单点')
  assert.ok(DEFAULT_STUN.every((u) => /^stun:/i.test(u)))

  const off = parseIceServers('', { useStun: false }).iceServers
  assert.equal(off.length, 0, '关闭后不配置任何外部服务器（纯局域网直连）')

  const custom = parseIceServers(
    'stun:stun.example.com:3478, htTPS://evil.example/x, turn:turn.example.com:3478?transport=tcp turns:turns.example.com:5349 http://a; STUN:stun.cloudflare.com:3478,stun:stun.example.com:3478',
    { useStun: false },
  ).iceServers.map((x) => x.urls)
  assert.deepEqual(custom, [
    'stun:stun.example.com:3478',
    'turn:turn.example.com:3478?transport=tcp',
    'turns:turns.example.com:5349',
    'stun:stun.cloudflare.com:3478',
  ])

  const merged = parseIceServers('stun:stun.cloudflare.com:3478', { useStun: true }).iceServers
  assert.equal(merged.filter((x) => x.urls === 'stun:stun.cloudflare.com:3478').length, 1, '与默认池重复应去重')
  assert.equal(merged.length, DEFAULT_STUN.length)
})

test('waitIce：收集完成立即返回，超时返回已收集数并标记 timedOut', async () => {
  const mk = () => {
    const listeners = {}
    return {
      iceGatheringState: 'gathering',
      addEventListener: (k, fn) => { (listeners[k] ||= []).push(fn) },
      removeEventListener: (k, fn) => { listeners[k] = (listeners[k] || []).filter((f) => f !== fn) },
      fire: (k, e) => (listeners[k] || []).forEach((f) => f(e)),
    }
  }
  assert.equal(ICE_WAIT_MS, 8000, '等待上限应为 8s，不再 1.5s 截断')

  const done = mk()
  let progress = []
  const p1 = waitIce(done, { timeout: 500, onProgress: (x) => progress.push(x) })
  done.fire('icecandidate', { candidate: { candidate: 'a' } })
  done.fire('icecandidate', { candidate: { candidate: 'b' } })
  done.fire('icecandidate', { candidate: null })
  done.iceGatheringState = 'complete'
  done.fire('icegatheringstatechange')
  const r1 = await p1
  assert.deepEqual(r1, { candidates: 2, complete: true, timedOut: false })
  assert.equal(progress.at(-1).state, 'complete')

  const slow = mk()
  const p2 = waitIce(slow, { timeout: 40 })
  slow.fire('icecandidate', { candidate: { candidate: 'only-one' } })
  const r2 = await p2
  assert.deepEqual(r2, { candidates: 1, complete: false, timedOut: true }, '超时仍带回已收集候选供诊断')
})

test('传输参数：64KB 分片与带水位流控', () => {
  assert.equal(CHUNK_SIZE, 64 * 1024)
  assert.ok(BUFFER_LOW < BUFFER_HIGH)
  assert.equal(BUFFER_LOW, 256 * 1024)
  assert.equal(END_MARK, '__END__')
})

test('同机信号总线只转发合法 offer/answer，session 唯一可复现', async () => {
  const got = []
  const bus = createSignalBus((m) => got.push(m))
  assert.ok(bus, 'Node 22 提供 BroadcastChannel，应可用')
  if (typeof BroadcastChannel !== 'undefined') {
    const peer = new BroadcastChannel('lf-p2p-signal')
    peer.postMessage({ kind: 'offer', session: 's1', signal: 'LF1:abc' })
    peer.postMessage({ kind: 'junk' })
    peer.postMessage({ kind: 'answer', session: 's1' })
    peer.postMessage({ kind: 'answer', session: 's1', signal: 'LF1:def' })
    peer.close()
    await new Promise((r) => setTimeout(r, 60))
    assert.equal(got.length, 2, '只收 offer/answer 且带 session 与 signal')
    assert.deepEqual(got.map((m) => m.kind), ['offer', 'answer'])
  }
  bus.close()
  assert.notEqual(newSessionId(), newSessionId())
})

test('ShareFiles 契约：走压缩信令/扫码/同机通道与流控，且无硬编码 STUN', () => {
  const src = read('src/views/ShareFiles.vue')
  assert.ok(src.includes("from '../lib/p2p.js'"))
  assert.ok(src.includes('encodeSignal(') && src.includes('decodeSignal('), '信令应压缩编解码')
  assert.ok(src.includes('createSignalBus('), '应接入同机 BroadcastChannel 自动握手')
  assert.ok(src.includes('renderQrCanvas') && src.includes('detectFromCanvas'), '二维码生成与扫码')
  assert.ok(src.includes('bufferedamountlow') && src.includes('bufferedAmountLowThreshold'), '应用事件流控')
  assert.ok(src.includes('CHUNK_SIZE'), '分片改用共享常量（64KB）')
  assert.ok(!src.includes('16 * 1024'), '不得残留 16KB 分片')
  assert.ok(!src.includes('stun.l.google.com'), '不得在页面硬编码 STUN 地址')
  assert.ok(src.includes('ch.onclose') && src.includes('ch.onerror'), '数据通道关闭/异常应有监听')
  assert.ok(src.includes('stopScan()') && src.includes('stopStream()'), '卸载/切角色应清理摄像头')
  const keys = ['modeHint', 'useStun', 'iceStat', 'scanStart', 'scanStop', 'scanning', 'scanFail', 'qrHint', 'autoWait', 'autoDone', 'copyDone']
  for (const [lang, dict] of Object.entries(UI_C_MESSAGES)) {
    for (const k of keys) assert.ok(dict.ui?.share?.[k], `${lang} 缺少 ui.share.${k}`)
  }
})
