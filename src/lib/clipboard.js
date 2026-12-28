// 统一文本复制：优先用异步 Clipboard API，失败时降级到 execCommand。
// opts.toast=true 时统一提示成功/失败（阅读器与主流工具使用）。
import { pushToast } from './toast.js'
import { T } from './i18n.dev.js'

export async function copyText(text, opts = {}) {
  let ok = false
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text)
      ok = true
    } catch {
      // 继续走降级
    }
  }
  if (!ok) {
    try {
      const ta = document.createElement('textarea')
      ta.value = String(text ?? '')
      ta.setAttribute('readonly', '')
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
      document.body.appendChild(ta)
      ta.focus()
      ta.select()
      ta.setSelectionRange(0, ta.value.length)
      try {
        ok = document.execCommand('copy')
      } catch {
        ok = false
      }
      ta.remove()
    } catch {
      ok = false
    }
  }
  if (opts.toast) {
    if (ok) pushToast('ok', opts.okText || T('ui.common.copied'))
    else pushToast('err', opts.failText || T('ui.common.copyFail'))
  }
  return ok
}

export async function copyWithToast(text, okText) {
  return copyText(text, { toast: true, okText })
}
