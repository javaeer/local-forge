// 预计阅读时长：中文约 420 字/分钟。
export function previewTime(chars, T) {
  const n = Number(chars) || 0
  if (n <= 0) return ''
  const mins = n / 420
  if (mins < 1) return T('reader.readingTimeShort')
  return T('reader.readingTime', { n: Math.max(1, Math.round(mins)) })
}
