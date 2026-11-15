/** 边界：按当前工作账号读取统一联系人快照；返回浏览对象，独立于发送目标。 */
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { workspaceRequest } from '../api/workspace.js';

export function useWorkChats(bindingKey) {
  const chats = shallowRef([]);
  const selected = ref('');
  const loading = ref(false);
  const error = ref('');
  const current = computed(() => chats.value.find(contact => contact.id === selected.value));
  let controller;

  async function load(refresh = false) {
    controller?.abort();
    if (!bindingKey.value) { loading.value = false; return; }
    const request = new AbortController();
    controller = request;
    loading.value = true;
    error.value = '';
    try {
      const { items } = await workspaceRequest(`/chats${refresh ? '?refresh=1' : ''}`, { signal: request.signal });
      if (request.signal.aborted) return;
      chats.value = items;
      if (!items.some(contact => contact.id === selected.value)) selected.value = '';
    } catch (cause) {
      if (!request.signal.aborted) error.value = cause.message;
    } finally {
      if (!request.signal.aborted) loading.value = false;
    }
  }

  watch(bindingKey, () => {
    chats.value = [];
    selected.value = '';
    error.value = '';
    void load();
  }, { immediate: true });
  onBeforeUnmount(() => controller?.abort());
  return { chats, selected, current, loading, error, load };
}
