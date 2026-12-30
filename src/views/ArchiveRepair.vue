<script setup>
// 独立路由：修复归档（独立 URL + 独立首页卡片；实现复用 Repair）。
import Repair from './parts/Repair.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.archiveRepair') }}</h1>
  <p class="page-sub">{{ T('home.d.archiveRepair') }}</p>
  <Repair locked />
</template>
