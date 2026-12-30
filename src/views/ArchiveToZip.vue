<script setup>
// 独立路由：转换归档为 ZIP（独立 URL + 独立首页卡片；实现复用 ArchiveTool）。
import ArchiveTool from './parts/ArchiveTool.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.archiveToZip') }}</h1>
  <p class="page-sub">{{ T('home.d.archiveToZip') }}</p>
  <ArchiveTool locked preset="to-zip" />
</template>
