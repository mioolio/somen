<script setup>
/** 边界：呈现单条消息及本地预览，不自行获取原生媒体。 */
import { ref, watch } from 'vue';

const props = defineProps({ message: { type: Object, required: true }, previewRetry: Number });
const failedUrl = ref('');
watch(() => props.previewRetry, () => { failedUrl.value = ''; });
const types = { 3: '图片', 34: '语音', 43: '视频', 47: '表情包暂不可用', 48: '位置', 49: '分享', 10000: '系统消息' };
</script>

<template>
  <img v-if="message.stickerPreviewUrl && failedUrl !== message.stickerPreviewUrl" class="wx-work-chat-sticker"
    :src="message.stickerPreviewUrl" alt="表情包" loading="lazy" decoding="async" @error="failedUrl = message.stickerPreviewUrl" />
  <p v-else class="wx-work-chat-content">{{ types[message.type] || message.content || '消息' }}</p>
</template>
