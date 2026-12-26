// P2P 信令与传输公共逻辑（零服务器、零上传）。
// - 信令压缩：{v,t,s} → deflate → base64url，体积约为原始 base64 的 1/4，缩短粘贴/二维码长度；
// - ICE：默认公共 STUN 池（可关闭），自定义 stun:/turn:/turns: 白名单过滤；
// - 等待候选：等 gathering 完成或超时（8s），不再 1.5s 截断；
// - 传输：64KB 分片 + 高低水位流控；
// - 同机信号总线：BroadcastChannel 让同一浏览器的两个标签页免复制粘贴自动握手。
// 纯逻辑与 DOM 解耦，便于 Node 单测。
import { deflateSync, inflateSync } from 'fflate'

export const P2P_SIGNAL_PREFIX = 'LF1:'
// 压缩后信号串上限（字符）：超出说明 SDP 异常膨胀，直接拒绝避免生成不可扫的超长二维码
export const SIGNAL_MAX_LEN = 4000
// 默认公共 STUN 池：仅在勾选「使用默认 STUN」时生效，可一键关闭
export const DEFAULT_STUN = [
  'stun:stun.cloudflare.com:3478',
  'stun:stun.l.google.com:19302',
]
export const ICE_WAIT_MS = 8000
export const CHUNK_SIZE = 64 * 1024
export const BUFFER_HIGH = 1024 * 1024
export const BUFFER_LOW = 256 * 1024
export const SIGNAL_CHANNEL = 'lf-p2p-signal'
export const END_MARK = '__END__'

const enc = new TextEncoder()
const dec = new TextDecoder()

function bytesToB64Url(u8) {
  let bin = ''
  for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function b64UrlToBytes(str) {
  const s = String(str).replace(/-/g, '+').replace(/_/g, '/')
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : ''
  const bin = atob(s + pad)
  const u8 = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
  return u8
}

function checkDesc(desc) {
  if (!desc || typeof desc !== 'object' || !desc.type || !desc.sdp) throw new Error('SDP 格式无效')
  if (desc.type !== 'offer' && desc.type !== 'answer') throw new Error('SDP 类型无效')
  if (typeof desc.sdp !== 'string' || !desc.sdp.includes('v=0')) throw new Error('SDP 内容无效')
  return { type: desc.type, sdp: desc.sdp }
}

// 编码：RTCSessionDescription 字段精简为 t/s 后再压缩
export function encodeSignal(desc) {
  const d = checkDesc(desc)
  const raw = enc.encode(JSON.stringify({ v: 1, t: d.type, s: d.sdp }))
  const out = P2P_SIGNAL_PREFIX + bytesToB64Url(deflateSync(raw, { level: 9 }))
  if (out.length > SIGNAL_MAX_LEN) throw new Error('信号串过长，无法安全交换')
  return out
}

// 解码：新格式 LF1: 压缩串；兼容旧版 btoa(JSON) 粘贴内容
export function decodeSignal(text) {
  const raw = String(text || '').replace(/\s+/g, '')
  if (!raw) throw new Error('SDP 格式无效')
  try {
    if (raw.startsWith(P2P_SIGNAL_PREFIX)) {
      const bytes = b64UrlToBytes(raw.slice(P2P_SIGNAL_PREFIX.length))
      const obj = JSON.parse(dec.decode(inflateSync(bytes)))
      return checkDesc({ type: obj.t, sdp: obj.s })
    }
    // 旧版兼容：整段 base64 的 {type, sdp}
    const obj = JSON.parse(atob(raw))
    return checkDesc(obj)
  } catch {
    throw new Error('SDP 格式无效')
  }
}

// 自定义 ICE 地址白名单过滤；useStun 时并入默认 STUN 池（去重）
export function parseIceServers(raw, { useStun = true } = {}) {
  const custom = String(raw || '')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter((s) => /^(stun|turns?):/i.test(s))
    .map((s) => s.replace(/^(stun|turns?):/i, (m) => m.toLowerCase()))
  const list = []
  const seen = new Set()
  const push = (u) => {
    const k = u.toLowerCase()
    if (seen.has(k)) return
    seen.add(k)
    list.push(u)
  }
  if (useStun) DEFAULT_STUN.forEach(push)
  custom.forEach(push)
  return { iceServers: list.map((urls) => ({ urls })) }
}

// 等待 ICE 候选收集：收集完成即返回；超时 8s 也返回（附带已收集数量与是否超时）
export function waitIce(pc, { timeout = ICE_WAIT_MS, onProgress } = {}) {
  return new Promise((resolve) => {
    let candidates = 0
    let done = false
    const finish = (complete) => {
      if (done) return
      done = true
      clearTimeout(timer)
      pc.removeEventListener('icecandidate', onCand)
      pc.removeEventListener('icegatheringstatechange', onState)
      resolve({ candidates, complete, timedOut: !complete })
    }
    const onCand = (e) => {
      if (e.candidate && e.candidate.candidate) {
        candidates += 1
        if (onProgress) onProgress({ candidates, state: pc.iceGatheringState })
      }
    }
    const onState = () => {
      if (onProgress) onProgress({ candidates, state: pc.iceGatheringState })
      if (pc.iceGatheringState === 'complete') finish(true)
    }
    const timer = setTimeout(() => finish(pc.iceGatheringState === 'complete'), timeout)
    pc.addEventListener('icecandidate', onCand)
    pc.addEventListener('icegatheringstatechange', onState)
    onProgress?.({ candidates, state: pc.iceGatheringState })
    if (pc.iceGatheringState === 'complete') finish(true)
  })
}

// 同机信号总线（同一浏览器多标签自动握手）；环境不支持时返回 null
export function createSignalBus(onMessage) {
  if (typeof BroadcastChannel === 'undefined') return null
  let ch
  try {
    ch = new BroadcastChannel(SIGNAL_CHANNEL)
  } catch {
    return null
  }
  ch.onmessage = (e) => {
    const d = e.data
    if (!d || typeof d !== 'object') return
    if (d.kind !== 'offer' && d.kind !== 'answer') return
    if (typeof d.signal !== 'string' || typeof d.session !== 'string') return
    onMessage(d)
  }
  return {
    post(msg) {
      try {
        ch.postMessage(msg)
      } catch {
        /* 通道已关闭 */
      }
    },
    close() {
      try {
        ch.close()
      } catch {
        /* ignore */
      }
    },
  }
}

export function newSessionId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}
