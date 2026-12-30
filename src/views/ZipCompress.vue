<script setup>
// 独立路由：压缩为 ZIP（独立 URL + 独立首页卡片；实现复用 ZipCompress）。
import ZipCompress from './parts/ZipCompress.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.zipCompress') }}</h1>
  <p class="page-sub">{{ T('home.d.zipCompress') }}</p>
  <ZipCompress locked />
</template>
