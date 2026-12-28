<script setup>
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue'
import DropZone from '../components/DropZone.vue'
import HelpTip from '../components/HelpTip.vue'
import StepBar from '../components/StepBar.vue'
import StatusPill from '../components/StatusPill.vue'
import {formatSize} from '../utils.js'
import {T} from '../lib/i18n.dev.js'
import {
  BUFFER_HIGH,
  BUFFER_LOW,
  CHUNK_SIZE,
  createSignalBus,
  decodeSignal,
  encodeSignal,
  END_MARK,
  newSessionId,
  parseIceServers,
  waitIce,
} from '../lib/p2p.js'

const role = ref('send') // send | receive
const file = ref(null)
const localSDP = ref('') // 本端需发给对方的压缩信号串
const remoteSDP = ref('') // 对方粘贴/扫码过来的
const status = ref('')
const flowDone = ref(false)
const progress = ref(0)
const busy = ref(false)
const pc = ref(null)
const recvName = ref('')
const recvBlob = ref(null)
const iceServers = ref('') // 可选：自建 stun:/turn: 地址
const useStun = ref(true) // 默认公共 STUN 池开关（可关闭）
const iceInfo = ref({candidates: 0, state: 'new'})
const session = ref('')
const autoState = ref('') // '' | 'wait' | 'done'
const qrUrl = ref('')
const scanning = ref(false)
const videoEl = ref(null)
let recvUrl = ''
let bus = null
let scanStream = null
let scanTimer = 0

function onFiles(list) {
  file.value = list[0] || null
}

function iceConfig() {
  return parseIceServers(iceServers.value, {useStun: useStun.value})
}

function makePC() {
  if (pc.value) {
    try {
      pc.value.close()
    } catch {
    }
  }
  if (recvUrl) {
    URL.revokeObjectURL(recvUrl);
    recvUrl = ''
  }
  const c = new RTCPeerConnection(iceConfig())
  const onConnState = () => {
    const st = c.iceConnectionState
    const cs = c.connectionState
    const failed = st === 'failed' || cs === 'failed'
    const closed = st === 'closed' || cs === 'closed'
    if (!flowDone.value && pc.value === c && (failed || closed)) {
      fail(T('ui.share.stConnFail', {msg: failed ? 'ICE / 连接失败' : '连接已关闭'}))
    }
  }
  c.addEventListener('iceconnectionstatechange', onConnState)
  c.addEventListener('connectionstatechange', onConnState)
  return c
}

function parseSDP(raw) {
  // 统一走压缩信号解码（兼容旧版整段 base64）
  return decodeSignal(raw)
}

function fail(msg) {
  status.value = msg
  busy.value = false
  flowDone.value = false
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// 流控：缓冲高于高水位就等 bufferedamountlow，避免 16KB+40ms 轮询式低吞吐
function drain(ch) {
  if (ch.bufferedAmount <= BUFFER_HIGH) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      resolve()
    }, 5000)
    const onLow = () => {
      cleanup()
      resolve()
    }
    const onClose = () => {
      cleanup()
      reject(new Error('通道已关闭'))
    }

    function cleanup() {
      clearTimeout(timer)
      try {
        ch.removeEventListener('bufferedamountlow', onLow)
        ch.removeEventListener('close', onClose)
      } catch {
      }
    }

    ch.addEventListener('bufferedamountlow', onLow)
    ch.addEventListener('close', onClose)
  })
}

function wireChannel(ch) {
  ch.binaryType = 'arraybuffer'
  ch.bufferedAmountLowThreshold = BUFFER_LOW
  ch.onerror = (e) => {
    if (!flowDone.value) fail(T('ui.share.stConnFail', {msg: String(e?.error?.message || e?.message || '数据通道异常')}))
  }
  ch.onclose = () => {
    if (!flowDone.value && progress.value > 0) fail(T('ui.share.stConnFail', {msg: '数据通道已关闭'}))
  }
}

async function startSend() {
  if (!file.value) return
  busy.value = true
  flowDone.value = false
  progress.value = 0
  localSDP.value = ''
  remoteSDP.value = ''
  iceInfo.value = {candidates: 0, state: 'new'}
  autoState.value = ''
  session.value = newSessionId()
  status.value = T('ui.share.stOffer')
  try {
    const c = makePC()
    pc.value = c
    const ch = c.createDataChannel('file')
    wireChannel(ch)
    ch.onopen = () => {
      status.value = T('ui.share.stConnected')
      sendFile(ch)
    }
    const offer = await c.createOffer()
    await c.setLocalDescription(offer)
    iceInfo.value = await waitIce(c, {
      onProgress: (p) => {
        iceInfo.value = {candidates: p.candidates, state: p.state}
      },
    })
    localSDP.value = encodeSignal(c.localDescription)
    busy.value = false
    status.value = T('ui.share.stSendPrompt')
    // 同机快速通道：广播邀请，另一个标签页的接收端会自动应答
    if (bus) {
      bus.post({from: 'send', kind: 'offer', session: session.value, signal: localSDP.value})
      autoState.value = 'wait'
    }
  } catch (e) {
    // 异常必须复位 busy，否则「生成邀请」按钮永久卡死
    fail(String(e && e.message ? e.message : e))
    return
  }
  busy.value = false
}

async function acceptSendAnswer() {
  if (!pc.value) return fail(T('ui.share.stIdle'))
  let desc
  try {
    desc = parseSDP(remoteSDP.value)
  } catch {
    return fail(T('ui.share.stInvalidSdp'))
  }
  try {
    await pc.value.setRemoteDescription(desc)
    busy.value = false
    status.value = T('ui.share.stWaitingChannel')
  } catch (e) {
    fail(T('ui.share.stConnFail', {msg: String(e && e.message ? e.message : e)}))
  }
}

async function sendFile(ch) {
  try {
    const size = file.value.size
    ch.send(JSON.stringify({name: file.value.name, size, type: file.value.type || ''}))
    if (size === 0) {
      progress.value = 100
      ch.send(END_MARK)
      flowDone.value = true
      status.value = T('ui.share.stSent') + ' ✅'
      return
    }
    // 64KB 分片 + 高低水位背压，避免整文件一次读入内存与缓冲区灌满断连
    for (let off = 0; off < size; off += CHUNK_SIZE) {
      if (ch.readyState !== 'open') throw new Error('通道已关闭')
      await drain(ch)
      if (ch.readyState !== 'open') throw new Error('通道已关闭')
      const slice = file.value.slice(off, Math.min(off + CHUNK_SIZE, size))
      ch.send(await slice.arrayBuffer())
      progress.value = Math.min(99, Math.round(((off + slice.size) / size) * 100))
    }
    // 等所有字节真正发出后再发结束标记，消除竞态
    while (ch.bufferedAmount > 0 && ch.readyState === 'open') await wait(30)
    if (ch.readyState !== 'open') throw new Error('通道已关闭，无法发送结束标记')
    ch.send(END_MARK)
    progress.value = 100
    flowDone.value = true
    status.value = T('ui.share.stSent') + ' ✅'
  } catch (e) {
    fail(String(e.message || e))
  }
}

async function startReceive() {
  const raw = remoteSDP.value
  if (!raw) return
  let offer
  try {
    offer = parseSDP(raw)
  } catch {
    return fail(T('ui.share.stInvalidSdp'))
  }
  busy.value = true
  flowDone.value = false
  progress.value = 0
  localSDP.value = ''
  iceInfo.value = {candidates: 0, state: 'new'}
  if (!session.value) session.value = newSessionId()
  status.value = T('ui.share.stPreparing')
  try {
    const c = makePC()
    pc.value = c
    let chunks = []
    let recvBytes = 0
    let meta = null
    c.ondatachannel = (e) => {
      const ch = e.channel
      wireChannel(ch)
      ch.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          if (ev.data === END_MARK) {
            const blob = new Blob(chunks, {type: meta?.type || 'application/octet-stream'})
            chunks = [] // 完成后释放分片引用
            recvBlob.value = blob
            recvName.value = meta?.name || 'received'
            flowDone.value = true
            progress.value = 100
            status.value = T('ui.share.stReceived') + ' ✅ ' + formatSize(blob.size)
            return
          }
          try {
            meta = JSON.parse(ev.data)
          } catch {
            return
          }
          status.value = T('ui.share.stReceiving', {name: meta.name})
          return
        }
        chunks.push(ev.data)
        recvBytes += ev.data.byteLength || 0
        if (meta && meta.size > 0) progress.value = Math.min(99, Math.round((recvBytes / meta.size) * 100))
      }
    }
    await c.setRemoteDescription(offer)
    const answer = await c.createAnswer()
    await c.setLocalDescription(answer)
    iceInfo.value = await waitIce(c, {
      onProgress: (p) => {
        iceInfo.value = {candidates: p.candidates, state: p.state}
      },
    })
    localSDP.value = encodeSignal(c.localDescription)
    busy.value = false
    status.value = T('ui.share.stAnswerPrompt')
    if (bus && session.value) {
      bus.post({from: 'receive', kind: 'answer', session: session.value, signal: localSDP.value})
    }
  } catch (e) {
    fail(String(e && e.message ? e.message : e))
    return
  }
  busy.value = false
}

function resetFlow() {
  stopScan()
  if (pc.value) {
    try {
      pc.value.close()
    } catch {
    }
  }
  pc.value = null
  if (recvUrl) {
    URL.revokeObjectURL(recvUrl);
    recvUrl = ''
  }
  file.value = null
  localSDP.value = ''
  remoteSDP.value = ''
  recvBlob.value = null
  recvName.value = ''
  progress.value = 0
  flowDone.value = false
  busy.value = false
  status.value = ''
  autoState.value = ''
  session.value = ''
  iceInfo.value = {candidates: 0, state: 'new'}
}

function switchRole(r) {
  if (role.value === r) return
  role.value = r
  resetFlow()
}

watch(localSDP, async (v) => {
  if (!v) {
    qrUrl.value = '';
    return
  }
  try {
    const {renderQrCanvas} = await import('../lib/qrcode.js')
    const {canvas} = await renderQrCanvas(v, {ec: 'L', size: 320, margin: 2})
    qrUrl.value = canvas.toDataURL('image/png')
  } catch {
    qrUrl.value = '' // 二维码失败不阻断文本信令
  }
})

async function copySignal(text) {
  try {
    await navigator.clipboard.writeText(text)
    status.value = T('ui.share.copyDone')
  } catch {
    status.value = T('ui.share.stIdle')
  }
}

// 摄像头扫码：命中 LF1: 压缩信号后自动填入并启动对应步骤
async function startScan() {
  if (scanning.value) {
    stopScan();
    return
  }
  scanning.value = true
  status.value = T('ui.share.scanning')
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('getUserMedia 不可用')
    scanStream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}, audio: false})
    await nextTick()
    if (videoEl.value) {
      videoEl.value.srcObject = scanStream
      await videoEl.value.play()
    }
    scanTick()
  } catch (e) {
    scanning.value = false
    stopStream()
    fail(T('ui.share.scanFail', {msg: String(e?.message || e)}))
  }
}

async function scanTick() {
  if (!scanning.value) return
  try {
    const v = videoEl.value
    if (v && v.videoWidth) {
      const {grabFrame, detectFromCanvas} = await import('../lib/qrcode.js')
      const canvas = grabFrame(v, 900)
      const res = await detectFromCanvas(canvas)
      const hit = (res.hits || []).find((h) => h.text && h.text.trim().startsWith('LF1:'))
      if (hit) {
        const text = hit.text.trim()
        stopScan()
        if (role.value === 'receive') {
          session.value = ''
          remoteSDP.value = text
          startReceive()
        } else {
          remoteSDP.value = text
          acceptSendAnswer()
        }
        return
      }
    }
  } catch {
    /* 单帧识别失败继续下一帧 */
  }
  scanTimer = setTimeout(scanTick, 250)
}

function stopScan() {
  scanning.value = false
  clearTimeout(scanTimer)
  stopStream()
}

function stopStream() {
  if (scanStream) {
    try {
      scanStream.getTracks().forEach((t) => t.stop())
    } catch {
    }
    scanStream = null
  }
  if (videoEl.value) videoEl.value.srcObject = null
}

function downloadRecv() {
  if (recvBlob.value) {
    if (recvUrl) URL.revokeObjectURL(recvUrl)
    recvUrl = URL.createObjectURL(recvBlob.value)
    const a = document.createElement('a')
    a.href = recvUrl
    a.download = recvName.value
    a.click()
  }
}

function onBusMsg(msg) {
  if (role.value === 'receive') {
    if (msg.kind !== 'offer') return
    if (flowDone.value || recvBlob.value || busy.value || localSDP.value) return
    session.value = msg.session
    remoteSDP.value = msg.signal
    autoState.value = 'done'
    status.value = T('ui.share.autoDone')
    startReceive()
    return
  }
  if (msg.kind !== 'answer') return
  if (!pc.value || !localSDP.value || flowDone.value) return
  if (session.value && msg.session && msg.session !== session.value) return
  remoteSDP.value = msg.signal
  autoState.value = 'done'
  status.value = T('ui.share.autoDone')
  acceptSendAnswer()
}

onMounted(() => {
  bus = createSignalBus(onBusMsg)
})
onBeforeUnmount(() => {
  stopScan()
  if (bus) bus.close()
  if (pc.value) {
    try {
      pc.value.close()
    } catch {
    }
  }
  if (recvUrl) URL.revokeObjectURL(recvUrl)
})

// 当前流程的步骤指引（发送方 / 接收方）
const flowSteps = computed(() => {
  const done = flowDone.value
  if (role.value === 'send') {
    return [
      {label: T('ui.share.stepInvite'), state: localSDP.value ? 'done' : 'active'},
      {
        label: T('ui.share.stepPasteAnswer'),
        state: localSDP.value && remoteSDP.value ? 'done' : (localSDP.value ? 'active' : 'todo')
      },
      {label: T('ui.share.stepSend'), state: done ? 'done' : (localSDP.value ? 'active' : 'todo')},
    ]
  }
  return [
    {label: T('ui.share.stepPasteInvite'), state: remoteSDP.value ? 'done' : 'active'},
    {label: T('ui.share.stepAnswer'), state: localSDP.value ? 'done' : (remoteSDP.value ? 'active' : 'todo')},
    {label: T('ui.share.stepReceive'), state: recvBlob.value ? 'done' : (localSDP.value ? 'active' : 'todo')},
  ]
})
const flowState = computed(() => {
  if (flowDone.value) return 'done'
  if (busy.value) return 'working'
  return 'idle'
})
const iceLabel = computed(() => T('ui.share.iceStat', {n: iceInfo.value.candidates, state: iceInfo.value.state}))
</script>

<template>
  <h1 class="page-title">{{ T('ui.share.pageTitle') }}</h1>
  <p class="page-sub">{{ T('ui.share.sub') }}</p>

  <HelpTip :title="T('ui.share.helpTitle')" icon="bi-share" tone="tip">
    <ol class="howto">
      <li v-safe-html="T('ui.share.help1')"></li>
      <li v-safe-html="T('ui.share.help2')"></li>
      <li v-safe-html="T('ui.share.help3')"></li>
    </ol>
    <p style="margin:8px 0 0">{{ T('ui.share.helpNote') }}</p>
  </HelpTip>

  <div class="tabs">
    <button :class="{ active: role === 'send' }" @click="switchRole('send')">{{ T('ui.share.roleSend') }}</button>
    <button :class="{ active: role === 'receive' }" @click="switchRole('receive')">{{
        T('ui.share.roleReceive')
      }}
    </button>
  </div>

  <StepBar :steps="flowSteps"/>

  <div class="panel">
    <StatusPill :state="flowState" :label="status || (busy ? T('ui.share.stWorking') : T('ui.share.stIdle'))"/>
    <p class="hint">{{ T('ui.share.modeHint') }}</p>
    <div v-if="autoState === 'wait'" class="msg info">{{ T('ui.share.autoWait') }}</div>

    <div class="field">
      <label class="check-row"><input type="checkbox" v-model="useStun"/> {{ T('ui.share.useStun') }}</label>
      <label>{{ T('ui.share.iceLabel') }}</label>
      <input v-model="iceServers" :placeholder="T('ui.share.icePh')" style="width:100%"/>
      <div class="hint">{{ iceLabel }}</div>
    </div>

    <template v-if="role === 'send'">
      <!-- 发送端：前置（第1步） -->
      <DropZone :multiple="false" :single="T('ui.share.single')" :hint="T('ui.share.dropHint')" :picked="file ? [file] : []" @clear="onFiles([])" @files="onFiles"/>
      <div v-if="file" class="status">
        {{ T('ui.share.toSend') }}<b style="color:var(--txt)">{{ file.name }}</b> · {{ formatSize(file.size) }}
      </div>
      <div class="row wrap">
        <button class="btn" :disabled="busy || !file" @click="startSend">
          <i class="bi bi-send"></i> {{ T('ui.share.btnInvite') }}
        </button>
      </div>
    </template>

    <template v-else>
      <!-- 接收端：前置（第1步） -->
      <div class="field">
        <label>{{ T('ui.share.pasteInviteLabel') }}</label>
        <textarea v-model="remoteSDP" rows="3" style="width:100%;font-family:monospace;font-size:11px"></textarea>
      </div>
      <div class="row wrap">
        <button class="btn" :disabled="busy || !remoteSDP" @click="startReceive">
          <i class="bi bi-reply"></i> {{ T('ui.share.btnAnswer') }}
        </button>
        <button class="btn ghost" @click="startScan">
          <i class="bi bi-qr-code-scan"></i> {{ scanning ? T('ui.share.scanStop') : T('ui.share.scanStart') }}
        </button>
      </div>
    </template>

    <!-- 公共中间块：只出现一次 -->
    <div class="field" v-if="localSDP">
      <label>{{ role === 'send' ? T('ui.share.localCred') : T('ui.share.localAnswer') }}</label>
      <textarea :value="localSDP" rows="3" readonly style="width:100%;font-family:monospace;font-size:11px"></textarea>
      <div class="row wrap">
        <button class="btn ghost" @click="copySignal(localSDP)">
          <i class="bi bi-clipboard"></i> {{ T('ui.share.btnCopy') }}
        </button>
      </div>
      <div v-if="qrUrl" class="row wrap" style="margin-top:8px;gap:10px;align-items:flex-start">
        <img :src="qrUrl" :alt="T('ui.share.qrHint')" width="180" height="180"
             style="border-radius:8px;padding:6px;background:var(--panel)"/>
        <span class="hint">{{ T('ui.share.qrHint') }}</span>
      </div>
    </div>

    <!-- 发送端：后置（第2步，粘贴对方应答） -->
    <div class="field" v-if="role === 'send' && localSDP && !flowDone">
      <label>{{ T('ui.share.pasteAnswerLabel') }}</label>
      <textarea v-model="remoteSDP" rows="3"
                style="width:100%;font-family:monospace;font-size:11px"></textarea>
      <div class="row wrap" style="margin-top:8px">
        <button class="btn" :disabled="!pc || !remoteSDP" @click="acceptSendAnswer">
          <i class="bi bi-check2"></i> {{ T('ui.share.btnConnect') }}
        </button>
        <button class="btn ghost" :disabled="!pc" @click="startScan">
          <i class="bi bi-qr-code-scan"></i> {{ scanning ? T('ui.share.scanStop') : T('ui.share.scanStart') }}
        </button>
      </div>
    </div>

    <!-- 接收端：后置（下载结果，放在本端应答下面） -->
    <div v-if="role === 'receive' && recvBlob" class="row wrap">
      <button class="btn green" @click="downloadRecv">
        <i class="bi bi-download"></i>
        {{ T('ui.share.btnDownload', {name: recvName, size: formatSize(recvBlob.size)}) }}
      </button>
    </div>

    <!-- 公共底部：扫码画面 -->
    <div v-if="scanning" class="field">
      <video ref="videoEl" muted playsinline
             style="width:100%;max-width:360px;border-radius:8px;background:var(--bg)"></video>
    </div>

    <!-- 公共底部：进度和状态 -->
    <div v-if="busy || progress" class="progress"><span :style="{ width: progress + '%' }"></span></div>
    <div v-if="status" class="msg info">{{ status }}</div>
  </div>
</template>
