// 切片三：旧重叠路由 → 高内聚工作区面板（保留一个发布周期后移除）。
// 单一事实来源：SPA 重定向、静态页 meta refresh、history/resume 规范化共用。
export const LEGACY_REDIRECTS = {
  '/zip-compress': ['/archive', 'compress'],
  '/zip-extract': ['/archive', 'extract'],
  '/repair': ['/archive', 'repair'],
  '/pdf-tools': ['/pdf', 'tools'],
  '/pdf-pro': ['/pdf', 'pro'],
  '/media-convert': ['/media', 'convert'],
  '/media-pro': ['/media', 'pro'],
  '/password-recovery': ['/unlock', 'recovery'],
  '/doc-unlock': ['/unlock', 'unlock'],
  '/poem-meter': ['/meter', 'poem'],
  '/ci-meter': ['/meter', 'ci'],
  '/grammar-workbench': ['/grammar', 'en'],
  '/zh-grammar-workbench': ['/grammar', 'zh'],
  '/classical-chinese-workbench': ['/grammar', 'classical'],
}

// 工作区页签 / 组件模式升格为独立路由（2026-12-30 B 方案）后的旧 query 兼容：
// /office?ws=slim → /office-slim；/pdf?ws=pro&tab=sign → /pdf-sign；
// /image-convert?mode=crop → /image-crop（exif 模式仍留在 /image-convert，未升格）。
export const LEGACY_QUERY_REDIRECTS = {
  '/office': { key: 'ws', map: { slim: '/office-slim', table: '/office-table' } },
  '/pdf': { key: 'tab', map: { sign: '/pdf-sign', redact: '/pdf-redact', impose: '/pdf-impose' } },
  '/image-convert': { key: 'mode', map: { crop: '/image-crop', watermark: '/image-watermark', resize: '/image-resize', idphoto: '/image-idphoto' } },
}

export function normalizeRoute(path) {
  const [p, query] = (path || '').split('?')
  const hit = LEGACY_REDIRECTS[p]
  if (!hit) return p || ''
  return hit[0] + '?ws=' + hit[1] + (query ? '&' + query : '')
}

export function normalizeBasePath(path) {
  const p = (path || '').split('?')[0].split('#')[0]
  return LEGACY_REDIRECTS[p] ? LEGACY_REDIRECTS[p][0] : p
}
