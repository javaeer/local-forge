<script setup>
// 高内聚工作区：统一路由入口，Tab 承载原能力（none of them is a standalone route）。
import WorkspaceShell from '../components/WorkspaceShell.vue'
import PdfTools from './parts/PdfTools.vue'
import PdfPro from './parts/PdfPro.vue'
const tabs = [
  { id: 'tools', key: 'nav.pdfTools', icon: 'bi-file-earmark-pdf', comp: PdfTools },
  { id: 'pro', key: 'nav.pdfPro', icon: 'bi-file-earmark-text', comp: PdfPro },
]
</script>

<template>
  <WorkspaceShell :tabs="tabs" />
</template>
