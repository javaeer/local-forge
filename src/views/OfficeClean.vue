<script setup>
// 独立路由：清除 Office 元数据（独立 URL + 独立首页卡片；实现复用 OfficeClean）。
import OfficeClean from './parts/OfficeClean.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.officeClean') }}</h1>
  <p class="page-sub">{{ T('home.d.officeClean') }}</p>
  <OfficeClean locked />
</template>
