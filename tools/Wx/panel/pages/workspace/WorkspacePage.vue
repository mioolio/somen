<script setup>
/** 边界：当前工作账号的会话、资料和发送视图；选择会话只改变阅读对象。 */
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useWorkspace } from '../../composables/use-workspace.js';
import { useWorkspaceSend } from '../../composables/use-workspace-send.js';
import { useWorkChats } from '../../composables/use-work-chats.js';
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
const ownConversation = computed(() => Boolean(current.value?.isSendTarget && workspace.value.target?.id === current.value.id));
const active = computed(() => connected.value && workspace.value.status === 'active');
const readyForCurrent = computed(() => ownConversation.value && canSend.value);
const canBind = computed(() => active.value && current.value?.isSendTarget && !ownConversation.value);
const { sending, receipt, error: sendError, enabled, sendText, sendImage, sendEmoticon } = useWorkspaceSend({ workspace, canSend: readyForCurrent, bindingKey, refresh });
const needsSelection = computed(() => !loading.value && !bindingKey.value);

function showCatalog() {
  catalogLoaded.value = true;
  catalog.value.showModal();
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
  <div class="wx-workspace">
    <div v-if="error || workspace.reason?.message" class="wx-work-alert" role="alert">
      <span>{{ error || workspace.reason.message }}</span>
      <button type="button" class="wx-work-text-button" :disabled="busy" @click="refresh({ clearErrors: true })">重试</button>
    </div>
    <div class="wx-work-grid surface" :class="{ 'has-conversation': current, 'contacts-collapsed': contactsCollapsed }">
      <WorkspaceContacts :key="bindingKey" v-model:collapsed="contactsCollapsed" :chats="chats" :selected="selected" :loading="loading || chatsLoading" :error="chatsError" :catalog-available="Boolean(bindingKey)"
        @refresh="bindingKey ? load(true) : refresh()" @select="selected = $event" @catalog="showCatalog" />
      <section class="wx-work-right" aria-label="工作">
        <header class="wx-work-heading">
          <button v-if="current" class="wx-work-text-button wx-work-mobile-back" type="button" @click="selected = ''">联系人</button>
          <h1>{{ current ? current.displayName : '工作' }}</h1>
        </header>
        <div v-if="current" class="wx-work-tabs wx-work-view-tabs" aria-label="会话视图">
          <button type="button" :aria-pressed="pane === 'chat'" :class="{ selected: pane === 'chat' }" @click="pane = 'chat'">聊天</button>
          <button type="button" :aria-pressed="pane === 'profile'" :class="{ selected: pane === 'profile' }" @click="pane = 'profile'">资料</button>
        </div>
        <div v-if="!current" class="wx-work-placeholder">
          <RouterLink v-if="needsSelection" to="/wechat" class="wx-work-text-button">选择工作微信</RouterLink>
          <p v-else-if="loading" role="status">读取工作账号中</p>
          <p v-else>选择联系人</p>
        </div>
        <template v-else>
          <WorkspaceHistory v-if="pane === 'chat'" :key="`chat:${bindingKey}:${current.id}`" :chat="current" :active="active && !sending && !busy" :send-revision="sendRevision" />
          <WorkspaceProfile v-else :key="`profile:${bindingKey}:${current.id}`" :chat="current" />
          <WorkspaceComposer v-if="ownConversation" v-show="pane === 'chat'" :key="`${bindingKey}:${current.id}`" :enabled="enabled" :busy="sending || busy"
            :capabilities="workspace.capabilities" :receipt="receipt" :error="sendError" @text="submit(sendText, $event)" @image="submit(sendImage, $event)" @emoticons="showCatalog" />
          <div v-else-if="pane === 'chat'" class="wx-work-compose-availability">
            <button v-if="canBind" type="button" class="button button-secondary" :disabled="busy || sending || chatsLoading" @click="selectTarget(current)">启用发送</button>
            <p v-else>当前会话不可发送</p>
          </div>
        </template>
      </section>
    </div>
    <dialog ref="catalog" class="wx-work-catalog" aria-label="表情包">
      <WorkspaceEmoticons v-if="catalogLoaded" title="表情包" :binding-key="bindingKey" :browse-only="!ownConversation" :enabled="enabled"
        :busy="sending || busy" :capabilities="workspace.capabilities" @send="submitEmoticon" />
      <footer class="wx-work-catalog-footer"><button class="wx-work-text-button" type="button" @click="catalog.close()">关闭</button></footer>
    </dialog>
  </div>
</template>
