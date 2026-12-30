<script setup>
// 独立路由：创建 TAR.GZ（独立 URL + 独立首页卡片；实现复用 ArchiveTool）。
import ArchiveTool from './parts/ArchiveTool.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.targzCreate') }}</h1>
  <p class="page-sub">{{ T('home.d.targzCreate') }}</p>
  <ArchiveTool locked preset="create-targz" />
</template>
