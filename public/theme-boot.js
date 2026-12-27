// 首帧前同步主题（必须在样式与脚本加载前同步执行）：
// 之前主题要等 main.js 执行才写 data-theme，冷启动/PWA 启动会先按默认暗色画一帧再切浅色，
// 表现为「黑色一闪而过」。这里与 theme.js 同一套取值规则，提前到 <head> 内。
// 注：为满足 CSP（script-src 'self'，禁止内联可执行脚本），本段从 index.html 外置为静态文件。
(function () {
  var t = null
  try { t = localStorage.getItem('lf-theme') } catch (e) { /* ignore */ }
  if (!t) {
    t = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  }
  document.documentElement.setAttribute('data-theme', t)
  document.documentElement.className += ' has-js'
})()
