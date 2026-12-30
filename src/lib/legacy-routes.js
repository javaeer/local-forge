// 旧 URL → 独立工序路由映射（单一事实来源：SPA 重定向、静态页 meta refresh、history/resume 规范化共用）。
// 2026-12-31：全部 72 张工序卡各自拥有独立静态路由，旧工作区入口与 query 变体（?ws= / ?tab= / ?mode=）
// 统一在这里收敛到对应的独立路由，不丢其余 query 参数。
export const LEGACY_PATH_REDIRECTS = {
  '/archive': '/zip-compress',
  '/pdf': '/pdf-compress',
  '/media': '/media-convert',
  '/unlock': '/password-recovery',
  '/meter': '/poem-meter',
  '/grammar': '/grammar-en',
  '/office': '/office-clean',
  '/repair': '/archive-repair',
  '/pdf-tools': '/pdf-compress',
  '/pdf-pro': '/pdf-img2pdf',
  '/media-pro': '/video-gif',
  '/grammar-workbench': '/grammar-en',
  '/zh-grammar-workbench': '/grammar-zh',
  '/classical-chinese-workbench': '/grammar-classical',
}

// 旧 query 变体 → 独立路由（返回目标 path，未命中返回 null）。
export function legacyQueryTarget(path, query) {
  const q = query || {}
  if (path === '/archive') {
    if (q.ws === 'compress') {
      if (q.split) return '/zip-split'
      if (q.password) return '/zip-password'
      return '/zip-compress'
    }
    if (q.ws === 'extract') return '/zip-extract'
    if (q.ws === 'repair') return '/archive-repair'
    if (q.ws === 'convert' || q.mode) {
      if (q.mode === 'merge') return '/archive-merge'
      if (q.mode === 'create') return q.fmt === 'tar.gz' ? '/archive-create-targz' : '/archive-create-tar'
      if (q.mode === 'extract') return '/archive-extract'
      return '/archive-to-zip'
    }
    return '/zip-compress'
  }
  if (path === '/pdf') {
    if (q.ws === 'pro' || q.tab) {
      const map = { img2pdf: '/pdf-img2pdf', pdf2img: '/pdf-to-img', stamp: '/pdf-stamp', organize: '/pdf-organize', sign: '/pdf-sign', redact: '/pdf-redact', impose: '/pdf-impose' }
      return map[q.tab] || '/pdf-img2pdf'
    }
    const map = { compress: '/pdf-compress', preview: '/pdf-preview', merge: '/pdf-merge', split: '/pdf-split', extract: '/pdf-extract', privacy: '/pdf-clean-meta', encrypt: '/pdf-encrypt' }
    return map[q.mode] || '/pdf-compress'
  }
  if (path === '/media') {
    if (q.ws === 'pro' || q.tab) {
      const map = { gif: '/video-gif', audio: '/audio-extract', frames: '/video-frames', clip: '/video-clip' }
      return map[q.tab] || '/video-gif'
    }
    const map = { convert: '/media-convert', compress: '/media-compress', zip: '/media-zip-to-mp3' }
    return map[q.mode] || '/media-convert'
  }
  if (path === '/unlock') return q.ws === 'unlock' ? '/doc-unlock' : '/password-recovery'
  if (path === '/meter') return q.ws === 'ci' ? '/ci-meter' : '/poem-meter'
  if (path === '/grammar') {
    const map = { en: '/grammar-en', zh: '/grammar-zh', classical: '/grammar-classical' }
    return map[q.ws] || '/grammar-en'
  }
  if (path === '/office') {
    if (q.ws === 'table') return '/office-table'
    if (q.ws === 'slim') return '/office-slim'
    return q.ws === 'media' ? '/office-media' : '/office-clean'
  }
  if (path === '/qr-code') {
    if (q.tab === 'decode') return '/qr-decode'
    if (q.tab === 'batch') return '/qr-batch'
    return null
  }
  if (path === '/ocr') return q.tab === 'pdf' ? '/ocr-pdf' : null
  if (path === '/hash') return q.tab === 'dup' ? '/dup-files' : null
  if (path === '/image-convert') {
    const map = { crop: '/image-crop', watermark: '/image-watermark', resize: '/image-resize', idphoto: '/image-idphoto', compress: '/image-compress', view: '/image-view' }
    return map[q.mode] || null
  }
  return null
}

export function normalizeRoute(path) {
  const raw = path || ''
  const [p, qs] = raw.split('?')
  const query = {}
  if (qs) for (const kv of qs.split('&')) {
    const [k, v] = kv.split('=')
    if (k) query[decodeURIComponent(k)] = decodeURIComponent(v || '')
  }
  const hit = legacyQueryTarget(p, query) || LEGACY_PATH_REDIRECTS[p]
  if (!hit) return p || ''
  const rest = Object.entries(query).filter(([k]) => !['ws', 'tab', 'mode', 'fmt', 'to', 'split', 'password'].includes(k))
    .map(([k, v]) => `${k}=${v}`)
  return hit + (rest.length ? '?' + rest.join('&') : '')
}

export function normalizeBasePath(path) {
  const p = (path || '').split('?')[0].split('#')[0]
  return (legacyQueryTarget(p, {}) || LEGACY_PATH_REDIRECTS[p] || p)
}
