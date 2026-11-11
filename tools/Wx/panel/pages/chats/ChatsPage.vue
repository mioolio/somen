<script setup>
/** 边界：显示当前账号会话、分段聊天记录及已保存的撤回原文。 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-vue-next';
import { workspaceRequest } from '../../api/workspace.js';
import { useWorkspace } from '../../composables/use-workspace.js';
import './chats.css';

const chats = shallowRef([]), messages = shallowRef([]);
const chatId = ref(''), query = ref(''), listLoading = ref(false), historyLoading = ref(false);
const listError = ref(''), historyError = ref(''), cursors = ref([null]), next = ref(null);
const truncatedTimestamp = ref(null);
const { workspace, bindingKey, loading, error: workspaceError } = useWorkspace();
const current = computed(() => chats.value.find(chat => chat.id === chatId.value));
const visibleChats = computed(() => {
  const search = query.value.trim().toLowerCase();
  return chats.value.filter(chat => chat.displayName.toLowerCase().includes(search));
});
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' });
const types = { 3: '图片', 34: '语音', 43: '视频', 47: '表情', 48: '位置', 49: '分享', 10000: '系统消息' };
const messageText = message => message.content || types[message.type] || '消息';
let chatRequest, historyRequest, timer, historyPending = false;

async function loadChats({ reset = false } = {}) {
  chatRequest?.abort();
  if (reset) {
    select('');
    chats.value = [];
  }
  listError.value = '';
  if (!bindingKey.value) { listLoading.value = false; return; }
  const controller = new AbortController();
  chatRequest = controller;
  listLoading.value = true;
  try {
    const { items } = await workspaceRequest('/chats', { signal: controller.signal });
    if (!controller.signal.aborted) {
      chats.value = items;
      if (!items.some(chat => chat.id === chatId.value)) select('');
    }
  } catch (error) {
    if (!controller.signal.aborted) listError.value = error.message;
  } finally {
    if (controller === chatRequest) listLoading.value = false;
  }
}

async function loadHistory(pages, { background = false } = {}) {
  historyRequest?.abort();
  const controller = new AbortController();
  historyRequest = controller;
  historyPending = true;
  historyLoading.value = !background;
  historyError.value = '';
  const parameters = new URLSearchParams({ contactId: chatId.value });
  const cursor = pages.at(-1);
  if (cursor !== null) parameters.set('before', cursor);
  try {
    const result = await workspaceRequest(`/chats/history?${parameters}`, { signal: controller.signal });
    if (controller.signal.aborted) return;
    messages.value = result.items.toSorted((a, b) => Number(a.createTime) - Number(b.createTime));
    cursors.value = pages;
    next.value = result.nextCursor;
    truncatedTimestamp.value = result.truncatedTimestamp ?? null;
  } catch (error) {
    if (!controller.signal.aborted) historyError.value = error.message;
  } finally {
    if (controller === historyRequest) {
      historyLoading.value = false;
      historyPending = false;
    }
  }
}

function select(id) {
  if (chatId.value === id) return;
  chatId.value = id;
  messages.value = [];
  cursors.value = [null];
  next.value = null;
  truncatedTimestamp.value = null;
  historyError.value = '';
  if (id) void loadHistory([null]);
  else historyRequest?.abort();
}

watch(bindingKey, () => loadChats({ reset: true }));
onMounted(() => {
  timer = setInterval(() => {
    if (document.visibilityState === 'visible' && workspace.value.status === 'active' && chatId.value
      && !historyPending && cursors.value.length === 1 && !historyError.value) {
      void loadHistory([null], { background: true });
    }
  }, 12000);
});
onBeforeUnmount(() => { clearInterval(timer); chatRequest?.abort(); historyRequest?.abort(); });
</script>

<template>
  <div class="wx-chats">
    <h1>聊天记录</h1>
    <div class="wx-chats-grid">
      <aside class="wx-chat-list surface" aria-label="聊天列表" :aria-busy="listLoading">
        <div class="wx-chat-controls">
          <input v-model="query" type="search" placeholder="搜索聊天" aria-label="搜索聊天" />
          <button class="button button-secondary" type="button" :disabled="listLoading || !bindingKey" aria-label="刷新聊天列表" title="刷新聊天列表" @click="loadChats"><RefreshCw :size="16" /></button>
        </div>
        <p v-if="listError || workspaceError" class="wx-chat-error" role="alert">{{ listError || workspaceError }}</p>
        <p v-else-if="!visibleChats.length" class="wx-chat-empty">{{ listLoading || loading ? '加载中' : bindingKey ? '暂无聊天' : '请先选择工作微信' }}</p>
        <ul v-else>
          <li v-for="chat in visibleChats" :key="chat.id">
            <button type="button" :aria-pressed="chat.id === chatId" @click="select(chat.id)">{{ chat.displayName }}</button>
          </li>
        </ul>
      </aside>
      <section class="wx-chat-history surface" :aria-busy="historyLoading">
        <p v-if="!current" class="wx-chat-empty">选择聊天查看记录</p>
        <template v-else>
          <header class="wx-chat-heading">
            <h2>{{ current.displayName }}</h2>
            <button class="button button-secondary" type="button" :disabled="historyLoading" @click="loadHistory([null])"><RefreshCw :size="16" />刷新</button>
          </header>
          <div v-if="cursors.length > 1 || next !== null" class="wx-chat-paging">
            <button class="button button-secondary" type="button" :disabled="historyLoading || next === null" @click="loadHistory([...cursors, next])"><ChevronLeft :size="16" />更早</button>
            <button class="button button-secondary" type="button" :disabled="historyLoading || cursors.length === 1" @click="loadHistory(cursors.slice(0, -1))">上一页<ChevronRight :size="16" /></button>
          </div>
          <p v-if="historyError" class="wx-chat-error" role="alert">{{ historyError }}</p>
          <p v-if="truncatedTimestamp !== null" class="wx-chat-error" role="status">{{ date.format(truncatedTimestamp * 1000) }} 有同一秒内的消息超出微信单次读取上限。</p>
          <p v-if="!messages.length && !historyError" class="wx-chat-empty">{{ historyLoading ? '加载中' : '暂无消息' }}</p>
          <ol v-if="messages.length" class="wx-chat-messages">
            <li v-for="(message, index) in messages" :key="`${message.serverId}-${index}`">
              <div class="wx-chat-meta"><strong>{{ message.senderName || message.senderUsername }}</strong><time>{{ date.format(Number(message.createTime) * 1000) }}</time></div>
              <template v-if="message.recalled">
                <p class="wx-chat-empty">消息已撤回</p>
                <p v-if="message.recalledMessage" class="wx-chat-content">{{ messageText(message.recalledMessage) }}</p>
              </template>
              <p v-else class="wx-chat-content">{{ messageText(message) }}</p>
            </li>
          </ol>
        </template>
      </section>
    </div>
  </div>
</template>
