<script setup>
/** 边界：绘制插件声明的平台父项与模块子项；不创建或修改平台业务路由。 */
import { ref } from 'vue';
import './navigation.css';

const props = defineProps({ platforms: { type: Array, required: true }, activePlatform: Object, activeModule: Object, loading: Boolean });
const platformsExpanded = ref(true);
const choices = ref(new Map());
const isExpanded = platform => choices.value.get(platform.id) ?? (props.activePlatform?.id === platform.id);
const sectionId = platform => `platform-menu-${platform.id}`;
function toggle(platform) { choices.value.set(platform.id, !isExpanded(platform)); }

function isCurrent(platform, item) {
  return props.activePlatform?.id === platform.id && props.activeModule?.path === item.path;
}
</script>

<template>
  <nav class="platform-nav" aria-label="平台">
    <button type="button" class="platform-menu-title" :aria-expanded="platformsExpanded" aria-controls="platform-groups"
      @click="platformsExpanded = !platformsExpanded">
      <span>平台</span>
      <span class="platform-toggle-action">{{ platformsExpanded ? '折叠' : '展开' }}</span>
    </button>
    <div v-show="platformsExpanded" id="platform-groups" class="platform-groups">
      <div v-for="platform in platforms" :key="platform.id" class="platform-group">
        <template v-if="platform.navigation">
          <button type="button" class="platform-group-title" :class="{ 'is-current': activePlatform?.id === platform.id }"
            :aria-expanded="isExpanded(platform)" :aria-controls="sectionId(platform)" @click="toggle(platform)">
            <span class="navigation-text">{{ platform.label }}</span>
            <span class="platform-toggle-action">{{ isExpanded(platform) ? '折叠' : '展开' }}</span>
          </button>
          <ul v-show="isExpanded(platform)" :id="sectionId(platform)" class="platform-module-list" :aria-label="`${platform.label}模块`">
            <li v-for="item in platform.navigation" :key="item.id || item.path">
              <RouterLink :to="item.path" class="platform-module-link" active-class="" exact-active-class=""
                :class="{ 'is-active': isCurrent(platform, item) }">
                <span class="navigation-text">{{ item.label }}</span>
              </RouterLink>
            </li>
          </ul>
        </template>
        <RouterLink v-else :to="platform.path" class="platform-link" active-class="" exact-active-class=""
          :class="{ 'is-active': activePlatform?.id === platform.id }">
          <span class="navigation-text">{{ platform.label }}</span>
        </RouterLink>
      </div>
      <div v-if="!platforms.length" class="nav-empty">{{ loading ? '正在加载平台…' : '暂无可用平台' }}</div>
    </div>
  </nav>
</template>
