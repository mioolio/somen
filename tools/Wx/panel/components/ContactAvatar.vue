<script setup>
/** 边界：只展示同一联系人返回的头像；缺失或加载失败时显示通用图标。 */
import { ref, watch } from 'vue';
import { UserRound } from 'lucide-vue-next';

const props = defineProps({ src: String });
const failed = ref(false);
watch(() => props.src, () => { failed.value = false; });
</script>

<template>
  <span class="wx-contact-avatar" aria-hidden="true">
    <img v-if="src && !failed" :src="src" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="failed = true" />
    <UserRound v-else :size="22" :stroke-width="1.5" />
  </span>
</template>

<style scoped>
.wx-contact-avatar { display: grid; place-items: center; flex: none; width: 40px; height: 40px; overflow: hidden; border-radius: 5px; background: var(--color-hover); color: var(--color-muted); }
.wx-contact-avatar img { width: 100%; height: 100%; object-fit: cover; }
</style>
