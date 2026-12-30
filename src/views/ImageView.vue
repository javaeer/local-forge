<script setup>
// 独立路由：查看图片（独立 URL + 独立首页卡片；实现复用 ImageConvert）。
import ImageConvert from './ImageConvert.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.imgView') }}</h1>
  <p class="page-sub">{{ T('home.d.imgView') }}</p>
  <ImageConvert locked-mode="view" />
</template>
