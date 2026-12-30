<script setup>
// 独立路由：拆分 ZIP（分卷）（独立 URL + 独立首页卡片；实现复用 ZipCompress）。
import ZipCompress from './parts/ZipCompress.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.zipSplit') }}</h1>
  <p class="page-sub">{{ T('home.d.zipSplit') }}</p>
  <ZipCompress locked preset="split" />
</template>
