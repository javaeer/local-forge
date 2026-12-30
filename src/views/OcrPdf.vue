<script setup>
// 独立路由：扫描版 PDF 识别（独立 URL + 独立首页卡片；实现复用 OcrTool）。
import OcrTool from './OcrTool.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.ocrPdf') }}</h1>
  <p class="page-sub">{{ T('home.d.ocrPdf') }}</p>
  <OcrTool locked-mode="pdf" />
</template>
