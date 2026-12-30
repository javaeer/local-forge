<script setup>
// 独立路由：语法工作台（独立 URL + 独立首页卡片；实现复用 GrammarWorkbench）。
import GrammarWorkbench from './parts/GrammarWorkbench.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.grammarWorkbench') }}</h1>
  <p class="page-sub">{{ T('home.d.grammarWorkbench') }}</p>
  <GrammarWorkbench locked />
</template>
