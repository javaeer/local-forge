<script setup>
// 独立路由：图片转 PDF（独立 URL + 独立首页卡片；实现复用 PdfPro）。
import PdfPro from './parts/PdfPro.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.img2pdf') }}</h1>
  <p class="page-sub">{{ T('home.d.img2pdf') }}</p>
  <PdfPro locked preset="img2pdf" />
</template>
