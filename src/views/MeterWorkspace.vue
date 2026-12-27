<script setup>
// 高内聚工作区：统一路由入口，Tab 承载原能力（none of them is a standalone route）。
import WorkspaceShell from '../components/WorkspaceShell.vue'
import PoemMeter from './parts/PoemMeter.vue'
import CiMeter from './parts/CiMeter.vue'
const tabs = [
  { id: 'poem', key: 'nav.poemMeter', icon: 'bi-rulers', comp: PoemMeter },
  { id: 'ci', key: 'nav.ciMeter', icon: 'bi-music-note-list', comp: CiMeter },
]
</script>

<template>
  <WorkspaceShell :tabs="tabs" />
</template>
