<script setup>
// 独立路由：近体诗格律（独立 URL + 独立首页卡片；实现复用 PoemMeter）。
import PoemMeter from './parts/PoemMeter.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.poemMeter') }}</h1>
  <p class="page-sub">{{ T('home.d.poemMeter') }}</p>
  <PoemMeter locked />
</template>
