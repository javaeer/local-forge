<script setup>
// 独立路由：加密 PDF（AES-256）（独立 URL + 独立首页卡片；实现复用 PdfTools）。
import PdfTools from './parts/PdfTools.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.pdfEncrypt') }}</h1>
  <p class="page-sub">{{ T('home.d.pdfEncrypt') }}</p>
  <PdfTools locked preset="encrypt" />
</template>
