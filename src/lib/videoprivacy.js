// 视频隐私清理 —— 执行层（浏览器运行）。
//
// 职责：把 videoprivacy-core.js 构造好的纯参数，通过 media.js 的 ffmpeg 单例执行。
// 参数构造全部在 core（零依赖、可 Node 单测）；本文件只做「写虚拟FS → exec → 读回 → 清理」。
// 约定与 mediapro.js 一致：每个函数返回 { blob, name, cmd }，供视图下载。

import { writeMediaFile, execMedia, readMediaFiles, unlinkMediaFiles } from './media.js'
import { toUint8 } from './fileio.js'
import {
  sanitizeName, buildMetaArgs, buildMuteArgs, buildPitchArgs,
  buildBlurArgs, regionBox, faceDetectorConfig, sanitizeDetections,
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

/* ---------------- L3 · AI 人脸检测（P2 / Pro） ----------------
 * 门控由视图层负责（can('video-ai-reblur')）；未解锁时本函数不会被调用。
 * 模型 bundle / WASM / tflite 全是 public/mediapipe/ 静态资源，不进 JS chunk。
 */

let detectorPromise = null

// 原生动态 import 的间接引用：Vite 在 dev 下会把源码里字面的 `import(variable)`
// 静态改写为 `import(url + '?import')` 并交给 transform 中间件；public 目录下的
// .mjs 带 ?import 会被当作源码模块加载而返回 500（"should not be imported from
// source code"）。用 `@vite-ignore` 让 Vite 跳过静态改写，浏览器运行时按裸 URL
// 请求 public 文件（200 text/javascript），dev 与生产行为一致。
// 不能再用 `new Function` 构造：CSP（script-src 'self' 'wasm-unsafe-eval'）禁止
// unsafe-eval，模块求值阶段就会抛 EvalError，导致整个页面 setup 中断。
// bundle 无 import.meta.url 依赖，wasm 路径由 FilesetResolver(wasmDir) 决定，
// 因此不经 Vite 处理不影响模型加载。
const nativeImport = (u) => import(/* @vite-ignore */ u)

/**
 * 懒加载 FaceDetector（单例）。bundle 从 public 动态加载，不进 JS chunk ——
 * 136KB bundle + 19MB wasm/模型均为 public 静态资源。
 */
async function loadDetector({ bundlePath, wasmDir, options } = {}) {
  if (detectorPromise) return detectorPromise
  detectorPromise = (async () => {
    const mod = await nativeImport(bundlePath)
    const vision = await mod.FilesetResolver.forVisionTasks(wasmDir)
    // GPU 在部分设备/WASM 环境不可用，失败回退 CPU（结果一致，仅慢一些）
    let detector
    try {
      detector = await mod.FaceDetector.createFromOptions(vision, {
        ...options,
        baseOptions: { ...options.baseOptions, delegate: 'GPU' },
      })
    } catch {
      detector = await mod.FaceDetector.createFromOptions(vision, {
        ...options,
        baseOptions: { ...options.baseOptions, delegate: 'CPU' },
      })
    }
    return { mod, detector }
  })().catch((e) => { detectorPromise = null; throw e })
  return detectorPromise
}

/**
 * 对一段视频降采样抽帧 → 逐帧 AI 人脸检测 → 归一化检测框（含时间戳）。
 * 视频帧解码复用 mediapro.js 的 extractFrames（ffmpeg 单例），不另起解码循环。
 *
 * @param {File} file 视频文件
 * @param {object} opts { fps, maxFrames, minScore, onProgress, config }
 * @returns {Promise<Array<{t,x,y,w,h,score}>>}
 */
export async function detectFaces(file, {
  fps = 2,
  maxFrames = 60,
  minScore = 0.5,
  onProgress,
  config,
} = {}) {
  const cfg = config || faceDetectorConfig({ score: minScore })
  const { detector } = await loadDetector(cfg)
  // extractFrames 在 mediapro.js（复用 ffmpeg 单例），返回 [{ blob, name }]，无时间戳
  const { extractFrames } = await import('./mediapro.js')

  const frames = await extractFrames(file, { fps, max: maxFrames })
  // extractFrames 返回 { parts, cmd }；parts 才是帧数组（兼容旧版直接返回数组的情况）
  const list = frames?.parts || (Array.isArray(frames) ? frames : [])
  if (!list.length) return []
  if (onProgress) onProgress('extract', list.length, list.length)
  const out = []
  const stepMs = Math.round(1000 / fps)
  for (let i = 0; i < list.length; i++) {
    const f = list[i]
    const bitmap = await createImageBitmap(f.blob)
    // mediapro 抽帧按固定 fps，第 i 帧时间 = i / fps
    const timestampMs = i * stepMs
    let result
    try {
      result = detector.detectForVideo(bitmap, timestampMs)
    } finally {
      bitmap.close && bitmap.close()
    }
    const detections = result?.detections || []
    for (const d of detections) {
      const clean = sanitizeDetections([{ ...d, t: timestampMs / 1000 }], { minScore })[0]
      if (clean) out.push(clean)
    }
    if (onProgress) onProgress('detect', i + 1, list.length)
    // 让出主线程，避免长视频检测卡死 UI
    if (i % 5 === 4) await new Promise((r) => setTimeout(r, 0))
  }
  return out
}

/** 释放检测器（切工具/释放内存时调用） */
export function releaseDetector() {
  detectorPromise = null
}
