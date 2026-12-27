// 骨架 B 移动端分段切换：把当前 pane 同步到 .content.sk-B 的 data-pane，供全局 CSS 控制显隐。
import { ref, watch, onMounted } from 'vue'

export function usePane(initial = 'edit') {
  const pane = ref(initial)
  const sync = () => {
    const el = document.querySelector('.content.sk-B')
    if (el) el.dataset.pane = pane.value
  }
  watch(pane, sync)
  onMounted(sync)
  return { pane, sync, setPane: (v) => { pane.value = v; sync() } }
}
