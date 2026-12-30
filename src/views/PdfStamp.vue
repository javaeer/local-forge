<script setup>
// 独立路由：PDF 加中文水印（独立 URL + 独立首页卡片；实现复用 PdfPro）。
import PdfPro from './parts/PdfPro.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.pdfStamp') }}</h1>
  <p class="page-sub">{{ T('home.d.pdfStamp') }}</p>
  <PdfPro locked preset="stamp" />
</template>
