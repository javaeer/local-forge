// 后台任务中心 · 执行适配层（阶段二 B-3）。
//
// 把统一的 task 映射到现有引擎调用，尽量复用，不重写内核。
// 第一批接入三类（施工图 B-5）：
//   image-compress / image-convert —— compressImage（engine: image）
//   pdf-compress                   —— compressPdf  （engine: pdf）
//   zip-pack                       —— createZip    （engine: zip）
// hooks: { onProgress(0..1), shouldCancel() }
import { compressImage } from './image.js'
import { compressPdf } from './pdf.js'
import { createZipVolumes } from './archive.js'

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/avif': 'avif' }

// tool → engine 映射：调度器据此做同引擎互斥。
export const ENGINE_OF = {
  'image-compress': 'image',
  'image-convert': 'image',
  'pdf-compress': 'pdf',
  'zip-pack': 'zip',
}

function baseName(name) {
  return String(name || 'file').replace(/\.[^.]+$/, '') || 'file'
}

export async function run(task, hooks = {}) {
  const { tool, files, params = {} } = task
  const report = (r) => hooks.onProgress && hooks.onProgress(r)
  const cancelled = () => hooks.shouldCancel && hooks.shouldCancel()

  if (tool === 'image-compress' || tool === 'image-convert') {
    const outMime = params.outMime || 'image/png'
    const ext = EXT[outMime] || 'png'
    const results = []
    for (let i = 0; i < files.length; i++) {
      if (cancelled()) break
      const f = files[i]
      const blob = await compressImage(f, {
        outMime,
        quality: params.quality ?? 0.8,
        losslessPng: params.losslessPng ?? false,
      })
      results.push({ name: baseName(f.name) + '.' + ext, blob })
      report(files.length > 1 ? (i + 1) / files.length : 1)
    }
    // 单文件回传 result，多文件回传 results，任务中心 UI 分别处理。
    return files.length === 1 ? { result: results[0] || null } : { results }
  }

  if (tool === 'pdf-compress') {
    const f = files[0]
    if (cancelled()) return { result: null }
    const { blob, name } = await compressPdf(f, { quality: params.quality ?? 0.7 })
    report(1)
    return { result: { name: name || baseName(f.name) + '-min.pdf', blob } }
  }

  if (tool === 'zip-pack') {
    if (cancelled()) return { result: null }
    const volumes = await createZipVolumes(files, {
      password: params.password || '',
      level: params.level ?? 6,
      volumeSize: params.splitSize ? params.splitSize * 1024 * 1024 : 0,
      outputName: params.outputName || 'archive.zip',
      onprogress: (p) => report(p / 100),
    })
    report(1)
    return volumes.length === 1 ? { result: volumes[0] } : { results: volumes }
  }

  throw new Error('未知任务类型：' + tool)
}
