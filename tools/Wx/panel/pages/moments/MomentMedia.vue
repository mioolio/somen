<script setup>
/** 边界：展示已采集动态的真实媒体和图片大图；不采集、不触发朋友圈互动。 */
import { ref } from 'vue';
defineProps({ media: { type: Array, required: true } });
const viewer = ref(null), selected = ref(null), failed = ref(new Set()), largeFailed = ref(false);
function open(item) {
  selected.value = item;
  largeFailed.value = false;
  viewer.value.showModal();
}
</script>

<template>
  <div class="wx-moment-media">
    <template v-for="(item, index) in media" :key="item.id || index">
      <button v-if="item.kind === 'image'" class="wx-moment-image" :aria-label="`查看图片 ${index + 1}`" :disabled="failed.has(item.previewUrl)" @click="open(item)"><span v-if="failed.has(item.previewUrl)">图片暂不可用</span><img v-else :src="item.previewUrl" :alt="item.title || `图片 ${index + 1}`" loading="lazy" decoding="async" @error="failed.add(item.previewUrl)" /></button>
      <video v-else-if="item.kind === 'video'" :src="item.contentUrl || item.previewUrl" :poster="item.posterUrl" controls preload="none" />
      <a v-else :href="item.contentUrl || item.url" target="_blank" rel="noreferrer">{{ item.title || `查看媒体 ${index + 1}` }}</a>
    </template>
  </div>
  <dialog ref="viewer" class="wx-moment-viewer" aria-label="图片" @click="viewer.close()">
    <button class="wx-moment-viewer-close" aria-label="关闭图片" @click="viewer.close()">×</button>
    <p v-if="largeFailed">图片暂不可用</p><img v-else-if="selected" :src="selected.contentUrl || selected.previewUrl" :alt="selected.title || '图片'" @error="largeFailed = true" />
    <a v-if="selected && !largeFailed" class="wx-moment-original" :href="selected.contentUrl || selected.previewUrl" target="_blank" rel="noreferrer" @click.stop>原图</a>
  </dialog>
</template>
