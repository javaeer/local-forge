<script setup>
// 独立路由：合并 PDF（独立 URL + 独立首页卡片；实现复用 PdfTools）。
import PdfTools from './parts/PdfTools.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.pdfMerge') }}</h1>
  <p class="page-sub">{{ T('home.d.pdfMerge') }}</p>
  <PdfTools locked preset="merge" />
</template>
