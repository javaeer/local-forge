<script setup>
import { useRouter } from 'vue-router'
import { shellText } from '../lib/nav.js'
const router = useRouter()
</script>

<template>
  <section class="nf">
    <h1 class="page-title">404</h1>
    <p class="page-sub">{{ shellText('noResults') }}</p>
    <button type="button" class="btn" @click="router.push('/')">
      <i class="bi bi-house"></i> {{ shellText('home') }}
    </button>
  </section>
</template>

<style scoped>
.nf { text-align: center; padding: 40px 0; }
</style>
