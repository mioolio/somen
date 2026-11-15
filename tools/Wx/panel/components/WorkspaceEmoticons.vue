<script setup>
/** 边界：服务端真实表情目录、只读预览与独立发送操作；媒体只允许同源或图片 data URL。 */
import { computed, ref, toRef, watch } from 'vue';
import { useEmoticons } from '../composables/use-emoticons.js';
import { emoticonCapability } from '../utils/emoticon-catalog.js';
const props = defineProps({ title: { type: String, default: '表情' }, enabled: Boolean, busy: Boolean, browseOnly: Boolean, capabilities: { type: Object, default: () => ({}) }, bindingKey: { type: String, default: '' } });
const emit = defineEmits(['send', 'loaded']);
const { query, groupId, groups, items, supported, loading, error, message, load } = useEmoticons(toRef(props, 'bindingKey'));
watch(() => groups.value.some(group => group.id === 'builtin-emoji'), available => {
  if (available) emit('loaded');
});
const available = item => {
  const capability = emoticonCapability(item);
  return Boolean(item.sendable !== false && capability && props.capabilities?.[capability] === true);
};
const canSend = item => props.enabled && available(item) && supported.value && !props.busy;
const previewDialog = ref(null), preview = ref(null);
function showPreview(item) { preview.value = item; previewDialog.value.showModal(); }
function safePreview(value) {
  if (typeof value !== 'string') return '';
  if (/^data:image\/(?:png|jpeg|gif|webp);base64,/.test(value)) return value;
  try { const url = new URL(value, location.origin); return url.origin === location.origin && url.protocol === location.protocol ? url.href : ''; }
  catch { return ''; }
}
const tiles = computed(() => items.value.map(item => ({ ...item, previewUrl: safePreview(item.previewUrl) })));
</script>

<template>
  <section class="wx-work-emoticons">
    <div class="wx-work-section-title">
      <h2>{{ title }}</h2>
      <button class="wx-text-button" type="button" aria-label="刷新表情" :disabled="loading || !bindingKey" @click="load({ refresh: true })">刷新</button>
    </div>
    <div class="wx-work-emoticon-controls"><label class="wx-work-search"><input v-model="query" type="search" placeholder="搜索表情" aria-label="搜索表情" :disabled="!supported && !items.length" /></label><div v-if="groups.length" class="wx-work-tabs" role="tablist" aria-label="表情分组"><button role="tab" :aria-selected="!groupId" :class="{ selected: !groupId }" @click="groupId = ''">全部</button><button v-for="group in groups" :key="group.id" role="tab" :aria-selected="groupId === group.id" :class="{ selected: groupId === group.id }" @click="groupId = group.id">{{ group.label }}</button></div></div>
    <div v-if="tiles.length" class="wx-work-emoticon-grid">
      <div v-for="item in tiles" :key="`${item.kind}:${item.id}`" class="wx-work-emoticon-item">
        <button class="wx-work-emoticon-preview" :title="item.title || '表情'" :aria-label="`预览${item.title || '表情'}`" :disabled="!item.previewUrl" @click="showPreview(item)">
          <img v-if="item.previewUrl" :src="item.previewUrl" :alt="item.title || '表情'" loading="lazy" decoding="async" />
          <span v-else-if="item.text" class="wx-work-emoji-text">{{ item.text }}</span>
        </button>
        <small>{{ item.title || '表情' }}</small>
        <button v-if="!browseOnly" class="wx-work-emoticon-send" :aria-label="`发送${item.title || '表情'}`" :disabled="!canSend(item)" @click="$emit('send', { emoticonId: item.id, kind: item.kind })">发送</button>
      </div>
    </div>
    <p v-else class="wx-work-empty" :role="loading ? 'status' : undefined">{{ loading ? '加载中' : error || message || (supported ? '暂无表情' : bindingKey ? '表情暂不可用' : '请先选择工作微信') }}</p>
    <p v-if="tiles.length && message" class="wx-work-error" role="status">{{ message }}</p>
    <dialog ref="previewDialog" class="wx-work-emoticon-dialog"><img v-if="preview" :src="preview.previewUrl" :alt="preview.title || '表情'" /><button class="wx-text-button" type="button" @click="previewDialog.close()">关闭</button></dialog>
  </section>
</template>
