// 证件照导出（浏览器层）：把裁剪结果采样到预设精确像素并编码。
// 内核裁剪/采样复用 crop.js 的 cropImageData（面积平均 + 白底合成，不依赖 Canvas 采样）；
// 这里只负责把像素写进 canvas 再编码成 Blob，因此纯逻辑单测在 idphoto.test.mjs，编码由 e2e 覆盖。
import { cropImageData } from './crop.js'

export async function encodeIdPhoto(imageData, rect, preset, { quality = 0.92, outMime = 'image/jpeg' } = {}) {
  const [tw, th] = preset.px
  const out = cropImageData(imageData, rect, { w: tw, h: th }, { background: [255, 255, 255] })
  const canvas = document.createElement('canvas')
  canvas.width = tw
  canvas.height = th
  const ctx = canvas.getContext('2d')
  const tmp = new ImageData(new Uint8ClampedArray(out.data), out.width, out.height)
  ctx.putImageData(tmp, 0, 0)
  const blob = await new Promise((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('证件照编码失败'))), outMime, quality),
  )
  return { blob, width: tw, height: th }
}
