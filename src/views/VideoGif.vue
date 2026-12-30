<script setup>
// 独立路由：视频转 GIF（独立 URL + 独立首页卡片；实现复用 MediaPro）。
import MediaPro from './parts/MediaPro.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.videoGif') }}</h1>
  <p class="page-sub">{{ T('home.d.videoGif') }}</p>
  <MediaPro locked preset="gif" />
</template>
