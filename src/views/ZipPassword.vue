<script setup>
// 独立路由：密码保护 ZIP（独立 URL + 独立首页卡片；实现复用 ZipCompress）。
import ZipCompress from './parts/ZipCompress.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.zipPassword') }}</h1>
  <p class="page-sub">{{ T('home.d.zipPassword') }}</p>
  <ZipCompress locked preset="password" />
</template>
