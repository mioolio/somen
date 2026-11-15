<script setup>
/** 边界：当前工作微信的朋友圈首页采集、快照和显式互动。 */
import { computed, ref, shallowRef, watch } from 'vue';
import { workspaceRequest, updateWorkspace } from '../../api/workspace.js';
import { useWorkspace } from '../../composables/use-workspace.js';
import WechatPage from '../../components/WechatPage.vue';
import MomentCard from './MomentCard.vue';
import './moments.css';

const { workspace, bindingKey, loading, refresh, error: workspaceError } = useWorkspace();
const snapshot = ref({ items: [] }), busy = ref(false), error = ref(''), receipt = ref(null), uncertain = ref(false);
const collecting = ref(false);
const authors = shallowRef(new Map());
const hasPosts = computed(() => snapshot.value.items.length > 0);
const knownContacts = computed(() => new Set(workspace.value.contacts.map(contact => contact.id)));
const canInteract = (post, capability) => workspace.value.capabilities[capability] === true
  && !post.deleted && post.interactionSupported && knownContacts.value.has(post.author);

watch(bindingKey, async (binding, _, onCleanup) => {
  snapshot.value = { items: [] };
  error.value = '';
  receipt.value = null;
  uncertain.value = false;
  collecting.value = false;
  authors.value = new Map();
  busy.value = Boolean(binding);
  if (!binding) return;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  try {
    const result = await workspaceRequest('/moments', { signal: controller.signal });
    if (!controller.signal.aborted) snapshot.value = result;
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause.message;
  } finally {
    if (!controller.signal.aborted) busy.value = false;
  }
});

watch([bindingKey, hasPosts], async ([binding, hasItems], _, onCleanup) => {
  if (!binding || !hasItems) return;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  try {
    const { items } = await workspaceRequest('/chats', { signal: controller.signal });
    if (!controller.signal.aborted) authors.value = new Map(items.map(contact => [contact.id, contact]));
  } catch { /* The timeline is usable while contact avatars are unavailable. */ }
});

async function collect(cursor = null) {
  const binding = bindingKey.value;
  busy.value = true;
  collecting.value = cursor === null;
  error.value = '';
  try {
    const result = await updateWorkspace('/moments/collect', { cursor });
    if (binding === bindingKey.value) snapshot.value = result;
  } catch (cause) {
    if (binding === bindingKey.value) error.value = cause.message;
  } finally {
    if (binding === bindingKey.value) {
      busy.value = false;
      collecting.value = false;
    }
  }
}
async function interact(kind, post, content, complete) {
  const binding = bindingKey.value;
  busy.value = true;
  error.value = '';
  receipt.value = null;
  try {
    const result = await updateWorkspace(`/moments/${kind}`, { requestId: crypto.randomUUID(), contactId: post.author, postId: post.postId, ...(kind === 'comment' ? { content } : {}) });
    if (binding !== bindingKey.value) return;
    receipt.value = result;
    uncertain.value = result.status === 'unknown';
    if (result.status === 'submitted') {
      if (kind === 'like') {
        post.likeSubmitted = true;
        await readLike(post, binding);
      } else complete();
    }
  } catch (cause) {
    if (binding !== bindingKey.value) return;
    error.value = cause.message;
    uncertain.value = cause.outcome !== 'not-sent';
  } finally {
    if (binding === bindingKey.value) busy.value = false;
    void refresh();
  }
}
async function readLike(post, binding) {
  try {
    const result = await updateWorkspace('/moments/check-like', { postId: post.postId });
    if (binding !== bindingKey.value) return;
    post.likedBySelf = result.status === 'liked';
    if (result.likes) post.likes = result.likes;
    post.likeResult = post.likedBySelf ? '' : '暂未读到点赞';
  } catch (cause) {
    if (binding === bindingKey.value) post.likeResult = cause.message;
  }
}
async function checkLike(post) {
  const binding = bindingKey.value;
  busy.value = true;
  try { await readLike(post, binding); }
  finally { if (binding === bindingKey.value) busy.value = false; }
}
async function checkDeletion(post) {
  const binding = bindingKey.value;
  busy.value = true;
  post.deletionResult = '';
  try {
    const result = await updateWorkspace('/moments/check-deletion', { postId: post.postId });
    if (binding !== bindingKey.value) return;
    if (result.status === 'deleted') post.deleted = true;
    else post.deletionResult = result.status === 'available' ? '微信仍可查看' : '微信未确认删除';
  } catch (cause) {
    if (binding === bindingKey.value) post.deletionResult = cause.message;
  } finally {
    if (binding === bindingKey.value) busy.value = false;
  }
}
</script>

<template>
  <WechatPage title="朋友圈">
    <template #actions>
      <button type="button" class="wx-text-button" :disabled="workspace.status !== 'active' || busy" @click="collect()">
        {{ collecting ? '采集中' : '采集' }}
      </button>
    </template>
    <div class="wx-page-scroll wx-moments-scroll" :aria-busy="busy || loading" tabindex="0" aria-label="朋友圈动态">
      <div class="wx-page-pad wx-moments-feed">
        <p v-if="error || workspaceError" class="wx-moments-error" role="alert">{{ error || workspaceError }}</p>
        <p v-if="receipt" class="wx-moments-receipt" role="status">{{ receipt.status === 'submitted' ? '已提交' : receipt.status === 'failed' ? '未提交' : '结果未知' }}</p>
        <p v-if="snapshot.source === 'native-timeline-cache'" class="wx-moments-receipt">微信本地缓存</p>
        <div v-if="snapshot.items.length">
          <MomentCard v-for="post in snapshot.items" :key="post.postId" :post="post" :busy="busy || uncertain"
            :author="authors.get(post.author)"
            :can-check-deletion="snapshot.traceEnabled && post.archived && !post.deleted && workspace.status === 'active'"
            :can-like="canInteract(post, 'momentsLike')" :can-comment="canInteract(post, 'momentsComment')"
            @like="interact('like', post)" @check-like="checkLike(post)" @check-deletion="checkDeletion(post)"
            @comment="(content, complete) => interact('comment', post, content, complete)" />
        </div>
        <p v-else class="wx-moments-empty" role="status">{{ busy || loading ? '读取中' : bindingKey ? '暂无记录' : '请先选择工作微信' }}</p>
        <button v-if="snapshot.nextCursor" type="button" class="wx-text-button wx-moments-more" :disabled="workspace.status !== 'active' || busy" @click="collect(snapshot.nextCursor)">加载更多</button>
      </div>
    </div>
  </WechatPage>
</template>
