<script setup>
// 独立路由：归档密码找回（独立 URL + 独立首页卡片；实现复用 PasswordRecovery）。
import PasswordRecovery from './parts/PasswordRecovery.vue'
import { T } from '../lib/i18n.dev.js'
</script>

<template>
  <h1 class="page-title">{{ T('home.t.zipRecover') }}</h1>
  <p class="page-sub">{{ T('home.d.zipRecover') }}</p>
  <PasswordRecovery locked />
</template>
