<script setup>
/** 边界：显示聊天历史提供的同源图片，仅在用户刷新或图片地址改变时重试。 */
import { ref, watch } from 'vue';

const props = defineProps({ url: { type: String, required: true }, previewRetry: Number });
const failed = ref(false);
watch([() => props.url, () => props.previewRetry], () => { failed.value = false; });
</script>

<template>
  <img v-if="!failed" :src="url" class="wx-work-chat-image" alt="聊天图片" loading="lazy" decoding="async" @error="failed = true" />
  <p v-else class="wx-work-chat-content">图片暂不可用</p>
</template>

<style scoped>
.wx-work-chat-image { display: block; max-width: min(240px, 100%); max-height: 260px; object-fit: contain; border-radius: 6px; }
</style>
