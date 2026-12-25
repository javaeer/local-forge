<script setup>
import { RouterLink } from 'vue-router'
</script>

<template>
  <div class="terms">
    <h1 class="page-title">服务条款</h1>
    <p class="page-sub">Last updated: 2026-12-25</p>

    <div class="panel">
      <h3 style="margin-top: 0"><i class="bi bi-info-circle"></i> 1. 服务说明</h3>
      <p>
        LocalForge 是一款在浏览器中本地运行的文件处理工具。本仓库为开源版本，以 MIT 许可发布、可自由使用；
        所有文件处理均在你的设备本地完成，
        <b>我们不接受、也不存储你的文件或文件内容</b>。
      </p>
    </div>

    <div class="panel">
      <h3 style="margin-top: 0"><i class="bi bi-code-slash"></i> 2. 开源许可</h3>
      <p>
        本软件源码以 <b>MIT License</b> 发布于项目仓库，你可自由使用、复制、修改、合并、发布、分发、再许可与销售，
        但须在副本或重要部分中保留版权声明与许可声明。软件按原样提供，作者不对使用后果作担保。
      </p>
    </div>

    <div class="panel">
      <h3 style="margin-top: 0"><i class="bi bi-boxes"></i> 3. 第三方组件</h3>
      <p>
        本项目集成了 zip.js、libarchive.js、@ffmpeg/ffmpeg、pdf-lib 等开源组件与离线内核，它们各自遵循其原始许可；
        离线内核与数据包仅在你主动点击下载时缓存到浏览器本地，可随时清空。
      </p>
    </div>

    <div class="panel">
      <h3 style="margin-top: 0"><i class="bi bi-shield-exclamation"></i> 4. 免责声明</h3>
      <p>
        本软件按"现状"提供，不作任何明示或默示担保。文件处理结果请自行核对；对于因使用本软件造成的数据丢失、
        文件损坏或其他损失，我们在法律允许的最大范围内不承担责任。"本地处理"意味着数据不离开你的设备，
        但设备的物理安全、备份与访问权限由用户自行负责。
      </p>
    </div>

    <div class="panel">
      <h3 style="margin-top: 0"><i class="bi bi-shield-lock"></i> 5. 隐私与数据</h3>
      <p>
        本开源版不设账号体系、不加载广告脚本、不做遥测，也不收集你的文件或文件内容；
        详细信息见 <RouterLink to="/privacy">隐私政策</RouterLink>。
      </p>
    </div>

    <div class="panel">
      <h3 style="margin-top: 0"><i class="bi bi-envelope"></i> 6. 联系与变更</h3>
      <p>
        条款相关问题与技术支持，请联系 <a href="mailto:service@yunlou.net.cn">service@yunlou.net.cn</a>，
        或提交至 <a href="https://github.com/javaeer/local-forge/issues" target="_blank" rel="noopener">GitHub Issues</a>。
        我们可能不时更新本条款，重大变更将在本页公示并更新顶部的日期。
      </p>
    </div>

    <div class="row">
      <RouterLink to="/" class="btn"><i class="bi bi-arrow-left"></i> 返回首页</RouterLink>
      <RouterLink to="/privacy" class="btn">隐私政策</RouterLink>
    </div>
  </div>
</template>

<style scoped>
.terms { max-width: 820px; margin: 0 auto; padding: 8px 4px 40px; }
.page-title { font-size: 28px; margin: 12px 0 4px; }
.page-sub { color: var(--muted); margin: 0 0 20px; font-size: 14px; }
.panel { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 16px 20px; margin: 14px 0; }
.panel h3 { font-size: 16px; margin-bottom: 8px; }
.panel p { color: var(--muted); line-height: 1.8; margin: 0; font-size: 14px; }
.row { display: flex; gap: 12px; margin-top: 20px; flex-wrap: wrap; }
a { color: var(--accent); }
</style>
