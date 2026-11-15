<script setup>
/** 边界：仅绘制导航、宿主状态与路由出口；所有平台页面由插件提供。 */
import { inject, computed } from 'vue';
import { useRoute } from 'vue-router';
import { Blocks, ChevronRight, Settings } from 'lucide-vue-next';
import PlatformNavigation from './PlatformNavigation.vue';
import { findActivePlatform, findActiveModule } from './navigation.js';
import './shell.css';

const { host, loadingHost } = inject('host');
const route = useRoute();
const activePlatform = computed(() => findActivePlatform(host.value.platforms, route.path));
const activeModule = computed(() => activePlatform.value?.navigation
  ? findActiveModule(activePlatform.value, route.path) : undefined);
const settingsPath = computed(() => activePlatform.value?.settings ?? host.value.platforms.find(platform => platform.settings)?.settings);
</script>

<template>
  <div class="workspace" :class="{ 'workspace-desk': route.meta.layout === 'desk' }">
    <aside class="sidebar" aria-label="工作台导航">
      <RouterLink class="brand" to="/" aria-label="SOMEN 工作台首页">
        <span class="brand-mark"><Blocks :size="22" :stroke-width="1.8" /></span>
        <span>SOMEN</span>
      </RouterLink>

      <PlatformNavigation :platforms="host.platforms" :loading="loadingHost" />

      <RouterLink v-if="settingsPath" :to="settingsPath" class="sidebar-footer"><Settings :size="17" /><span>设置</span></RouterLink>
    </aside>

    <div class="workspace-body">
      <header v-if="route.meta.layout !== 'desk'" class="topbar">
        <div class="breadcrumbs">
          <strong v-if="route.path === settingsPath">设置</strong>
          <template v-else-if="activePlatform">
            <span>{{ activePlatform.label }}</span>
            <template v-if="activeModule"><ChevronRight :size="14" /><strong>{{ activeModule.label }}</strong></template>
          </template>
          <strong v-else>工作台</strong>
        </div>
      </header>
      <main class="main-content" id="main-content"><RouterView /></main>
    </div>
  </div>
</template>
