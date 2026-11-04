/** 边界：好友列表和选中好友；不选择工作实例、不执行发送或朋友圈互动。 */
import { ref, onMounted } from 'vue';
import { workspaceRequest } from '../api/workspace.js';

export function useContacts() {
  const contacts = ref([]), contactId = ref(''), loading = ref(false), error = ref('');
  async function load({ refresh = false } = {}) {
    loading.value = true; error.value = '';
    try {
      const result = await workspaceRequest(`/contacts${refresh ? '?refresh=1' : ''}`, { timeout: 25000 });
      contacts.value = result.items;
      if (!result.items.some(row => row.id === contactId.value)) contactId.value = result.items.length === 1 ? result.items[0].id : '';
    } catch (cause) { error.value = cause.message; }
    finally { loading.value = false; }
  }
  onMounted(() => load());
  return { contacts, contactId, loading, error, load };
}
