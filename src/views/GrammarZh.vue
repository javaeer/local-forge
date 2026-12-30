<script setup>
// 独立路由：汉语语法工作台（独立 URL + 独立首页卡片；实现复用 ChineseGrammarWorkbench）。
import ChineseGrammarWorkbench from './parts/ChineseGrammarWorkbench.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.zhGrammarWorkbench') }}</h1>
  <p class="page-sub">{{ T('home.d.zhGrammarWorkbench') }}</p>
  <ChineseGrammarWorkbench locked />
</template>
