/** 边界：好友列表和选中好友；不选择工作实例、不执行发送或朋友圈互动。 */
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { workspaceRequest } from '../api/workspace.js';

export function useContacts() {
  const contacts = ref([]), contactId = ref(''), loading = ref(false), error = ref('');
  let request;
  async function load({ refresh = false } = {}) {
    if (loading.value) return;
    request = new AbortController();
    loading.value = true; error.value = '';
    try {
      const result = await workspaceRequest(`/contacts${refresh ? '?refresh=1' : ''}`, { signal: request.signal, timeout: 25000 });
      contacts.value = result.items;
      if (!result.items.some(row => row.id === contactId.value)) contactId.value = result.items.length === 1 ? result.items[0].id : '';
    } catch (cause) { if (!request.signal.aborted) error.value = cause.message; }
    finally { loading.value = false; }
  }
  onMounted(() => load());
  onBeforeUnmount(() => request?.abort());
  return { contacts, contactId, loading, error, load };
}
