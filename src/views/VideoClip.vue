<script setup>
// 独立路由：裁剪片段（独立 URL + 独立首页卡片；实现复用 MediaPro）。
import MediaPro from './parts/MediaPro.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.videoClip') }}</h1>
  <p class="page-sub">{{ T('home.d.videoClip') }}</p>
  <MediaPro locked preset="clip" />
</template>
