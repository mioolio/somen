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
const pane = ref('chat');
const contactsCollapsed = ref(false);
const catalog = ref(null);
const catalogLoaded = ref(false);
const sendRevision = ref(0);
const { workspace, loading, busy, error, connected, canSend, bindingKey, refresh, selectTarget } = useWorkspace();
const { chats, selected, current, loading: chatsLoading, error: chatsError, load } = useWorkChats(bindingKey);
const testConversation = computed(() => chats.value.find(contact => contact.isSendTarget));
const ownConversation = computed(() => Boolean(current.value?.isSendTarget && workspace.value.target?.id === current.value.id));
const active = computed(() => connected.value && workspace.value.status === 'active');
const showTestConversation = computed(() => active.value && testConversation.value && !current.value?.isSendTarget);
const readyForCurrent = computed(() => ownConversation.value && canSend.value);
const canBind = computed(() => active.value && current.value?.isSendTarget && !ownConversation.value);
const { sending, receipt, error: sendError, enabled, sendText, sendImage, sendEmoticon } = useWorkspaceSend({ workspace, canSend: readyForCurrent, bindingKey, refresh });
const needsSelection = computed(() => !loading.value && (!bindingKey.value || workspace.value.status === 'lost'));
const instanceStatus = computed(() => {
  if (loading.value) return '加载中';
  if (!connected.value) return '未连接';
  return { active: '跟踪中', idle: '未选择', lost: '工作中断', error: '跟踪异常' }[workspace.value.status];
});

function showCatalog() {
  catalogLoaded.value = true;
  catalog.value.showModal();
}
function openTestConversation() {
  catalog.value.close();
  selected.value = testConversation.value.id;
  pane.value = 'chat';
}
async function submit(send, data) {
  const id = selected.value;
  if (await send(data) && id === selected.value) sendRevision.value++;
}
async function submitEmoticon(data) {
  if (!enabled.value) return;
  catalog.value.close();
  await submit(sendEmoticon, data);
}

watch([() => route.path, bindingKey], ([path, key]) => {
  pane.value = path === '/wechat/contacts' ? 'profile' : 'chat';
  catalog.value?.close();
  if (key && path === '/wechat/emoticons') showCatalog();
}, { flush: 'post' });
</script>

<template>
  <WechatPage title="工作">
    <div v-if="error || workspace.reason?.message" class="wx-work-alert" role="alert">
      <span>{{ error || workspace.reason.message }}</span>
      <button v-if="error" type="button" class="wx-text-button" :disabled="busy" @click="refresh({ clearErrors: true })">重试</button>
    </div>
    <section class="wx-work-status-card surface" aria-label="当前工作实例">
      <div class="wx-work-section-title">
        <h2>当前实例</h2>
        <span class="wx-work-status" :class="{ active }">{{ instanceStatus }}</span>
      </div>
      <div class="wx-work-current">
        <template v-if="workspace.binding">
          <span>PID {{ workspace.binding.pid }}</span>
          <span>{{ workspace.binding.version }}</span>
        </template>
        <RouterLink v-if="needsSelection" to="/wechat" class="wx-text-button">选择工作微信</RouterLink>
      </div>
    </section>
    <div v-if="bindingKey" class="wx-work-grid" :class="{ 'has-conversation': current, 'contacts-collapsed': contactsCollapsed }">
      <WorkspaceContacts :key="bindingKey" v-model:collapsed="contactsCollapsed" :chats="chats" :selected="selected" :loading="chatsLoading" :error="chatsError" :catalog-available="Boolean(bindingKey)"
        @refresh="load(true)" @select="selected = $event" @catalog="showCatalog" />
      <section class="wx-work-conversation surface" aria-label="会话">
        <template v-if="current">
          <header class="wx-work-section-title wx-work-conversation-heading">
            <button class="wx-text-button wx-work-mobile-back" type="button" @click="selected = ''">联系人</button>
            <h2>{{ current.displayName }}</h2>
          </header>
          <div class="wx-work-tabs wx-work-view-tabs" aria-label="会话视图">
            <button type="button" :aria-pressed="pane === 'chat'" :class="{ selected: pane === 'chat' }" @click="pane = 'chat'">聊天</button>
            <button type="button" :aria-pressed="pane === 'profile'" :class="{ selected: pane === 'profile' }" @click="pane = 'profile'">资料</button>
          </div>
          <WorkspaceHistory v-if="pane === 'chat'" :key="`chat:${bindingKey}:${current.id}`" :chat="current" :active="active && !sending && !busy" :send-revision="sendRevision" />
          <WorkspaceProfile v-else :key="`profile:${bindingKey}:${current.id}`" :chat="current" />
          <WorkspaceComposer v-if="ownConversation" v-show="pane === 'chat'" :key="`${bindingKey}:${current.id}`" :enabled="enabled" :busy="sending || busy"
            :capabilities="workspace.capabilities" :receipt="receipt" :error="sendError" @text="submit(sendText, $event)" @image="submit(sendImage, $event)" @emoticons="showCatalog" />
          <div v-else-if="pane === 'chat' && active && !chatsLoading && !chatsError" class="wx-work-compose-availability">
            <button v-if="canBind" type="button" class="button button-primary" :disabled="busy || sending" @click="selectTarget(current)">{{ busy ? '正在启用' : '启用发送' }}</button>
            <button v-else-if="showTestConversation" type="button" class="wx-text-button" @click="openTestConversation">打开测试会话</button>
            <p v-else>未找到指定测试联系人</p>
          </div>
        </template>
        <div v-else class="wx-work-placeholder">
          <p>选择联系人</p>
          <button v-if="showTestConversation" type="button" class="wx-text-button" @click="openTestConversation">打开测试会话</button>
        </div>
      </section>
    </div>
    <dialog ref="catalog" class="wx-work-catalog" aria-label="表情包">
      <WorkspaceEmoticons v-if="catalogLoaded" title="表情包" :binding-key="bindingKey" :browse-only="!ownConversation" :enabled="enabled"
        :busy="sending || busy" :capabilities="workspace.capabilities" @send="submitEmoticon" @loaded="refresh()" />
      <footer class="wx-work-catalog-footer">
        <button v-if="showTestConversation" class="wx-text-button" type="button" @click="openTestConversation">打开测试会话</button>
        <button v-else-if="canBind" class="wx-text-button" type="button" :disabled="busy || sending || chatsLoading" @click="selectTarget(current)">{{ busy ? '正在启用' : '启用发送' }}</button>
        <button class="wx-text-button" type="button" @click="catalog.close()">关闭</button>
      </footer>
    </dialog>
  </WechatPage>
</template>
