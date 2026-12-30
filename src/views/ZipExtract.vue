<script setup>
// 独立路由：解压 ZIP（独立 URL + 独立首页卡片；实现复用 ZipExtract）。
import ZipExtract from './parts/ZipExtract.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.zipExtract') }}</h1>
  <p class="page-sub">{{ T('home.d.zipExtract') }}</p>
  <ZipExtract locked />
</template>
