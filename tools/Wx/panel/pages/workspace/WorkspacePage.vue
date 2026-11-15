<script setup>
/** 边界：当前工作账号的会话、资料和发送视图；选择会话只改变阅读对象。 */
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ArrowLeft, MessageCircle, Smile, UserRound } from 'lucide-vue-next';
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
const catalog = ref(null);
const catalogLoaded = ref(false);
const sendRevision = ref(0);
const { workspace, loading, busy, error, connected, canSend, bindingKey, refresh, selectTarget } = useWorkspace();
const { chats, selected, current, loading: chatsLoading, error: chatsError, load } = useWorkChats(bindingKey);
const ownConversation = computed(() => Boolean(current.value && workspace.value.target?.id === current.value.id));
const active = computed(() => connected.value && workspace.value.status === 'active');
const readyForCurrent = computed(() => ownConversation.value && canSend.value);
const canBind = computed(() => active.value && current.value?.isFriend && !ownConversation.value
  && chats.value.filter(contact => contact.isFriend).length === 1);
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
    <div class="wx-work-grid surface" :class="{ 'has-conversation': current }">
      <WorkspaceContacts :key="bindingKey" :chats="chats" :selected="selected" :loading="loading || chatsLoading" :error="chatsError"
        @refresh="bindingKey ? load(true) : refresh()" @select="selected = $event" />
      <section class="wx-work-right" aria-label="工作">
        <header class="wx-work-heading">
          <button v-if="current" class="wx-work-icon-button wx-work-mobile-back" type="button" aria-label="返回联系人" @click="selected = ''"><ArrowLeft :size="18" /></button>
          <h1>{{ current ? current.displayName : '工作' }}</h1>
          <div class="wx-work-actions">
            <template v-if="current">
              <button type="button" class="wx-work-icon-button" :aria-pressed="pane === 'chat'" aria-label="聊天" title="聊天" @click="pane = 'chat'"><MessageCircle :size="19" /></button>
              <button type="button" class="wx-work-icon-button" :aria-pressed="pane === 'profile'" aria-label="资料" title="资料" @click="pane = 'profile'"><UserRound :size="19" /></button>
            </template>
            <button v-if="!ownConversation || pane !== 'chat'" type="button" class="wx-work-icon-button" :disabled="!bindingKey" aria-label="表情包" title="表情包" @click="showCatalog"><Smile :size="19" /></button>
          </div>
        </header>
        <div v-if="!current" class="wx-work-placeholder">
          <MessageCircle :size="38" :stroke-width="1.4" />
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
      <button class="wx-work-icon-button wx-work-catalog-close" type="button" aria-label="关闭表情包" title="关闭表情包" @click="catalog.close()">×</button>
      <WorkspaceEmoticons v-if="catalogLoaded" title="表情包" :binding-key="bindingKey" :browse-only="!ownConversation" :enabled="enabled"
        :busy="sending || busy" :capabilities="workspace.capabilities" @send="submitEmoticon" />
    </dialog>
  </div>
</template>
