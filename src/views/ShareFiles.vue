<script setup>
import { ref, computed, onBeforeUnmount } from 'vue'
import DropZone from '../components/DropZone.vue'
import HelpTip from '../components/HelpTip.vue'
import StepBar from '../components/StepBar.vue'
import StatusPill from '../components/StatusPill.vue'
import { formatSize } from '../utils.js'
import { T } from '../lib/i18n.dev.js'

const role = ref('send') // send | receive
const file = ref(null)
const localSDP = ref('') // 本端需发给对方的
const remoteSDP = ref('') // 对方粘贴过来的
const status = ref('')
const flowDone = ref(false)
const progress = ref(0)
const busy = ref(false)
const pc = ref(null)
const recvName = ref('')
const recvBlob = ref(null)
const iceServers = ref('') // 可选：逗号分隔的 stun:/turn: 地址；留空即不配置外部服务器（纯局域网直连）
let recvUrl = ''

function onFiles(list) {
  file.value = list[0] || null
}
function parseIceServers(raw) {
  const urls = String(raw || '')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter((s) => /^(stun|turn|turns):/i.test(s))
  return { iceServers: urls.map((urls) => ({ urls })) }
}
function makePC() {
  if (pc.value) { try { pc.value.close() } catch {} }
  if (recvUrl) { URL.revokeObjectURL(recvUrl); recvUrl = '' }
  const c = new RTCPeerConnection(parseIceServers(iceServers.value))
  const onConnState = () => {
    const st = c.iceConnectionState
    const cs = c.connectionState
    const failed = st === 'failed' || cs === 'failed'
    const closed = st === 'closed' || cs === 'closed'
    if (!flowDone.value && pc.value === c && (failed || closed)) {
      fail(T('ui.share.stConnFail', { msg: failed ? 'ICE / 连接失败' : '连接已关闭' }))
    }
  }
  c.addEventListener('iceconnectionstatechange', onConnState)
  c.addEventListener('connectionstatechange', onConnState)
  return c
}
function parseSDP(raw) {
  const desc = JSON.parse(atob(String(raw || '').trim()))
  if (!desc || typeof desc !== 'object' || !desc.type || !desc.sdp) throw new Error('SDP 格式无效')
  return desc
}
function fail(msg) {
  status.value = msg
  busy.value = false
  flowDone.value = false
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
// 背压：等待 DataChannel 缓冲区排空，避免大文件一次性灌满导致断连
async function drain(ch) {
  while (ch.bufferedAmount > 256 * 1024) {
    if (ch.readyState !== 'open') throw new Error('通道已关闭')
    await wait(40)
  }
}
async function startSend() {
  if (!file.value) return
  busy.value = true
  flowDone.value = false
  status.value = T('ui.share.stOffer')
  try {
    const c = makePC()
    pc.value = c
    const ch = c.createDataChannel('file')
    ch.binaryType = 'arraybuffer'
    ch.onopen = () => {
      status.value = T('ui.share.stConnected')
      sendFile(ch)
    }
    const offer = await c.createOffer()
    await c.setLocalDescription(offer)
    await waitIce(c)
    localSDP.value = btoa(JSON.stringify(c.localDescription))
    status.value = T('ui.share.stSendPrompt')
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
  try { desc = parseSDP(remoteSDP.value) }
  catch { return fail(T('ui.share.stInvalidSdp')) }
  try {
    await pc.value.setRemoteDescription(desc)
    status.value = T('ui.share.stWaitingChannel')
  } catch (e) {
    fail(T('ui.share.stConnFail', { msg: String(e && e.message ? e.message : e) }))
  }
}
async function sendFile(ch) {
  try {
    const size = file.value.size
    ch.send(JSON.stringify({ name: file.value.name, size }))
    const chunk = 16 * 1024
    if (size === 0) {
      progress.value = 100
      ch.send('__END__')
      flowDone.value = true
      status.value = T('ui.share.stSent') + ' ✅'
      return
    }
    // 分片流式读取，配合 bufferedAmount 背压，避免整文件一次读入内存
    for (let off = 0; off < size; off += chunk) {
      await drain(ch)
      if (ch.readyState !== 'open') throw new Error('通道已关闭')
      const slice = file.value.slice(off, Math.min(off + chunk, size))
      ch.send(await slice.arrayBuffer())
      progress.value = Math.min(99, Math.round(((off + slice.size) / size) * 100))
    }
    // 等所有字节真正发出后再发结束标记，消除 50ms 竞态
    while (ch.bufferedAmount > 0 && ch.readyState === 'open') await wait(40)
    if (ch.readyState !== 'open') throw new Error('通道已关闭，无法发送结束标记')
    ch.send('__END__')
    progress.value = 100
    flowDone.value = true
    status.value = T('ui.share.stSent') + ' ✅'
  } catch (e) {
    fail(String(e.message || e))
  }
}
async function startReceive() {
  if (!remoteSDP.value) return
  let offer
  try { offer = parseSDP(remoteSDP.value) }
  catch { return fail(T('ui.share.stInvalidSdp')) }
  busy.value = true
  flowDone.value = false
  status.value = T('ui.share.stPreparing')
  const c = makePC()
  pc.value = c
  const chunks = []
  let recvBytes = 0
  let meta = null
  c.ondatachannel = (e) => {
    const ch = e.channel
    ch.binaryType = 'arraybuffer'
    ch.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        if (ev.data === '__END__') {
          const blob = new Blob(chunks)
          recvBlob.value = blob
          recvName.value = meta?.name || 'received'
          flowDone.value = true
          progress.value = 100
          status.value = T('ui.share.stReceived') + ' ✅ ' + formatSize(blob.size)
          return
        }
        try { meta = JSON.parse(ev.data) } catch { return }
        status.value = T('ui.share.stReceiving', { name: meta.name })
        return
      }
      chunks.push(ev.data)
      recvBytes += ev.data.byteLength || 0
      if (meta && meta.size > 0) progress.value = Math.min(99, Math.round((recvBytes / meta.size) * 100))
    }
  }
  try {
    await c.setRemoteDescription(offer)
    const answer = await c.createAnswer()
    await c.setLocalDescription(answer)
    await waitIce(c)
    localSDP.value = btoa(JSON.stringify(c.localDescription))
    status.value = T('ui.share.stAnswerPrompt')
  } catch (e) {
    fail(String(e && e.message ? e.message : e))
    return
  }
  busy.value = false
}
function waitIce(c) {
  return new Promise((res) => {
    if (c.iceGatheringState === 'complete') return res()
    c.onicegatheringstatechange = () => { if (c.iceGatheringState === 'complete') res() }
    setTimeout(res, 1500)
  })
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
onBeforeUnmount(() => { if (pc.value) { try { pc.value.close() } catch {} } if (recvUrl) URL.revokeObjectURL(recvUrl) })

// 当前流程的步骤指引（发送方 / 接收方）
const flowSteps = computed(() => {
  const done = flowDone.value
  if (role.value === 'send') {
    return [
      { label: T('ui.share.stepInvite'), state: localSDP.value ? 'done' : 'active' },
      { label: T('ui.share.stepPasteAnswer'), state: localSDP.value && remoteSDP.value ? 'done' : (localSDP.value ? 'active' : 'todo') },
      { label: T('ui.share.stepSend'), state: done ? 'done' : (localSDP.value ? 'active' : 'todo') },
    ]
  }
  return [
    { label: T('ui.share.stepPasteInvite'), state: remoteSDP.value ? 'done' : 'active' },
    { label: T('ui.share.stepAnswer'), state: localSDP.value ? 'done' : (remoteSDP.value ? 'active' : 'todo') },
    { label: T('ui.share.stepReceive'), state: recvBlob.value ? 'done' : (localSDP.value ? 'active' : 'todo') },
  ]
})
const flowState = computed(() => {
  if (flowDone.value) return 'done'
  if (busy.value) return 'working'
  return 'idle'
})
</script>

<template>
  <h1 class="page-title">{{ T('ui.share.pageTitle') }}</h1>
  <p class="page-sub">{{ T('ui.share.sub') }}</p>

  <HelpTip :title="T('ui.share.helpTitle')" icon="bi-share" open tone="tip">
    <ol class="howto">
      <li v-html="T('ui.share.help1')"></li>
      <li v-html="T('ui.share.help2')"></li>
      <li v-html="T('ui.share.help3')"></li>
    </ol>
    <p style="margin:8px 0 0">{{ T('ui.share.helpNote') }}</p>
  </HelpTip>

  <div class="tabs">
    <button :class="{ active: role === 'send' }" @click="role = 'send'">{{ T('ui.share.roleSend') }}</button>
    <button :class="{ active: role === 'receive' }" @click="role = 'receive'">{{ T('ui.share.roleReceive') }}</button>
  </div>

  <StepBar :steps="flowSteps" />

  <div class="panel">
    <StatusPill :state="flowState" :label="status || (busy ? T('ui.share.stWorking') : T('ui.share.stIdle'))" />
    <div class="field"><label>{{ T('ui.share.iceLabel') }}</label>
      <input v-model="iceServers" :placeholder="T('ui.share.icePh')" style="width:100%" /></div>
    <template v-if="role === 'send'">
      <DropZone :multiple="false" :single="T('ui.share.single')" :hint="T('ui.share.dropHint')" @files="onFiles" />
      <div v-if="file" class="status">{{ T('ui.share.toSend') }}<b style="color:var(--txt)">{{ file.name }}</b> · {{ formatSize(file.size) }}</div>
      <div class="row wrap">
        <button class="btn" :disabled="busy || !file" @click="startSend"><i class="bi bi-send"></i> {{ T('ui.share.btnInvite') }}</button>
        <button class="btn ghost" :disabled="!pc" @click="acceptSendAnswer"><i class="bi bi-check2"></i> {{ T('ui.share.btnConnect') }}</button>
      </div>
    </template>
    <template v-else>
      <div class="field"><label>{{ T('ui.share.pasteInviteLabel') }}</label>
        <textarea v-model="remoteSDP" rows="3" style="width:100%"></textarea></div>
      <button class="btn" :disabled="busy || !remoteSDP" @click="startReceive"><i class="bi bi-reply"></i> {{ T('ui.share.btnAnswer') }}</button>
      <div v-if="recvBlob" class="row wrap"><button class="btn green" @click="downloadRecv"><i class="bi bi-download"></i> {{ T('ui.share.btnDownload', { name: recvName, size: formatSize(recvBlob.size) }) }}</button></div>
    </template>

    <div class="field" v-if="localSDP"><label>{{ T('ui.share.localCred') }}</label>
      <textarea :value="localSDP" rows="3" readonly style="width:100%;font-family:monospace;font-size:11px"></textarea>
      <button class="btn ghost" @click="navigator.clipboard.writeText(localSDP)"><i class="bi bi-clipboard"></i> {{ T('ui.share.btnCopy') }}</button>
    </div>
    <div v-if="role === 'receive' && !localSDP && remoteSDP" class="field"><label>{{ T('ui.share.localAnswer') }}</label></div>

    <div v-if="busy || progress" class="progress"><span :style="{ width: progress + '%' }"></span></div>
    <div v-if="status" class="msg info">{{ status }}</div>
  </div>
</template>
