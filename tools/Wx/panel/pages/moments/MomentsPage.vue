<script setup>
/** 边界：指定好友朋友圈采集、快照和显式互动；每个写操作只提交一个请求编号。 */
import { ref, watch } from 'vue';
import { workspaceRequest, updateWorkspace, readWorkspace } from '../../api/workspace.js';
import { useContacts } from '../../composables/use-contacts.js';
import ContactPicker from '../../components/ContactPicker.vue';
import MomentCard from './MomentCard.vue';
import './moments.css';
const { contacts, contactId, loading, error: listError } = useContacts();
const snapshot = ref({ items: [] }), busy = ref(false), error = ref(''), receipt = ref(null), capabilities = ref({}), uncertain = ref(false);
let revision = 0;
async function load() {
  const current = ++revision; snapshot.value = { items: [] }; error.value = ''; busy.value = false;
  if (!uncertain.value) receipt.value = null;
  if (!contactId.value) return;
  busy.value = true;
  try {
    const [data, state] = await Promise.all([workspaceRequest(`/moments?contactId=${encodeURIComponent(contactId.value)}`), readWorkspace()]);
    if (current === revision) { snapshot.value = data; capabilities.value = (state.workspace || state).capabilities; }
  } catch (cause) { if (current === revision) error.value = cause.message; }
  finally { if (current === revision) busy.value = false; }
}
async function collect(cursor = null) {
  busy.value = true; error.value = '';
  try { snapshot.value = await updateWorkspace('/moments/collect', { contactId: contactId.value, cursor }); }
  catch (cause) { error.value = cause.message; }
  finally { busy.value = false; }
}
async function interact(kind, post, content, complete) {
  busy.value = true; error.value = ''; receipt.value = null;
  try {
    receipt.value = await updateWorkspace(`/moments/${kind}`, { requestId: crypto.randomUUID(), contactId: contactId.value, postId: post.postId, ...(kind === 'comment' ? { content } : {}) });
    uncertain.value = receipt.value.status === 'unknown';
    if (receipt.value.status === 'submitted') {
      if (kind === 'like') post.likeSubmitted = true;
      else complete();
    }
  } catch (cause) { error.value = cause.message; uncertain.value = cause.outcome !== 'not-sent'; }
  finally { busy.value = false; }
}
watch(contactId, load);
</script>

<template>
  <div class="wx-moments-page">
    <header class="wx-moments-heading"><h1>朋友圈</h1></header>
    <div class="wx-moments-toolbar"><ContactPicker v-model="contactId" :contacts="contacts" :disabled="loading || busy" /><button class="button button-primary" :disabled="!contactId || busy" @click="collect()">采集</button><button v-if="snapshot.nextCursor" class="button button-secondary" :disabled="busy" @click="collect(snapshot.nextCursor)">更多</button></div>
    <p v-if="error || listError" class="wx-moments-error" role="alert">{{ error || listError }}</p>
    <p v-if="receipt" class="wx-moments-receipt" role="status">{{ receipt.status === 'submitted' ? '已提交' : receipt.status === 'failed' ? '未提交' : '结果未知' }}</p>
    <div v-if="snapshot.items.length" class="wx-moments-list"><MomentCard v-for="post in snapshot.items" :key="post.postId" :post="post" :busy="busy || uncertain" :can-like="capabilities.momentsLike === true && post.interactionSupported !== false" :can-comment="capabilities.momentsComment === true && post.interactionSupported !== false" @like="interact('like', post)" @comment="(content, complete) => interact('comment', post, content, complete)" /></div>
    <p v-else class="wx-moments-empty">{{ busy || loading ? '读取中' : '暂无记录' }}</p>
  </div>
</template>
