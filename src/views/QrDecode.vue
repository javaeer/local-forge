<script setup>
// 独立路由：识别二维码（独立 URL + 独立首页卡片；实现复用 QrCode）。
import QrCode from './QrCode.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.qrDecode') }}</h1>
  <p class="page-sub">{{ T('home.d.qrDecode') }}</p>
  <QrCode locked-mode="decode" />
</template>
