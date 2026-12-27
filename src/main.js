import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { bootstrapTheme } from './lib/theme.js'
import { initCorePreference } from './lib/media.js'
import { setRunner, installDispatcher } from './lib/task-dispatcher.js'
import { run as taskRun } from './lib/task-runner.js'
import { removeSeoShell } from './lib/seo.js'
import { pushToast } from './lib/toast.js'
import { safeHtmlDirective } from './lib/safehtml.js'
import { t } from './lib/i18n.js'
import 'bootstrap-icons/font/bootstrap-icons.css'
import './styles/main.css'

// 在挂载前设置主题，避免浅色主题下的白屏闪烁
bootstrapTheme()

// 内核策略（URL 参数 ?lf-core=cdn|local|st 或 localStorage 持久化）。
// 用免费主机（单文件上限）部署时可设 cdn，让多线程内核走 CDN，不占主机空间。
initCorePreference()

// 后台任务中心：注入真实执行器并启动并发调度（跨引擎并行 / 同引擎串行）。
setRunner(taskRun)
installDispatcher()

const app = createApp(App)
// 富文本安全渲染：所有 v-html 统一替换为 v-safe-html（白名单净化）
app.directive('safe-html', safeHtmlDirective)
// 全局错误边界：任一视图或重型内核初始化崩溃时，不白屏、给出可理解的降级提示与刷新重试入口
app.config.errorHandler = (err, _instance, info) => {
  console.error('[LocalForge] unhandled view error:', err, info)
  pushToast('err', t('app.fatal'), { ttl: 8000 })
}
app.use(router).mount('#app')
window.addEventListener('unhandledrejection', (ev) => {
  console.error('[LocalForge] unhandled rejection:', ev.reason)
  pushToast('err', t('app.fatal'), { ttl: 8000 })
})

// 构建期写入的静态 SEO 外壳（供无 JS 爬虫读取）在 Vue 挂载后移除，避免重复内容
removeSeoShell()

// PWA：注册 Service Worker。https 与 localhost/127.0.0.1 均为安全上下文，可注册；
// 其余（如 file:// 或 http 内网 IP）自动跳过，不影响使用。
// 注：原为 index.html 内联脚本，为满足 CSP（script-src 'self' 禁止内联）迁入模块入口。
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* 注册失败不阻断使用 */ })
  })
}
