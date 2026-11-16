<script setup>
/** 边界：输入区的共享表情目录和独立发送操作；预览媒体只允许同源或图片 data URL。 */
import { computed, ref, toRef, watch } from 'vue';
import { useEmoticons } from '../composables/use-emoticons.js';
import { emoticonCapability } from '../utils/emoticon-catalog.js';
const props = defineProps({ title: { type: String, default: '表情' }, enabled: Boolean, busy: Boolean, capabilities: { type: Object, default: () => ({}) }, bindingKey: { type: String, default: '' } });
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
const previewKey = ref('');
let previewButton;
const itemKey = ({ kind, id }) => `${kind}:${id}`;
watch(() => props.bindingKey, () => { previewKey.value = ''; });
function safePreview(value) {
  if (typeof value !== 'string') return '';
  if (/^data:image\/(?:png|jpeg|gif|webp);base64,/.test(value)) return value;
  try { const url = new URL(value, location.origin); return url.origin === location.origin && url.protocol === location.protocol ? url.href : ''; }
  catch { return ''; }
}
const tiles = computed(() => items.value.map(item => ({ ...item, previewUrl: safePreview(item.previewUrl) })));
const preview = computed(() => tiles.value.find(item => item.previewUrl && itemKey(item) === previewKey.value));
function togglePreview(item, event) {
  const key = itemKey(item);
  previewButton = event.currentTarget;
  previewKey.value = previewKey.value === key ? '' : key;
}
function closePreview() {
  previewKey.value = '';
  previewButton.focus();
}
</script>

<template>
  <section class="wx-work-emoticons" :aria-label="title">
    <div class="wx-work-emoticon-header">
      <label class="wx-work-search">
        <input v-model="query" type="search" placeholder="搜索表情" aria-label="搜索表情" :disabled="!bindingKey" />
      </label>
      <button class="wx-text-button" type="button" aria-label="刷新表情" :disabled="loading || !bindingKey" @click="load({ refresh: true })">刷新</button>
    </div>
    <div v-if="groups.length" class="wx-work-tabs wx-work-emoticon-groups" role="group" aria-label="表情分组">
      <button type="button" :aria-pressed="!groupId" :class="{ selected: !groupId }" @click="groupId = ''">全部</button>
      <button v-for="group in groups" :key="group.id" type="button" :aria-pressed="groupId === group.id"
        :class="{ selected: groupId === group.id }" @click="groupId = group.id">{{ group.label }}</button>
    </div>
    <div v-if="tiles.length" class="wx-work-emoticon-body">
      <ul class="wx-work-emoticon-grid" aria-label="表情列表" tabindex="0">
        <li v-for="item in tiles" :key="itemKey(item)" class="wx-work-emoticon-item">
          <button v-if="item.previewUrl" type="button" class="wx-work-emoticon-preview" :title="item.title || '表情'"
            :aria-label="`预览${item.title || '表情'}`" :aria-pressed="previewKey === itemKey(item)" @click="togglePreview(item, $event)">
            <img :src="item.previewUrl" alt="" loading="lazy" decoding="async" />
          </button>
          <span v-else-if="item.text" class="wx-work-emoji-text">{{ item.text }}</span>
          <small>{{ item.title || '表情' }}</small>
          <button type="button" class="wx-work-emoticon-send" :aria-label="`发送${item.title || '表情'}`"
            :disabled="!canSend(item)" @click="$emit('send', { emoticonId: item.id, kind: item.kind })">发送</button>
        </li>
      </ul>
      <div v-if="preview" class="wx-work-emoticon-detail">
        <img :src="preview.previewUrl" :alt="preview.title || '表情'" />
        <button class="wx-text-button" type="button" @click="closePreview">关闭预览</button>
      </div>
    </div>
    <p v-else class="wx-work-empty" :role="loading ? 'status' : undefined">{{ loading ? '加载中' : error || message || (supported ? '暂无表情' : bindingKey ? '表情暂不可用' : '请先选择工作微信') }}</p>
    <p v-if="tiles.length && message" class="wx-work-error" role="status">{{ message }}</p>
  </section>
</template>
