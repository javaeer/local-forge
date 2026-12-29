// Office 内嵌图片瘦身（浏览器层）：读 zip → 逐张重编码 JPEG → 交回 office.js 的纯 zip 替换。
// 边界（与施工图一致）：只压 .jpg/.jpeg；PNG 默认跳过（避免透明/色调损失与体积反弹）；
// WebP / EMF / WMF / TIFF 等不处理；文件名与扩展名不变（否则 document.xml / rels 引用断链）。
import { readOfficeZip, slimOfficeZip } from './office.js'
import { decodeToImageData, encodeBlob } from './image.js'

export async function slimOfficeMedia(file, { quality = 0.8 } = {}) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { entries } = readOfficeZip(bytes)
  const replacements = {}
  const skipped = []
  let savedBytes = 0

  for (const name of Object.keys(entries).sort()) {
    const m = name.match(/^(word|xl|ppt)\/media\/(.+)$/)
    if (!m) continue
    const ext = (m[2].split('.').pop() || '').toLowerCase()
    const before = entries[name]
    if (ext !== 'jpg' && ext !== 'jpeg') {
      skipped.push({ name, reason: ext === 'png' ? 'png-kept' : 'unsupported' })
      continue
    }
    try {
      const img = await decodeToImageData(new File([before], m[2], { type: 'image/jpeg' }))
      const blob = await encodeBlob(img, 'image/jpeg', quality)
      const after = new Uint8Array(await blob.arrayBuffer())
      if (after.length > 0 && after.length < before.length) {
        replacements[name] = after
        savedBytes += before.length - after.length
      } else {
        skipped.push({ name, reason: 'not-smaller' })
      }
    } catch {
      skipped.push({ name, reason: 'decode-failed' })
    }
  }

  if (!Object.keys(replacements).length) {
    return { blob: null, name: '', changed: [], skipped, savedBytes: 0 }
  }
  const res = slimOfficeZip(bytes, replacements)
  const base = file.name.replace(/\.[^.]+$/, '')
  const ext = (file.name.split('.').pop() || 'docx')
  return {
    blob: new Blob([res.bytes], { type: file.type || 'application/octet-stream' }),
    name: `${base}-slim.${ext}`,
    changed: res.changed,
    skipped: [...skipped, ...res.skipped],
    savedBytes,
  }
}
