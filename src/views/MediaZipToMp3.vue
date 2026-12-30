<script setup>
// 独立路由：ZIP → MP3/MP4（独立 URL + 独立首页卡片；实现复用 MediaConvert）。
import MediaConvert from './parts/MediaConvert.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.mediaFromZip') }}</h1>
  <p class="page-sub">{{ T('home.d.mediaFromZip') }}</p>
  <MediaConvert locked preset="zip" />
</template>
