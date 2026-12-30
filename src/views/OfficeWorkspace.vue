<script setup>
// 高内聚工作区：Office 文档清元数据 / 提取内嵌图片（同属一个工作区，避免散落顶层路由）。
// 图片瘦身（/office-slim）与表格互转（/office-table）已升格为独立路由，不再挂页签。
import WorkspaceShell from '../components/WorkspaceShell.vue'
import OfficeClean from './parts/OfficeClean.vue'
import OfficeMedia from './parts/OfficeMedia.vue'
const tabs = [
  { id: 'clean', key: 'nav.officeClean', icon: 'bi-shield-slash', comp: OfficeClean },
  { id: 'media', key: 'nav.officeMedia', icon: 'bi-images', comp: OfficeMedia },
]
</script>

<template>
  <WorkspaceShell :tabs="tabs" />
</template>
