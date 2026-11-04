<script setup>
/** 边界：按好友读取收到的表情并显式添加；复用既有目录和发送逻辑，不展示原生标识或自动重试。 */
import { ref, computed, watch } from 'vue';
import { RefreshCw } from 'lucide-vue-next';
import { workspaceRequest, updateWorkspace } from '../../api/workspace.js';
import { useContacts } from '../../composables/use-contacts.js';
import { useWorkspace } from '../../composables/use-workspace.js';
import { useWorkspaceSend } from '../../composables/use-workspace-send.js';
import ContactPicker from '../../components/ContactPicker.vue';
import WorkspaceEmoticons from '../../components/WorkspaceEmoticons.vue';
import { formatTime } from '../../utils/format.js';
import '../../styles/workspace.css';
import '../../styles/workspace-messages.css';
import './emoticons.css';

const { contacts, contactId, loading: contactsLoading, error: contactsError, load: loadContacts } = useContacts();
const { workspace, busy, canSend, bindingKey, refresh, error: workspaceError } = useWorkspace();
const { sending, receipt: sendReceipt, error: sendError, enabled, sendEmoticon } = useWorkspaceSend({ workspace, canSend, bindingKey, refresh });
const items = ref([]), loading = ref(false), receivedLoaded = ref(false), adding = ref(''), error = ref(''), receipt = ref(null), uncertain = ref(false);
const submitted = ref(new Set()), catalogRevision = ref(0);
const sendEnabled = computed(() => enabled.value && workspace.value.target?.id === contactId.value);
const addStatus = computed(() => ({ submitted: '已提交添加', added: '已添加', unknown: '添加结果未知', failed: '添加失败' })[receipt.value?.status] || '');
const sendStatus = computed(() => ({ submitted: '已提交发送', sent: '已发送', unknown: '发送结果未知', failed: '发送失败' })[sendReceipt.value?.status] || '');
let revision = 0;
async function readReceived() {
  const current = ++revision; items.value = []; error.value = ''; loading.value = false;
  if (!contactId.value) return;
  loading.value = true; receivedLoaded.value = true;
  try {
    const result = await workspaceRequest(`/emoticons/received?contactId=${encodeURIComponent(contactId.value)}`, { timeout: 25000 });
    if (current === revision) items.value = result.items;
  } catch (cause) { if (current === revision) error.value = cause.message; }
  finally { if (current === revision) loading.value = false; }
}
async function add(item) {
  if (adding.value || uncertain.value || item.alreadyAdded || submitted.value.has(item.sourceId) || !item.hasNativeSource) return;
  adding.value = item.sourceId; error.value = ''; receipt.value = null;
  try {
    receipt.value = await updateWorkspace('/emoticons/add', { requestId: crypto.randomUUID(), sourceId: item.sourceId, contactId: contactId.value });
    uncertain.value = receipt.value.status === 'unknown';
    if (['submitted', 'added'].includes(receipt.value.status)) {
      submitted.value.add(item.sourceId);
      catalogRevision.value++;
    }
  } catch (cause) {
    error.value = cause.message;
    uncertain.value = cause.outcome !== 'not-sent';
    receipt.value = { status: uncertain.value ? 'unknown' : 'failed' };
  } finally { adding.value = ''; }
}
watch(contactId, () => { revision++; items.value = []; error.value = ''; receivedLoaded.value = false; });
</script>

<template>
  <div class="wx-emoticons-page">
    <header class="wx-emoticons-heading"><h1>表情包</h1><button class="button button-secondary" :disabled="contactsLoading || loading || Boolean(adding) || sending" @click="loadContacts({ refresh: true })"><RefreshCw :size="16" />刷新好友</button></header>
    <div class="wx-emoticons-toolbar"><ContactPicker v-model="contactId" :contacts="contacts" :disabled="contactsLoading || loading || Boolean(adding) || sending" /><button class="button button-secondary" :disabled="!contactId || loading || Boolean(adding)" @click="readReceived"><RefreshCw :size="15" :class="{ spinning: loading }" />读取表情</button></div>
    <p v-if="error || contactsError || workspaceError" class="wx-emoticons-error" role="alert">{{ error || contactsError || workspaceError }}</p>
    <section v-if="contactId && receivedLoaded" class="wx-emoticons-received surface" :aria-busy="loading">
      <h2>收到的表情</h2>
      <ul v-if="items.length"><li v-for="item in items" :key="item.sourceId"><div><strong>{{ item.title || '表情包' }}</strong><time v-if="item.createdAt">{{ formatTime(item.createdAt, true) }}</time></div><button class="button button-secondary" :disabled="Boolean(adding) || uncertain || item.alreadyAdded || submitted.has(item.sourceId) || !item.hasNativeSource" @click="add(item)">{{ adding === item.sourceId ? '添加中' : item.alreadyAdded ? '已添加' : submitted.has(item.sourceId) ? '已提交' : '添加' }}</button></li></ul>
      <p v-else class="wx-emoticons-empty" :role="loading ? 'status' : undefined">{{ loading ? '读取中' : '暂无收到的表情' }}</p>
      <p v-if="addStatus" class="wx-emoticons-receipt" role="status">{{ addStatus }}</p>
    </section>
    <div class="wx-emoticons-catalog">
      <p v-if="contactId && workspace.target?.id === contactId" class="wx-emoticons-recipient">发送给 {{ workspace.target.displayName }}</p>
      <WorkspaceEmoticons :key="catalogRevision" title="表情目录" :enabled="sendEnabled" :busy="sending || busy || Boolean(adding)" :capabilities="workspace.capabilities" :binding-key="bindingKey" @send="sendEmoticon" />
      <p v-if="sendError" class="wx-emoticons-error" role="alert">{{ sendError }}</p>
      <p v-if="sendStatus" class="wx-emoticons-receipt" role="status">{{ sendStatus }}</p>
    </div>
  </div>
</template>
