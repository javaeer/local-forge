// 证件照尺寸预设（纯模块：零依赖，Node 可直接单测）。
//
// 范围边界（施工图 §5 C2）：只做「尺寸预设 + 手动框选裁剪」，不做人脸检测 / 自动居中 / 换底色。
// 预设给出常用证件照毫米尺寸与 300 DPI 下的精确像素；裁切比例由毫米尺寸约分得到。
export const IDPHOTO_DPI = 300

export const IDPHOTO_PRESETS = [
  { id: 'one', mm: [25, 35], px: [295, 413], key: 'idPhotoNameOne' },
  { id: 'one-big', mm: [33, 48], px: [390, 567], key: 'idPhotoNameOneBig' },
  { id: 'two-small', mm: [35, 45], px: [413, 531], key: 'idPhotoNameTwoSmall' },
  { id: 'two', mm: [35, 49], px: [413, 579], key: 'idPhotoNameTwo' },
  { id: 'two-big', mm: [35, 53], px: [413, 626], key: 'idPhotoNameTwoBig' },
  { id: 'us-visa', mm: [50.8, 50.8], px: [600, 600], key: 'idPhotoNameUsVisa' },
]

/** 毫米 → 像素（四舍五入） */
export function mmToPx(mm, dpi = IDPHOTO_DPI) {
  return Math.round((Number(mm) * dpi) / 25.4)
}

function gcd(a, b) {
  let x = Math.abs(Math.round(a))
  let y = Math.abs(Math.round(b))
  while (y) { const t = x % y; x = y; y = t }
  return x || 1
}

/** 预设的裁剪比例字符串（'5:7' 等），可直接交给 crop.js 的 parseRatio / CropBox */
export function idPhotoRatio(preset) {
  const p = typeof preset === 'string' ? getIdPhotoPreset(preset) : preset
  const w10 = Math.round(p.mm[0] * 10)
  const h10 = Math.round(p.mm[1] * 10)
  const g = gcd(w10, h10)
  return `${Math.round(w10 / g)}:${Math.round(h10 / g)}`
}

export function getIdPhotoPreset(id) {
  const p = IDPHOTO_PRESETS.find((x) => x.id === id)
  if (!p) throw new Error('未知证件照预设：' + id)
  return p
}

/** 目标像素（返回新数组，避免外部改到预设常量） */
export function idPhotoPixels(preset) {
  const p = typeof preset === 'string' ? getIdPhotoPreset(preset) : preset
  return [p.px[0], p.px[1]]
}
