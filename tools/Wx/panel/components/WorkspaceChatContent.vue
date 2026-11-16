<script setup>
/** 边界：呈现单条消息及预览，按需补载当前可见的表情包。 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { workspaceRequest } from '../api/workspace.js';
import { splitChatEmoji } from '../utils/chat-emoji.js';
import { queueAutomaticChatSticker } from '../utils/chat-sticker-queue.js';
import WorkspaceChatImage from './WorkspaceChatImage.vue';

const props = defineProps({ message: { type: Object, required: true }, previewRetry: Number, emojiIndex: { type: Map, required: true } });
const failedUrl = ref('');
const failedEmoji = ref(new Set());
const loading = ref(false);
const error = ref('');
const placeholder = ref(null);
const controller = new AbortController();
let automaticId, visible = false;
const types = { 3: '图片暂不可用', 34: '语音', 43: '视频', 47: '表情包暂不可用', 48: '位置', 49: '分享', 10000: '系统消息' };
const quote = computed(() => String(props.message.type) === '49' ? props.message.quote : null);
const parts = computed(() => {
  const { type, content } = props.message;
  const text = ((quote.value || String(type) === '47') && content) || types[type] || content || '消息';
  return String(type) === '1' || quote.value ? splitChatEmoji(text, props.emojiIndex) : [{ text }];
});

watch(() => props.previewRetry, () => {
  failedUrl.value = '';
  failedEmoji.value.clear();
  error.value = '';
});
watch(placeholder, (element, _, onCleanup) => {
  if (!element) return;
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && failedUrl.value && automaticId !== props.message.stickerLoadId) void loadSticker(true);
  });
  observer.observe(element);
  onCleanup(() => { visible = false; observer.disconnect(); });
}, { flush: 'post' });
onBeforeUnmount(() => controller.abort());

async function loadSticker(automatic = false) {
  if (loading.value) return;
  const id = props.message.stickerLoadId;
  loading.value = true;
  error.value = '';
  async function request() {
    if (controller.signal.aborted || id !== props.message.stickerLoadId || (automatic && !visible)) return false;
    if (automatic) automaticId = id;
    await workspaceRequest('/emoticons/chat/load', { method: 'POST', body: { id, automatic }, signal: controller.signal });
    return true;
  }
  try {
    const loaded = automatic ? await queueAutomaticChatSticker(request) : await request();
    if (loaded && id === props.message.stickerLoadId) failedUrl.value = '';
  } catch (cause) {
    if (!controller.signal.aborted && id === props.message.stickerLoadId && cause.code !== 'STICKER_AUTO_LOAD_BUSY') error.value = cause.message;
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <WorkspaceChatImage v-if="message.imagePreviewUrl" :url="message.imagePreviewUrl" :preview-retry="previewRetry" />
  <img v-else-if="!loading && message.stickerPreviewUrl && failedUrl !== message.stickerPreviewUrl" class="wx-work-chat-sticker"
    :src="message.stickerPreviewUrl" alt="表情包" loading="lazy" decoding="async" @error="failedUrl = message.stickerPreviewUrl" />
  <div v-else-if="message.stickerLoadId" ref="placeholder">
    <button type="button" class="wx-text-button" :disabled="loading" @click="loadSticker()">
      {{ loading ? '加载中…' : '加载表情包' }}
    </button>
    <p v-if="error" class="wx-work-error" role="alert">{{ error }}</p>
  </div>
  <p v-else class="wx-work-chat-content"><template v-for="(part, index) in parts" :key="index">
    <img v-if="part.src && !failedEmoji.has(part.src)" class="wx-work-chat-emoji" :src="part.src" :alt="part.text"
      width="20" height="20" loading="lazy" decoding="async" @error="failedEmoji.add(part.src)" />
    <template v-else>{{ part.text }}</template>
  </template></p>
  <blockquote v-if="quote" class="wx-work-chat-quote" aria-label="引用消息">{{ quote.author ? `${quote.author}：` : '' }}{{ quote.content }}</blockquote>
</template>

<style scoped>
.wx-work-chat-quote { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; max-width: 100%; margin: 0; padding-inline-start: 8px; border-inline-start: 2px solid var(--color-border); color: var(--color-muted); font-size: 12px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
