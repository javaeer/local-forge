// 视频隐私清理 —— 执行层（浏览器运行）。
//
// 职责：把 videoprivacy-core.js 构造好的纯参数，通过 media.js 的 ffmpeg 单例执行。
// 参数构造全部在 core（零依赖、可 Node 单测）；本文件只做「写虚拟FS → exec → 读回 → 清理」。
// 约定与 mediapro.js 一致：每个函数返回 { blob, name, cmd }，供视图下载。

import { writeMediaFile, execMedia, readMediaFiles, unlinkMediaFiles } from './media.js'
import { toUint8 } from './fileio.js'
import {
  sanitizeName, buildMetaArgs, buildMuteArgs, buildPitchArgs,
  buildBlurArgs, regionBox,
} from './videoprivacy-core.js'

const extOf = (name) => (String(name).split('.').pop() || '').toLowerCase()
const basenameNoExt = (name) => String(name).replace(/\.[^.]+$/, '')

async function runOnce(file, args, outName, outMime, onRead) {
  const inName = sanitizeName(file.name)
  await writeMediaFile(inName, await toUint8(file, onRead))
  const [out] = await execMedia(args, [{ name: outName, mime: outMime }])
  await unlinkMediaFiles([inName, outName])
  return out && out.blob
}

/** L1 · 元数据 / GPS 清理（流拷贝，零重编码、画质无损） */
export async function stripVideoMetadata(file, { streamTags = true, onRead } = {}) {
  const inName = sanitizeName(file.name)
  const ext = extOf(file.name) || 'mp4'
  const outName = `clean.${ext}`
  const args = buildMetaArgs(inName, outName, { streamTags })
  const blob = await runOnce(file, args, outName, file.type || 'video/mp4', onRead)
  if (!blob || !blob.size) throw new Error('元数据清理输出为空')
  return {
    blob,
    name: `${basenameNoExt(file.name)}-clean.${ext}`,
    cmd: 'ffmpeg ' + args.join(' '),
  }
}

/** L1 · 声音脱敏：mode = 'mute'（去音轨）| 'pitch'（变声保时长） */
export async function sanitizeAudio(file, { mode = 'mute', pitch = 0.9, rate = 44100, streamTags = true, onRead } = {}) {
  const inName = sanitizeName(file.name)
  const ext = extOf(file.name) || 'mp4'
  const outName = `audio.${ext}`
  const args = mode === 'pitch'
    ? buildPitchArgs(inName, outName, { pitch, rate, streamTags })
    : buildMuteArgs(inName, outName, { streamTags })
  const blob = await runOnce(file, args, outName, file.type || 'video/mp4', onRead)
  if (!blob || !blob.size) throw new Error('声音脱敏输出为空')
  const suffix = mode === 'pitch' ? '-novoice' : '-muted'
  return {
    blob,
    name: `${basenameNoExt(file.name)}${suffix}.${ext}`,
    cmd: 'ffmpeg ' + args.join(' '),
  }
}

/** L2 · 静态区域打码（多区域 + 时间段，重编码视频、音轨拷贝） */
export async function blurRegions(file, { regions = [], width = 1280, height = 720, preset = 'ultrafast', onRead } = {}) {
  if (!regions.length) throw new Error('请至少添加一个打码区域')
  const inName = sanitizeName(file.name)
  const ext = extOf(file.name) || 'mp4'
  const outName = `blurred.${ext}`
  const args = buildBlurArgs(inName, outName, { regions, width, height, preset })
  if (!args) throw new Error('滤镜链为空')
  const blob = await runOnce(file, args, outName, file.type || 'video/mp4', onRead)
  if (!blob || !blob.size) throw new Error('打码输出为空')
  return {
    blob,
    name: `${basenameNoExt(file.name)}-blurred.${ext}`,
    cmd: 'ffmpeg ' + args.join(' '),
  }
}

/** 供视图把归一化区域换算成像素尺寸回显（不执行 ffmpeg） */
export function describeRegion(region, width, height) {
  return regionBox(region, width, height)
}
