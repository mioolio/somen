<script setup>
/** 边界：单个会话的聊天分页和已留存的撤回原文，不改动微信消息。 */
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-vue-next';
import { workspaceRequest } from '../api/workspace.js';
import ContactAvatar from './ContactAvatar.vue';
import '../styles/workspace-history.css';

const props = defineProps({
  chat: { type: Object, required: true },
  active: Boolean, sendRevision: Number,
});
const messages = shallowRef([]);
const viewport = ref(null);
const loading = ref(false);
const error = ref('');
const cursors = shallowRef([null]);
const next = ref(null);
const truncatedTimestamp = ref(null);
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' });
const types = { 3: '图片', 34: '语音', 43: '视频', 47: '表情', 48: '位置', 49: '分享', 10000: '系统消息' };
const messageText = message => types[message.type] || message.content || '消息';
let controller;
let pending = false;
let timer;

async function load(pages, background = false) {
  controller?.abort();
  const request = new AbortController();
  controller = request;
  pending = true;
  loading.value = !background;
  error.value = '';
  const parameters = new URLSearchParams({ contactId: props.chat.id });
  const cursor = pages.at(-1);
  if (cursor !== null) parameters.set('before', cursor);
  const pane = viewport.value;
  const atBottom = pane && pane.scrollHeight - pane.clientHeight - pane.scrollTop < 32;
  try {
    const result = await workspaceRequest(`/chats/history?${parameters}`, { signal: request.signal });
    if (request.signal.aborted) return;
    messages.value = result.items.toSorted((a, b) => Number(a.createTime) - Number(b.createTime));
    cursors.value = pages;
    next.value = result.nextCursor;
    truncatedTimestamp.value = result.truncatedTimestamp ?? null;
    await nextTick();
    if (!request.signal.aborted && (!background || atBottom)) viewport.value.scrollTop = viewport.value.scrollHeight;
  } catch (cause) {
    if (!request.signal.aborted) error.value = cause.message;
  } finally {
    if (!request.signal.aborted) { loading.value = false; pending = false; }
  }
}

watch(() => props.sendRevision, () => { if (cursors.value.length === 1) void load([null], true); });
onMounted(() => {
  void load([null]);
  timer = setInterval(() => {
    if (props.active && document.visibilityState === 'visible' && !pending && !error.value && cursors.value.length === 1) {
      void load([null], true);
    }
  }, 12000);
});
onBeforeUnmount(() => { clearInterval(timer); controller?.abort(); });
</script>

<template>
  <section class="wx-work-history" aria-label="聊天记录" :aria-busy="loading">
    <div class="wx-work-history-controls">
      <button v-if="cursors.length > 1 || next !== null" type="button" class="wx-work-text-button" :disabled="loading || next === null" @click="load([...cursors, next])"><ChevronLeft :size="15" />更早</button>
      <button v-if="cursors.length > 1" type="button" class="wx-work-text-button" :disabled="loading" @click="load(cursors.slice(0, -1))">上一页<ChevronRight :size="15" /></button>
      <button type="button" class="wx-work-icon-button wx-work-history-refresh" aria-label="刷新聊天记录" title="刷新聊天记录" :disabled="loading" @click="load([null])"><RefreshCw :size="15" :class="{ spinning: loading }" /></button>
    </div>
    <div ref="viewport" class="wx-work-history-viewport" tabindex="0" aria-label="消息">
      <p v-if="error" class="wx-work-error" role="alert">{{ error }}</p>
      <p v-if="truncatedTimestamp !== null" class="wx-work-empty" role="status">{{ date.format(truncatedTimestamp * 1000) }} 有同一秒内的消息超出微信单次读取上限。</p>
      <p v-if="!messages.length && !error" class="wx-work-empty" role="status">{{ loading ? '读取聊天记录中' : '暂无消息' }}</p>
      <ol v-if="messages.length" class="wx-work-chat-messages">
        <li v-for="(message, index) in messages" :key="`${message.serverId}-${index}`" :class="{ own: message.isSelf, recalled: message.recalled }">
          <ContactAvatar v-if="!message.isSelf && !message.recalled" :src="message.senderUsername === chat.id ? chat.avatarUrl : undefined" />
          <div class="wx-work-chat-item">
            <div class="wx-work-chat-meta">
              <span v-if="!message.isSelf && message.senderName && message.senderName !== message.senderUsername">{{ message.senderName }}</span>
              <time>{{ date.format(Number(message.createTime) * 1000) }}</time>
            </div>
            <template v-if="message.recalled">
              <p class="wx-work-chat-recall">消息已撤回</p>
              <p v-if="message.recalledMessage" class="wx-work-chat-content">{{ messageText(message.recalledMessage) }}</p>
            </template>
            <p v-else class="wx-work-chat-content">{{ messageText(message) }}</p>
          </div>
        </li>
      </ol>
    </div>
  </section>
</template>
