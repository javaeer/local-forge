<script setup>
// 高内聚工作区：Office 文档清元数据 / 提取内嵌图片（同属一个工作区，避免散落顶层路由）。
import WorkspaceShell from '../components/WorkspaceShell.vue'
import OfficeClean from './parts/OfficeClean.vue'
import OfficeMedia from './parts/OfficeMedia.vue'
import OfficeSlim from './parts/OfficeSlim.vue'
import OfficeTable from './parts/OfficeTable.vue'
const tabs = [
  { id: 'clean', key: 'nav.officeClean', icon: 'bi-shield-slash', comp: OfficeClean },
  { id: 'slim', key: 'nav.officeSlim', icon: 'bi-image', comp: OfficeSlim },
  { id: 'media', key: 'nav.officeMedia', icon: 'bi-images', comp: OfficeMedia },
  { id: 'table', key: 'nav.officeTable', icon: 'bi-table', comp: OfficeTable },
]
</script>

<template>
  <WorkspaceShell :tabs="tabs" />
</template>
