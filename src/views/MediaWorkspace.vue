<script setup>
// 高内聚工作区：统一路由入口，Tab 承载原能力（none of them is a standalone route）。
import WorkspaceShell from '../components/WorkspaceShell.vue'
import MediaConvert from './parts/MediaConvert.vue'
import MediaPro from './parts/MediaPro.vue'
const tabs = [
  { id: 'convert', key: 'nav.mediaConvert', icon: 'bi-arrow-left-right', comp: MediaConvert },
  { id: 'pro', key: 'nav.mediaPro', icon: 'bi-film', comp: MediaPro },
]
</script>

<template>
  <WorkspaceShell :tabs="tabs" />
</template>
