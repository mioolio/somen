/** 边界：只加载服务端真实表情列表与搜索结果，取消过期搜索，不生成演示表情。 */
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { workspaceRequest } from '../api/workspace.js';
import { normalizeEmoticonCatalog } from '../utils/emoticon-catalog.js';

export function useEmoticons(bindingKey) {
  const query = ref('');
  const groupId = ref('');
  const groups = ref([]);
  const items = ref([]);
  const supported = ref(false);
  const loading = ref(false);
  const error = ref('');
  const message = ref('');
  let controller, timer;
  let disposed = false;
  let version = 0;
  async function load({ refresh = false } = {}) {
    clearTimeout(timer);
    controller?.abort();
    const current = ++version;
    if (!bindingKey.value) { loading.value = false; return; }
    controller = new AbortController();
    loading.value = true;
    error.value = '';
    try {
      const result = await workspaceRequest(`/emoticons?query=${encodeURIComponent(query.value.trim())}${refresh ? '&refresh=1' : ''}`, { signal: controller.signal, timeout: 15000 });
      if (disposed || version !== current) return;
      const catalog = normalizeEmoticonCatalog(result);
      items.value = catalog.items;
      groups.value = catalog.groups;
      if (!catalog.groups.some(group => group.id === groupId.value)) groupId.value = '';
      supported.value = result.supported === true;
      message.value = result.message || '';
    } catch (failure) {
      if (disposed || version !== current) return;
      items.value = [];
      groups.value = [];
      supported.value = false;
      error.value = failure.message || '表情读取失败';
    } finally { if (!disposed && version === current) loading.value = false; }
  }
  watch(query, () => { clearTimeout(timer); timer = setTimeout(load, 300); }, { flush: 'sync' });
  watch(bindingKey, () => {
    items.value = []; groups.value = []; groupId.value = ''; query.value = '';
    supported.value = false; message.value = ''; error.value = ''; void load();
  });
  onMounted(() => load());
  onBeforeUnmount(() => { disposed = true; version++; controller?.abort(); clearTimeout(timer); });
  const filteredItems = computed(() => items.value.filter(item => !groupId.value || item.groupId === groupId.value));
  return { query, groupId, groups, items: filteredItems, supported, loading, error, message, load };
}
