<script setup>
/** 边界：展示本次网络采集的媒体，并为当前视频播放读取一次完整响应。 */
import { onBeforeUnmount, ref, watch } from 'vue';
const props = defineProps({ media: { type: Array, required: true } });
const viewer = ref(null), selected = ref(null), failed = ref(new Set()), largeFailed = ref(false);
const videos = ref(new Map()), loadingVideos = ref(new Set());
const videoRequests = new Map();
function clearVideos() {
  for (const request of videoRequests.values()) request.abort();
  videoRequests.clear();
  for (const url of videos.value.values()) URL.revokeObjectURL(url);
  videos.value.clear();
  loadingVideos.value.clear();
}
watch(() => props.media, () => { failed.value.clear(); clearVideos(); });
onBeforeUnmount(clearVideos);
async function openVideo(url) {
  const request = new AbortController();
  videoRequests.set(url, request);
  loadingVideos.value.add(url);
  try {
    const response = await fetch(url, { signal: request.signal, cache: 'no-store' });
    if (!response.ok) throw new Error('微信未返回这段视频。');
    const file = await response.blob();
    if (!request.signal.aborted) videos.value.set(url, URL.createObjectURL(file));
  } catch {
    if (!request.signal.aborted) failed.value.add(url);
  } finally {
    if (videoRequests.get(url) === request) {
      videoRequests.delete(url);
      loadingVideos.value.delete(url);
    }
  }
}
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
        <video v-else-if="videos.has(item.contentUrl)" :src="videos.get(item.contentUrl)" controls
          @error="failed.add(item.contentUrl)" />
        <button v-else type="button" class="wx-moment-video" :disabled="loadingVideos.has(item.contentUrl)" @click="openVideo(item.contentUrl)">
          <span>{{ loadingVideos.has(item.contentUrl) ? '读取中' : '加载视频' }}</span>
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
