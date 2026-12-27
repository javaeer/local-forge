// 骨架 B 移动端分段切换：把当前 pane 同步到 .content.sk-B 的 data-pane，供全局 CSS 控制显隐。
// 只暴露页面真实存在的分栏，避免出现「点了是空白」的死 Tab；卸载时必须复位，防止跨路由泄漏。
import { ref, watch, onMounted, onUnmounted } from 'vue'

export function usePane(initial = 'edit', panes = ['edit', 'preview']) {
  const list = panes.filter(Boolean)
  const pane = ref(list.includes(initial) ? initial : list[0] || 'edit')

  function target() { return document.querySelector('.content.sk-B') }
  function sync() {
    const el = target()
    if (el) el.dataset.pane = pane.value
  }
  function reset() {
    const el = target()
    if (el && el.dataset.pane) delete el.dataset.pane
  }
  watch(pane, sync)
  onMounted(sync)
  onUnmounted(reset)

  return {
    pane,
    panes: list,
    hasPane: (id) => list.includes(id),
    sync,
    setPane: (v) => { if (list.includes(v)) { pane.value = v; sync() } },
  }
}
