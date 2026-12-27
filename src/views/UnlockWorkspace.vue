<script setup>
// 高内聚工作区：统一路由入口，Tab 承载原能力（none of them is a standalone route）。
import WorkspaceShell from '../components/WorkspaceShell.vue'
import PasswordRecovery from './parts/PasswordRecovery.vue'
import DocUnlock from './parts/DocUnlock.vue'
const tabs = [
  { id: 'recovery', key: 'nav.passwordRecovery', icon: 'bi-key', comp: PasswordRecovery },
  { id: 'unlock', key: 'nav.docUnlock', icon: 'bi-unlock', comp: DocUnlock },
]
</script>

<template>
  <WorkspaceShell :tabs="tabs" />
</template>
