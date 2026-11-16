<script setup>
/** 边界：单个会话的聊天分页和已留存的撤回原文，不改动微信消息。 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { workspaceRequest } from '../api/workspace.js';
import { hasChatEmoji, loadChatEmoji } from '../utils/chat-emoji.js';
import ContactAvatar from './ContactAvatar.vue';
import WorkspaceChatContent from './WorkspaceChatContent.vue';
import '../styles/workspace-history.css';

const props = defineProps({
  chat: { type: Object, required: true },
  bindingKey: { type: String, required: true }, version: String,
  active: Boolean, sendRevision: Number, selfAvatarUrl: String,
});
const messages = shallowRef([]);
const viewport = ref(null);
const loading = ref(false);
const error = ref('');
const cursors = shallowRef([null]);
const next = ref(null);
const truncatedTimestamp = ref(null);
const previewRetry = ref(0);
const knownEmoji = shallowRef(null);
const emptyEmoji = new Map();
const emojiIndex = computed(() => {
  const known = knownEmoji.value;
  return known && known.version === props.version ? known.index : emptyEmoji;
});
const needsEmoji = computed(() => messages.value.some(message => {
  const shown = message.recalled ? message.recalledMessage : message;
  return shown && hasChatEmoji(shown);
}));
const showingArchive = ref(false);
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' });
let controller;
let viewportObserver;
let pending = false;
let timer;
let hasLivePage = false;
const chronological = items => items.toSorted((a, b) => Number(a.createTime) - Number(b.createTime));
const nearBottom = pane => pane.scrollHeight - pane.clientHeight - pane.scrollTop < 32;

async function showArchived(parameters, signal) {
  try {
    const { items } = await workspaceRequest(`/chats/history/cached?${parameters}`, { signal, timeout: 3000 });
    if (signal.aborted || hasLivePage || !items.length) return;
    messages.value = chronological(items);
    showingArchive.value = true;
    await nextTick();
    if (!signal.aborted && showingArchive.value) viewport.value.scrollTop = viewport.value.scrollHeight;
  } catch { /* Native history remains the source if this conversation has no local archive. */ }
}

async function load(pages, background = false, withArchive = false) {
  controller?.abort();
  const request = new AbortController();
  controller = request;
  pending = true;
  loading.value = !background;
  error.value = '';
  const parameters = new URLSearchParams({ contactId: props.chat.id, bindingKey: props.bindingKey });
  const cursor = pages.at(-1);
  if (cursor !== null) parameters.set('before', cursor);
  const pane = viewport.value;
  const atBottom = pane && nearBottom(pane);
  if (withArchive) void showArchived(parameters, request.signal);
  try {
    const result = await workspaceRequest(`/chats/history?${parameters}`, { signal: request.signal });
    if (request.signal.aborted) return;
    const keepPosition = showingArchive.value && pane && !nearBottom(pane);
    hasLivePage = true;
    showingArchive.value = false;
    messages.value = chronological(result.items);
    cursors.value = pages;
    next.value = result.nextCursor;
    truncatedTimestamp.value = result.truncatedTimestamp ?? null;
    await nextTick();
    if (!request.signal.aborted && !keepPosition && (!background || atBottom)) viewport.value.scrollTop = viewport.value.scrollHeight;
  } catch (cause) {
    if (!request.signal.aborted) error.value = cause.message;
  } finally {
    if (!request.signal.aborted) { loading.value = false; pending = false; }
  }
}

async function refresh() {
  await load([null]);
  previewRetry.value++;
}

watch(() => props.sendRevision, () => { if (cursors.value.length === 1) void load([null], true); });
watch([() => props.version, needsEmoji, previewRetry], async ([version, needed], _, onCleanup) => {
  if (!version || !needed || knownEmoji.value?.version === version) return;
  let current = true;
  onCleanup(() => { current = false; });
  try {
    const index = await loadChatEmoji(version);
    if (current) knownEmoji.value = { version, index };
  } catch { /* Keep the original text if verified resources are unavailable. */ }
});
onMounted(() => {
  const pane = viewport.value;
  let previousHeight = pane.clientHeight;
  viewportObserver = new ResizeObserver(() => {
    const height = pane.clientHeight;
    // The footer can grow when the composer or catalog first becomes available.
    if (height < previousHeight && pane.scrollHeight - previousHeight - pane.scrollTop < 32) pane.scrollTop = pane.scrollHeight;
    previousHeight = height;
  });
  viewportObserver.observe(pane);
  void load([null], false, true);
  timer = setInterval(() => {
    if (props.active && document.visibilityState === 'visible' && !pending && !error.value && cursors.value.length === 1) {
      void load([null], true);
    }
  }, 12000);
});
onBeforeUnmount(() => { viewportObserver?.disconnect(); clearInterval(timer); controller?.abort(); });
</script>

<template>
  <section class="wx-work-history" aria-label="聊天记录" :aria-busy="loading">
    <div class="wx-work-history-controls">
      <button type="button" class="wx-text-button" aria-label="刷新聊天记录" :disabled="loading" @click="refresh">刷新</button>
      <button v-if="cursors.length > 1 || next !== null" type="button" class="wx-text-button" :disabled="loading || next === null" @click="load([...cursors, next])">更早</button>
      <button v-if="cursors.length > 1" type="button" class="wx-text-button" :disabled="loading" @click="load(cursors.slice(0, -1))">上一页</button>
      <span v-if="showingArchive" class="wx-work-empty">本地留痕</span>
    </div>
    <div ref="viewport" class="wx-work-history-viewport" tabindex="0" aria-label="消息">
      <p v-if="error" class="wx-work-error" role="alert">{{ error }}</p>
      <p v-if="truncatedTimestamp !== null" class="wx-work-empty" role="status">{{ date.format(truncatedTimestamp * 1000) }} 有同一秒内的消息超出微信单次读取上限。</p>
      <p v-if="!messages.length && !error" class="wx-work-empty" role="status">{{ loading ? '读取聊天记录中' : '暂无消息' }}</p>
      <ol v-if="messages.length" class="wx-work-chat-messages">
        <li v-for="(message, index) in messages" :key="`${message.serverId}-${index}`" :class="{ own: message.isSelf, recalled: message.recalled }">
          <ContactAvatar v-if="!message.recalled" :src="message.isSelf ? selfAvatarUrl : message.senderUsername === chat.id ? chat.avatarUrl : undefined" />
          <div class="wx-work-chat-item">
            <div class="wx-work-chat-meta">
              <span v-if="!message.isSelf && message.senderName && message.senderName !== message.senderUsername">{{ message.senderName }}</span>
              <time>{{ date.format(Number(message.createTime) * 1000) }}</time>
            </div>
            <p v-if="message.recalled" class="wx-work-chat-recall">消息已撤回</p>
            <WorkspaceChatContent v-if="!message.recalled || message.recalledMessage" :message="message.recalled ? message.recalledMessage : message"
              :preview-retry="previewRetry" :emoji-index="emojiIndex" />
          </div>
        </li>
      </ol>
    </div>
  </section>
</template>
