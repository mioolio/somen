/** 边界：读取工作账号的联系人和最近聊天，浏览选择独立于发送目标。 */
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { workspaceRequest } from '../api/workspace.js';

export function useWorkChats(bindingKey) {
  const chats = shallowRef([]);
  const recentIds = shallowRef([]);
  const savedRecent = shallowRef([]);
  const selfAvatarUrl = ref('');
  const selected = ref('');
  const loading = ref(false);
  const recentLoading = ref(false);
  const error = ref('');
  const recentError = ref('');
  const contactsById = computed(() => new Map([...savedRecent.value, ...chats.value].map(contact => [contact.id, contact])));
  const current = computed(() => contactsById.value.get(selected.value));
  const recent = computed(() => recentIds.value.map(id => contactsById.value.get(id)).filter(Boolean));
  let controller;
  let recentController;
  let recentRevision = 0;
  let directoryReady = false;

  async function readSavedRecent(signal, revision, refresh = false) {
    try {
      const saved = await workspaceRequest('/chats/recent', { signal });
      if (signal.aborted || saved.bindingKey !== bindingKey.value || (!refresh && directoryReady)) return;
      savedRecent.value = saved.items;
      if (!directoryReady) selfAvatarUrl.value = saved.selfAvatarUrl;
      if (recentRevision === revision) recentIds.value = saved.recentIds;
    } catch (cause) {
      if (refresh && !signal.aborted) recentError.value = cause.message;
    }
  }

  async function refreshRecent(manual = false) {
    recentController?.abort();
    if (!bindingKey.value) { recentLoading.value = false; return; }
    const request = new AbortController();
    recentController = request;
    recentError.value = '';
    recentLoading.value = true;
    try {
      await readSavedRecent(request.signal, recentRevision, manual);
    } finally {
      if (!request.signal.aborted) recentLoading.value = false;
    }
  }

  async function load(refresh = false) {
    controller?.abort();
    if (!bindingKey.value) { loading.value = false; return; }
    const request = new AbortController();
    controller = request;
    const revision = recentRevision;
    loading.value = true;
    error.value = '';
    recentError.value = '';
    try {
      const result = await workspaceRequest(`/chats${refresh ? '?refresh=1' : ''}`, { signal: request.signal });
      if (request.signal.aborted) return;
      directoryReady = true;
      chats.value = result.items;
      savedRecent.value = result.recentItems ?? [];
      selfAvatarUrl.value = result.selfAvatarUrl;
      if (recentRevision === revision) recentIds.value = result.recentIds ?? [];
      if (!contactsById.value.has(selected.value)) selected.value = '';
    } catch (cause) {
      if (!request.signal.aborted) error.value = cause.message;
    } finally {
      if (!request.signal.aborted) loading.value = false;
    }
  }

  async function touchRecent(contactId) {
    const revision = ++recentRevision;
    recentError.value = '';
    try {
      const result = await workspaceRequest('/chats/recent', { method: 'POST', body: { contactId, bindingKey: bindingKey.value } });
      if (revision === recentRevision) recentIds.value = result.recentIds;
    } catch (cause) {
      if (revision === recentRevision) recentError.value = cause.message;
    }
  }

  watch(bindingKey, () => {
    recentRevision++;
    directoryReady = false;
    chats.value = [];
    recentIds.value = [];
    savedRecent.value = [];
    selfAvatarUrl.value = '';
    selected.value = '';
    error.value = '';
    recentError.value = '';
    void refreshRecent();
    void load();
  }, { immediate: true });
  onBeforeUnmount(() => { recentRevision++; controller?.abort(); recentController?.abort(); });
  return { chats, recent, selfAvatarUrl, selected, current, loading, error, recentLoading, recentError,
    load, refreshRecent: () => refreshRecent(true), touchRecent };
}
