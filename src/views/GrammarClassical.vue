<script setup>
// 独立路由：古汉语工作台（独立 URL + 独立首页卡片；实现复用 ClassicalChineseWorkbench）。
import ClassicalChineseWorkbench from './parts/ClassicalChineseWorkbench.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.guwenWorkbench') }}</h1>
  <p class="page-sub">{{ T('home.d.guwenWorkbench') }}</p>
  <ClassicalChineseWorkbench locked />
</template>
