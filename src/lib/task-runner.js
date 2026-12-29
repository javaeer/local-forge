// 后台任务中心 · 执行适配层（阶段二 B-3 / 复核扩展）。
//
// 统一复用 batch.js 的 OPS 注册表：批处理队列与任务中心共用同一套内核与参数，
// 不再为「图片压缩」「PDF 压缩」各维护一份映射（旧实现只接了三类工具、且与 OPS 漂移）。
// 特殊项：zip-pack 需要支持分卷（OPS 的 zip-pack 是单文件打包），单独走 createZipVolumes。
// hooks: { onProgress(0..1), shouldCancel() }
import { OPS } from './batch.js'
import { createZipVolumes } from './archive.js'

// tool → engine 映射：调度器据此做同引擎互斥。
export const ENGINE_OF = {
  'image-compress': 'image',
  'image-convert': 'image',
  'image-resize': 'image',
  'image-watermark': 'image',
  'image-crop': 'image',
  'exif-clean': 'exif',
  'pdf-compress': 'pdf',
  'pdf-to-images': 'pdf',
  'pdf-clean': 'pdf',
  'pdf-encrypt': 'pdf',
  'image-compress-target': 'image',
  'zip-pack': 'zip',
}

export function engineOf(tool) {
  return ENGINE_OF[tool] || 'misc'
}

export function runnerTools() {
  return Object.keys(ENGINE_OF)
}

function baseName(name) {
  return String(name || 'file').replace(/\.[^.]+$/, '') || 'file'
}

export async function run(task, hooks = {}) {
  const { tool, files, params = {} } = task
  const report = (r) => {
    if (!hooks.onProgress) return
    const v = Number(r)
    hooks.onProgress(Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0)
  }
  const cancelled = () => hooks.shouldCancel && hooks.shouldCancel()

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

  const op = OPS[tool]
  if (!op) throw new Error('未知任务类型：' + tool)
  const opts = { ...(op.defaults || {}), ...params }
  const results = []
  for (let i = 0; i < files.length; i++) {
    if (cancelled()) break
    const f = files[i]
    report(files.length > 1 ? i / files.length : 0)
    const out = await op.run(f, opts, {
      onProgress: (p) => {
        const frac = Number(p) || 0
        report(files.length > 1 ? (i + frac) / files.length : frac)
      },
      onIssue: () => {},
    })
    if (cancelled()) break
    results.push({ name: out.name || baseName(f.name), blob: out.blob, ok: true, src: f.name })
    report(files.length > 1 ? (i + 1) / files.length : 1)
  }
  return files.length === 1 ? { result: results[0] || null } : { results }
}
