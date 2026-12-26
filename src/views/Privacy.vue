<script setup>
import { RouterLink } from 'vue-router'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('ui.privacy.title') }}</h1>
  <p class="page-sub">{{ T('ui.privacy.updated') }}</p>

  <div class="panel">
    <h3 style="margin-top: 0"><i class="bi bi-shield-lock"></i> {{ T('ui.privacy.h1') }}</h3>
    <p style="color: var(--muted)">
      LocalForge 是纯前端应用，所有文件处理（压缩、解压、转换、转码、分享）均在你的浏览器本地通过
      JavaScript / WebAssembly 完成。<b style="color: var(--txt)">我们不会将你的任何文件上传到服务器，
      也不会在服务器端存储或读取你的文件。</b> 文件在内存中处理完毕后即被释放。
    </p>
  </div>

  <div class="panel">
    <h3 style="margin-top: 0"><i class="bi bi-bar-chart"></i> {{ T('ui.privacy.h2') }}</h3>
    <p style="color: var(--muted)">
      在「工具使用」过程中，我们不收集、不传输任何个人文件或文件内容。本站不要求登录，
      不设置用于追踪用户的账户体系。
    </p>
  </div>

  <div class="panel">
    <h3 style="margin-top: 0"><i class="bi bi-globe"></i> {{ T('ui.privacy.h3') }}</h3>
    <p style="color: var(--muted)">
      本开源版<b style="color: var(--txt)">不加载任何第三方广告脚本，也不设置追踪 Cookie</b>，
      不收集你的设备信息、浏览行为或地理位置。
    </p>
    <ul style="color: var(--muted); font-size: 14px; line-height: 1.9; margin: 6px 0 0">
      <li>若后续版本引入第三方服务（如广告或统计），将在实际接入前于本页更新具体合作伙伴、数据用途与退出方式。</li>
      <li>你可在浏览器设置中随时清除本站的本地存储与缓存数据。</li>
    </ul>
  </div>

  <div class="panel">
    <h3 style="margin-top: 0"><i class="bi bi-cookie"></i> {{ T('ui.privacy.h4') }}</h3>
    <p style="color: var(--muted)">
      本站不使用 Cookie 追踪；仅使用浏览器本地存储（localStorage）保存你的界面偏好（如主题、语言）与离线内核缓存。
      这些数据仅存于你的设备，不上传。
    </p>
  </div>

  <div class="panel">
    <h3 style="margin-top: 0"><i class="bi bi-bag-check"></i> 本开源版不涉及支付</h3>
    <p style="color: var(--muted)">
      本仓库为开源版本，不包含任何支付、账号或授权校验逻辑，也不收集支付信息；
      所有功能在本机直接使用。若你访问的是提供增值服务的正式站点，其支付与隐私条款以该站点页面为准。
    </p>
  </div>

  <div class="panel">
    <h3 style="margin-top: 0"><i class="bi bi-people"></i> {{ T('ui.privacy.h5') }}</h3>
    <p style="color: var(--muted)">
      本站不面向 13 岁以下儿童收集个人信息。如你发现儿童向我们提供了个人信息，
      请通过下方方式联系，我们将尽快删除。
    </p>
  </div>

  <div class="panel">
    <h3 style="margin-top: 0"><i class="bi bi-envelope"></i> {{ T('ui.privacy.h6') }}</h3>
    <p style="color: var(--muted)">
      隐私相关问题可邮件联系 <a href="mailto:service@yunlou.net.cn">service@yunlou.net.cn</a>，
      或提交至 <a href="https://github.com/javaeer/local-forge/issues" target="_blank" rel="noopener">GitHub Issues</a>。
      本协议可能不时更新，重大变更将在此公示。
    </p>
  </div>

  <div class="row">
    <RouterLink to="/" class="btn"><i class="bi bi-arrow-left"></i> {{ T('ui.privacy.back') }}</RouterLink>
    <RouterLink to="/about" class="btn">{{ T('ui.privacy.about') }}</RouterLink>
  </div>
</template>
