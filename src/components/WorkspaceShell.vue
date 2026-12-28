<script setup>
// 高内聚工作区外壳：统一 Tab 导航，按 ?tab= 激活对应能力子组件（零旧路由视图）。
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { T } from '../lib/i18n.dev.js'

const props = defineProps({ tabs: { type: Array, required: true } })
const route = useRoute()
const router = useRouter()
const active = computed(() => props.tabs.find((t) => t.id === route.query.ws) || props.tabs[0])
function setTab(id) {
  if (id === active.value.id) return
  router.replace({ path: route.path, query: { ...route.query, ws: id } })
}
</script>

<template>
  <div class="ws">
    <div class="seg-wrap ws-tabs">
      <div class="seg" role="tablist">
        <button v-for="t in tabs" :key="t.id" type="button" role="tab"
          :aria-selected="active.id === t.id" :class="{ on: active.id === t.id }"
          @click="setTab(t.id)">
          <i v-if="t.icon" class="bi" :class="t.icon"></i> {{ T(t.key) }}
        </button>
      </div>
    </div>
    <!-- H-05：缓存各 Tab 子组件实例，切走再回来保留已选文件/参数/结果；max 限制内存占用 -->
    <KeepAlive :max="8">
      <component :is="active.comp" :key="active.id" />
    </KeepAlive>
  </div>
</template>
