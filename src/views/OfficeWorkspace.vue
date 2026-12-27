<script setup>
// 高内聚工作区：Office 文档清元数据 / 提取内嵌图片（同属一个工作区，避免散落顶层路由）。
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
