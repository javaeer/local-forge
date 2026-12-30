<script setup>
// 独立路由：图片工坊 resize 模式的专属入口（SEO 独立 URL + 首页卡片），实现复用 ImageConvert。
import ImageConvert from './ImageConvert.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('nav.imgResize') }}</h1>
  <p class="page-sub">{{ T('home.d.imgResize') }}</p>
  <ImageConvert locked-mode="resize" />
</template>
