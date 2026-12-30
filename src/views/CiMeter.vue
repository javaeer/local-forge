<script setup>
// 独立路由：词牌格律（独立 URL + 独立首页卡片；实现复用 CiMeter）。
import CiMeter from './parts/CiMeter.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.ciMeter') }}</h1>
  <p class="page-sub">{{ T('home.d.ciMeter') }}</p>
  <CiMeter locked />
</template>
