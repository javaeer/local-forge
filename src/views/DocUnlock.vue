<script setup>
// 独立路由：文档解锁（独立 URL + 独立首页卡片；实现复用 DocUnlock）。
import DocUnlock from './parts/DocUnlock.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.docUnlock') }}</h1>
  <p class="page-sub">{{ T('home.d.docUnlock') }}</p>
  <DocUnlock locked />
</template>
