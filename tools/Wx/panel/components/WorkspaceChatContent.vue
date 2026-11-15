<script setup>
/** 边界：呈现单条消息和预览，仅在用户点击时请求补载表情包。 */
import { ref, watch } from 'vue';
import { workspaceRequest } from '../api/workspace.js';

const props = defineProps({ message: { type: Object, required: true }, previewRetry: Number });
const failedUrl = ref('');
const loading = ref(false);
const error = ref('');
const types = { 3: '图片', 34: '语音', 43: '视频', 47: '表情包暂不可用', 48: '位置', 49: '分享', 10000: '系统消息' };

watch(() => props.previewRetry, () => {
  failedUrl.value = '';
  error.value = '';
});

async function loadSticker() {
  if (loading.value) return;
  loading.value = true;
  error.value = '';
  try {
    await workspaceRequest('/emoticons/chat/load', { method: 'POST', body: { id: props.message.stickerLoadId } });
    failedUrl.value = '';
  } catch (cause) {
    error.value = cause.message;
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <img v-if="!loading && message.stickerPreviewUrl && failedUrl !== message.stickerPreviewUrl" class="wx-work-chat-sticker"
    :src="message.stickerPreviewUrl" alt="表情包" loading="lazy" decoding="async" @error="failedUrl = message.stickerPreviewUrl" />
  <div v-else-if="message.stickerLoadId">
    <button type="button" class="wx-text-button" :disabled="loading" @click="loadSticker">
      {{ loading ? '加载中…' : '加载表情包' }}
    </button>
    <p v-if="error" class="wx-work-error" role="alert">{{ error }}</p>
  </div>
  <p v-else class="wx-work-chat-content">{{ types[message.type] || message.content || '消息' }}</p>
</template>
