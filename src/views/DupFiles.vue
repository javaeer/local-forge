<script setup>
// 独立路由：重复文件查找（独立 URL + 独立首页卡片；实现复用 HashTool）。
import HashTool from './HashTool.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.dupFind') }}</h1>
  <p class="page-sub">{{ T('home.d.dupFind') }}</p>
  <HashTool locked-mode="dup" />
</template>
