<script setup>
/** 边界：读取聊天历史提供的同源缓存图。可见的缺图最多自动重读一次。 */
import { ref, watch } from 'vue';

const props = defineProps({ url: { type: String, required: true }, previewRetry: Number });
const failed = ref(false);
const fallback = ref(null);
let retried = false;

watch([() => props.url, () => props.previewRetry], () => {
  retried = false;
  failed.value = false;
});

watch(fallback, (element, _, onCleanup) => {
  if (!element || retried) return;
  const url = props.url;
  let timer, stopped = false;
  const observer = new IntersectionObserver(([entry]) => {
    if (stopped) return;
    clearTimeout(timer);
    if (!entry.isIntersecting) return;
    timer = setTimeout(() => {
      if (stopped || props.url !== url) return;
      retried = true;
      failed.value = false;
    }, 5000);
  });
  observer.observe(element);
  onCleanup(() => {
    stopped = true;
    clearTimeout(timer);
    observer.disconnect();
  });
}, { flush: 'post' });
</script>

<template>
  <img v-if="!failed" :src="url" class="wx-work-chat-image" alt="聊天图片" loading="lazy" decoding="async" @error="failed = true" />
  <p v-else ref="fallback" class="wx-work-chat-content">图片暂不可用</p>
</template>

<style scoped>
.wx-work-chat-image { display: block; max-width: min(240px, 100%); max-height: 260px; object-fit: contain; border-radius: 6px; }
</style>
