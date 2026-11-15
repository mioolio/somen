<script setup>
/** 边界：展示已采集动态的真实媒体和图片大图；不采集、不触发朋友圈互动。 */
import { ref, watch } from 'vue';
const props = defineProps({ media: { type: Array, required: true } });
const viewer = ref(null), selected = ref(null), failed = ref(new Set()), largeFailed = ref(false);
const openedVideos = ref(new Set());
watch(() => props.media, () => failed.value.clear());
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
      <template v-else-if="item.kind === 'video'">
        <p v-if="failed.has(item.contentUrl)" class="wx-moment-video">视频暂不可用</p>
        <video v-else-if="openedVideos.has(item.contentUrl)" :src="item.contentUrl" :poster="item.posterUrl" controls preload="metadata"
          @error="failed.add(item.contentUrl)" />
        <button v-else type="button" class="wx-moment-video" @click="openedVideos.add(item.contentUrl)">
          <img v-if="item.posterUrl && !failed.has(item.posterUrl)" :src="item.posterUrl" alt="" loading="lazy" decoding="async" @error="failed.add(item.posterUrl)" />
          <span>加载视频</span>
        </button>
      </template>
      <a v-else :href="item.contentUrl || item.url" target="_blank" rel="noreferrer">{{ item.title || `查看媒体 ${index + 1}` }}</a>
    </template>
  </div>
  <dialog ref="viewer" class="wx-moment-viewer" aria-label="图片" @click="viewer.close()">
    <p v-if="largeFailed">图片暂不可用</p><img v-else-if="selected" :src="selected.contentUrl || selected.previewUrl" :alt="selected.title || '图片'" @error="largeFailed = true" />
    <footer class="wx-moment-viewer-actions" @click.stop>
      <a v-if="selected && !largeFailed" class="wx-text-button" :href="selected.contentUrl || selected.previewUrl" target="_blank" rel="noreferrer">原图</a>
      <button type="button" class="wx-text-button" @click="viewer.close()">关闭</button>
    </footer>
  </dialog>
</template>
