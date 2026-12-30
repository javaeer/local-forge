<script setup>
// 独立路由：音视频转换（独立 URL + 独立首页卡片；实现复用 MediaConvert）。
import MediaConvert from './parts/MediaConvert.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.mediaConvert') }}</h1>
  <p class="page-sub">{{ T('home.d.mediaConvert') }}</p>
  <MediaConvert locked preset="convert" />
</template>
