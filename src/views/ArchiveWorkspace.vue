<script setup>
// 高内聚工作区：统一路由入口，Tab 承载原能力（none of them is a standalone route）。
import WorkspaceShell from '../components/WorkspaceShell.vue'
import ZipCompress from './parts/ZipCompress.vue'
import ZipExtract from './parts/ZipExtract.vue'
import ArchiveTool from './parts/ArchiveTool.vue'
import Repair from './parts/Repair.vue'
const tabs = [
  { id: 'compress', key: 'nav.zipCompress', icon: 'bi-file-earmark-zip', comp: ZipCompress },
  { id: 'extract', key: 'nav.zipExtract', icon: 'bi-door-open', comp: ZipExtract },
  { id: 'convert', key: 'nav.archive', icon: 'bi-archive', comp: ArchiveTool },
  { id: 'repair', key: 'nav.repair', icon: 'bi-wrench', comp: Repair },
]
</script>

<template>
  <WorkspaceShell :tabs="tabs" />
</template>
