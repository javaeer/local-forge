<script setup>
// 独立路由：提取 Office 内嵌图片（独立 URL + 独立首页卡片；实现复用 OfficeMedia）。
import OfficeMedia from './parts/OfficeMedia.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.officeMedia') }}</h1>
  <p class="page-sub">{{ T('home.d.officeMedia') }}</p>
  <OfficeMedia locked />
</template>
