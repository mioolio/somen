<script setup>
/** 边界：当前工作账号的会话、资料和发送视图；选择会话只改变阅读对象。 */
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useWorkspace } from '../../composables/use-workspace.js';
import { useWorkspaceSend } from '../../composables/use-workspace-send.js';
import { useWorkChats } from '../../composables/use-work-chats.js';
import WechatPage from '../../components/WechatPage.vue';
import WorkspaceContacts from '../../components/WorkspaceContacts.vue';
import WorkspaceHistory from '../../components/WorkspaceHistory.vue';
import WorkspaceComposer from '../../components/WorkspaceComposer.vue';
import '../../styles/workspace.css';
import '../../styles/workspace-messages.css';

const WorkspaceProfile = defineAsyncComponent(() => import('../../components/WorkspaceProfile.vue'));
const WorkspaceEmoticons = defineAsyncComponent(() => import('../../components/WorkspaceEmoticons.vue'));
const route = useRoute();
const listMode = ref(route.path === '/wechat/contacts' ? 'contacts' : 'recent');
const contactsCollapsed = ref(false);
const catalog = ref(null);
const catalogLoaded = ref(false);
const sendRevision = ref(0);
const { workspace, loading, busy, error, connected, canSend, bindingKey, refresh, selectTarget } = useWorkspace();
const { chats, recent, selfAvatarUrl, selected, current, loading: chatsLoading, error: chatsError,
  recentLoading, recentError, load, refreshRecent, touchRecent } = useWorkChats(bindingKey);
const testConversation = computed(() => chats.value.find(contact => contact.isSendTarget));
const ownConversation = computed(() => Boolean(current.value?.isSendTarget && workspace.value.target?.id === current.value.id));
const active = computed(() => connected.value && workspace.value.status === 'active');
const showTestConversation = computed(() => active.value && testConversation.value && !current.value?.isSendTarget);
const testConversationBound = computed(() => workspace.value.target?.id === testConversation.value?.id);
const readyForCurrent = computed(() => ownConversation.value && canSend.value);
const canBind = computed(() => active.value && current.value?.isSendTarget && !ownConversation.value);
const { sending, receipt, error: sendError, enabled, sendText, sendImage, sendEmoticon } = useWorkspaceSend({ workspace, canSend: readyForCurrent, bindingKey, refresh });
const needsSelection = computed(() => !loading.value && (!bindingKey.value || workspace.value.status === 'lost'));

function switchList(mode) {
  if (mode === listMode.value) return;
  listMode.value = mode;
  selected.value = '';
}
function openConversation(id) {
  listMode.value = 'recent';
  selected.value = id;
  void touchRecent(id);
}
function selectContact(id) {
  if (listMode.value === 'recent') openConversation(id);
  else selected.value = id;
}

function refreshList() {
  if (listMode.value === 'contacts' || chatsError.value) return load(true);
  return refreshRecent();
}

function showCatalog() {
  catalogLoaded.value = true;
  catalog.value.showModal();
}
function openTestConversation() {
  const contact = testConversation.value;
  catalog.value.close();
  openConversation(contact.id);
  if (!testConversationBound.value) void selectTarget(contact);
}
async function submit(send, data) {
  const id = selected.value;
  if (await send(data)) {
    void touchRecent(id);
    if (id === selected.value) sendRevision.value++;
  }
}
async function submitEmoticon(data) {
  if (!enabled.value) return;
  catalog.value.close();
  await submit(sendEmoticon, data);
}

watch([() => route.path, bindingKey], ([path, key]) => {
  if (path !== '/wechat/emoticons') switchList(path === '/wechat/contacts' ? 'contacts' : 'recent');
  catalog.value?.close();
  if (key && path === '/wechat/emoticons') showCatalog();
}, { flush: 'post' });
</script>

<template>
  <WechatPage title="工作">
    <div v-if="error || workspace.reason?.message" class="wx-work-alert" role="alert">
      <span>{{ error || workspace.reason.message }}</span>
      <div class="wx-work-alert-actions">
        <RouterLink v-if="needsSelection" to="/wechat" class="wx-text-button">选择工作微信</RouterLink>
        <RouterLink v-if="workspace.status === 'lost'" to="/wechat/diagnostics" class="wx-text-button">故障跟踪</RouterLink>
        <button v-if="error" type="button" class="wx-text-button" :disabled="busy" @click="refresh({ clearErrors: true })">重试</button>
      </div>
    </div>
    <p v-else-if="loading" class="wx-work-empty" role="status">加载中</p>
    <RouterLink v-else-if="needsSelection" to="/wechat" class="button button-primary">选择工作微信</RouterLink>
    <div v-if="bindingKey" class="wx-work-grid" :class="{ 'has-conversation': current, 'contacts-collapsed': contactsCollapsed }">
      <WorkspaceContacts :key="bindingKey" v-model:collapsed="contactsCollapsed" :mode="listMode" :chats="chats" :recent="recent" :selected="selected"
        :loading="listMode === 'recent' ? recentLoading || (!recent.length && chatsLoading) : chatsLoading"
        :error="listMode === 'recent' ? recentError || (!recent.length ? chatsError : '') : chatsError" @update:mode="switchList"
        @refresh="refreshList" @select="selectContact" @catalog="showCatalog" />
      <section class="wx-work-conversation surface" :aria-label="listMode === 'recent' ? '聊天' : '联系人资料'">
        <template v-if="current">
          <header class="wx-work-section-title wx-work-conversation-heading">
            <button class="wx-text-button wx-work-mobile-back" type="button" @click="selected = ''">返回</button>
            <h2>{{ current.displayName }}</h2>
            <button v-if="listMode === 'contacts'" type="button" class="wx-text-button wx-work-conversation-action" @click="openConversation(current.id)">打开聊天</button>
            <button v-else type="button" class="wx-text-button wx-work-conversation-action" @click="listMode = 'contacts'">资料</button>
          </header>
          <WorkspaceHistory v-if="listMode === 'recent'" :key="`chat:${bindingKey}:${current.id}`" :chat="current" :binding-key="bindingKey" :self-avatar-url="selfAvatarUrl"
            :active="active && !sending && !busy" :send-revision="sendRevision" />
          <WorkspaceProfile v-else :key="`profile:${bindingKey}:${current.id}`" :chat="current" />
          <WorkspaceComposer v-if="ownConversation" v-show="listMode === 'recent'" :key="`${bindingKey}:${current.id}`" :enabled="enabled" :busy="sending || busy"
            :capabilities="workspace.capabilities" :receipt="receipt" :error="sendError" @text="submit(sendText, $event)" @image="submit(sendImage, $event)" @emoticons="showCatalog" />
          <div v-else-if="listMode === 'recent' && active && !chatsLoading" class="wx-work-compose-availability">
            <button v-if="chatsError" type="button" class="wx-text-button" @click="load(true)">重新读取联系人</button>
            <button v-else-if="canBind" type="button" class="button button-primary" :disabled="busy || sending" @click="selectTarget(current)">{{ busy ? '正在启用' : '启用发送' }}</button>
            <template v-else-if="showTestConversation">
              <span>仅可向 {{ testConversation.displayName }} 发送</span>
              <button type="button" class="wx-text-button" :disabled="busy || sending" @click="openTestConversation">
                {{ testConversationBound ? '打开会话' : '打开并启用发送' }}
              </button>
            </template>
            <p v-else>未找到指定测试联系人</p>
          </div>
        </template>
        <div v-else class="wx-work-placeholder">
          <p v-if="listMode === 'contacts'">选择联系人</p>
          <p v-else-if="recent.length">选择聊天</p>
          <button v-else type="button" class="wx-text-button" @click="switchList('contacts')">查找联系人</button>
        </div>
      </section>
    </div>
    <dialog ref="catalog" class="wx-work-catalog" aria-label="表情包">
      <WorkspaceEmoticons v-if="catalogLoaded" title="表情包" :binding-key="bindingKey" :browse-only="!ownConversation" :enabled="enabled"
        :busy="sending || busy" :capabilities="workspace.capabilities" @send="submitEmoticon" @loaded="refresh()" />
      <footer class="wx-work-catalog-footer">
        <button v-if="showTestConversation" class="wx-text-button" type="button" :disabled="busy || sending" @click="openTestConversation">
          {{ testConversationBound ? `打开 ${testConversation.displayName}` : `打开 ${testConversation.displayName} 并启用发送` }}
        </button>
        <button v-else-if="canBind" class="wx-text-button" type="button" :disabled="busy || sending || chatsLoading" @click="selectTarget(current)">{{ busy ? '正在启用' : '启用发送' }}</button>
        <button class="wx-text-button" type="button" @click="catalog.close()">关闭</button>
      </footer>
    </dialog>
  </WechatPage>
</template>
