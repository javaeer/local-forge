<script setup>
// 高内聚工作区：统一路由入口，Tab 承载原能力（none of them is a standalone route）。
import WorkspaceShell from '../components/WorkspaceShell.vue'
import GrammarWorkbench from './parts/GrammarWorkbench.vue'
import ChineseGrammarWorkbench from './parts/ChineseGrammarWorkbench.vue'
import ClassicalChineseWorkbench from './parts/ClassicalChineseWorkbench.vue'
const tabs = [
  { id: 'en', key: 'nav.grammarWorkbench', icon: 'bi-journal-code', comp: GrammarWorkbench },
  { id: 'zh', key: 'nav.zhGrammarWorkbench', icon: 'bi-type', comp: ChineseGrammarWorkbench },
  { id: 'classical', key: 'nav.guwenWorkbench', icon: 'bi-brush', comp: ClassicalChineseWorkbench },
]
</script>

<template>
  <WorkspaceShell :tabs="tabs" />
</template>
