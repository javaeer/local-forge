<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { SPACES, categoriesOfSpace, toolsOfSpace, spaceTitle, shellText, navTitle, navByPath, groupLabel } from '../lib/nav.js'
import { T } from '../lib/i18n.dev.js'

const route = useRoute()
const activeCat = ref('all')
const spaceId = computed(() => {
  const id = route.params.id
  return SPACES.some((s) => s.id === id) ? id : 'files'
})
const space = computed(() => SPACES.find((s) => s.id === spaceId.value))
const cats = computed(() => categoriesOfSpace(spaceId.value))
const tools = computed(() => toolsOfSpace(spaceId.value))
const shown = computed(() => activeCat.value === 'all'
  ? tools.value
  : tools.value.filter((n) => n.workspace === activeCat.value))
watch(spaceId, () => { activeCat.value = 'all' })
</script>

<template>
  <section>
    <h1 class="page-title">{{ spaceTitle(spaceId) }}</h1>
    <p class="page-sub">{{ T('space.' + spaceId + 'Desc') }}</p>

    <div class="cat-filters" role="group" :aria-label="groupLabel('common')">
      <button type="button" class="chip" :class="{ active: activeCat === 'all' }" @click="activeCat = 'all'">
        {{ shellText('allTools') }}
      </button>
      <button v-for="c in cats" :key="c.id" type="button" class="chip"
        :class="{ active: activeCat === c.id }" @click="activeCat = c.id">
        <i class="bi" :class="c.icon"></i> {{ groupLabel(c.id) }}
      </button>
    </div>

    <div v-if="shown.length" class="tools">
      <RouterLink v-for="n in shown" :key="n.route" :to="n.route" class="tool-card">
        <i class="bi" :class="n.icon"></i>
        <h3>{{ navTitle(navByPath(n.route)) || n.title }}</h3>
        <p>{{ T(n.descKey) }}</p>
      </RouterLink>
    </div>
    <div v-else class="panel empty">{{ shellText('noResults') }}</div>
  </section>
</template>

<style scoped>
.cat-filters { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 18px; }
.tools { margin-top: 4px; }
.empty { text-align: center; color: var(--muted); }
</style>
