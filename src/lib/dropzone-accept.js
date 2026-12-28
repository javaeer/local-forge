// DropZone 的类型/数量校验纯函数（可单测）。
export function matchesAccept(file, accept) {
  const spec = String(accept || '').trim()
  if (!spec) return true
  const name = String(file?.name || '').toLowerCase()
  const type = String(file?.type || '').toLowerCase()
  const tokens = spec.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  return tokens.some((tok) => {
    if (tok.startsWith('.')) return name.endsWith(tok)
    if (tok === 'image/*') return type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/.test(name)
    if (tok.endsWith('/*')) return type.startsWith(tok.slice(0, -1))
    return type === tok
  })
}

export function filterByAccept(files, accept) {
  const list = Array.from(files || [])
  if (!String(accept || '').trim()) return { accepted: list, rejected: [] }
  const accepted = []
  const rejected = []
  for (const f of list) (matchesAccept(f, accept) ? accepted : rejected).push(f)
  return { accepted, rejected }
}
