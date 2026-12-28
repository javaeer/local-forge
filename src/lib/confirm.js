// 应用内确认弹窗（替代 window.confirm）：单例 Promise，由 ConfirmHost 渲染。
import { reactive } from 'vue'

export const confirmState = reactive({
  open: false, title: '', body: '', okText: '', cancelText: '', danger: false,
  resolve: null,
})

export function askConfirm(opts = {}) {
  return new Promise((resolve) => {
    if (confirmState.resolve) confirmState.resolve(false)
    Object.assign(confirmState, {
      open: true,
      title: opts.title || '',
      body: opts.body || '',
      okText: opts.okText || '',
      cancelText: opts.cancelText || '',
      danger: !!opts.danger,
      resolve,
    })
  })
}

export function settleConfirm(ok) {
  const r = confirmState.resolve
  confirmState.resolve = null
  confirmState.open = false
  if (r) r(!!ok)
}
