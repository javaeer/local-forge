// 富文本安全渲染：白名单标签/属性净化 + v-safe-html 指令。
// 用于替换散落全仓的 v-html：i18n 文案虽由本仓维护，但一旦词条来自外部字典/用户导入，
// v-html 可直接注入 <img onerror> / javascript: 链接；这里统一只放行展示型标签。
const ALLOWED_TAGS = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt',
  'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'ins', 'kbd', 'li',
  'mark', 'ol', 'p', 'pre', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'summary', 'sup',
  'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul', 'var',
  // 只读演示控件（CSS 参考页的样式预览需要，不含任何事件属性）
  'label', 'input',
])
const ALLOWED_ATTRS = new Set(['class', 'href', 'target', 'rel', 'title', 'lang', 'dir', 'colspan', 'rowspan', 'start', 'type', 'style', 'checked', 'placeholder', 'disabled', 'readonly', 'value', 'for', 'wrap', 'rows', 'cols'])
const BOOLEAN_ATTRS = new Set(['checked', 'disabled', 'readonly'])
const DROP_BLOCKS = /<(script|style|iframe|object|embed|noscript|template|svg|math)\b[\s\S]*?<\/\1\s*>/gi
const DROP_SINGLE = /<(script|style|iframe|object|embed|noscript|template|svg|math)\b[^>]*\/?>/gi
const SAFE_HREF = /^(https?:|mailto:|tel:|#|\/(?!\/)|\.{0,2}\/)/i
const BAD_STYLE = /url\s*\(|expression\s*\(|javascript:|behavior\s*:|-moz-binding/i

function escapeAttr(v) {
  return String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function filterAttrs(raw) {
  const out = []
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let m
  while ((m = re.exec(raw || ''))) {
    const name = m[1].toLowerCase()
    if (!ALLOWED_ATTRS.has(name)) continue
    const hasVal = m[2] !== undefined || m[3] !== undefined || m[4] !== undefined
    const val = m[2] ?? m[3] ?? m[4] ?? ''
    if (!hasVal) {
      if (BOOLEAN_ATTRS.has(name)) out.push(name)
      continue
    }
    if (name === 'href') {
      const href = val.trim()
      if (!href || !SAFE_HREF.test(href)) continue
      out.push(`href="${escapeAttr(href)}"`)
      continue
    }
    if (name === 'style') {
      const kept = val
        .split(';')
        .map((d) => d.trim())
        .filter((d) => /^[a-z-]+\s*:\s*[^;]+$/i.test(d) && !BAD_STYLE.test(d))
      if (!kept.length) continue
      out.push(`style="${escapeAttr(kept.join(';'))}"`)
      continue
    }
    out.push(`${name}="${escapeAttr(val)}"`)
  }
  return out.join(' ')
}

export function sanitizeHtml(input) {
  let s = String(input == null ? '' : input)
  // 先移除危险整块（含其内容），再剥单个危险标签，最后按白名单过滤所有标签
  s = s.replace(DROP_BLOCKS, '')
  s = s.replace(DROP_SINGLE, '')
  s = s.replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g, (_m, name, rest) => {
    const tag = String(name).toLowerCase()
    if (!ALLOWED_TAGS.has(tag)) return ''
    if (_m.startsWith('</')) return `</${tag}>`
    const attrs = filterAttrs(rest || '')
    return `<${tag}${attrs ? ' ' + attrs : ''}>`
  })
  return s
}

export const safeHtmlDirective = {
  mounted(el, binding) {
    el.innerHTML = sanitizeHtml(binding.value)
  },
  updated(el, binding) {
    if (binding.value !== binding.oldValue) el.innerHTML = sanitizeHtml(binding.value)
  },
}
