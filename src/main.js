import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { bootstrapTheme } from './lib/theme.js'
import { initCorePreference } from './lib/media.js'
import { setRunner, installDispatcher } from './lib/task-dispatcher.js'
import { run as taskRun } from './lib/task-runner.js'
import { removeSeoShell } from './lib/seo.js'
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

createApp(App).use(router).mount('#app')

// 构建期写入的静态 SEO 外壳（供无 JS 爬虫读取）在 Vue 挂载后移除，避免重复内容
removeSeoShell()
