/**
 * 边界：已选实例的联系人和监控状态生命周期，不选择实例或执行发送。
 * 同一时刻仅有一次联系人操作；操作时废弃旧轮询，页面隐藏时暂停轮询。
 */
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { readWorkspace, updateWorkspace } from '../api/workspace.js';

const emptyWorkspace = () => ({ binding: null, status: 'idle', contacts: [], target: null, capabilities: {} });
let pendingSelection;
// 实例选择的响应可直接用于本次工作页导航，避免往返再取同一快照。
export function primeWorkspace(value) { pendingSelection = value; }

export function useWorkspace() {
  const initial = pendingSelection;
  pendingSelection = undefined;
  const workspace = ref(initial ? { ...emptyWorkspace(), ...initial } : emptyWorkspace());
  const loading = ref(!initial);
  const busy = ref(false);
  const readError = ref('');
  const actionError = ref('');
  const error = computed(() => actionError.value || readError.value);
  const connected = ref(Boolean(initial));
  let controller;
  let requestVersion = 0;
  let disposed = false;
  let timer;
  let refreshing = false;

  function accept(payload) {
    const value = payload.workspace || payload;
    if (!value || typeof value.status !== 'string') throw new Error('工作状态无效');
    const next = { ...emptyWorkspace(), ...value };
    const previous = workspace.value.capabilities;
    const capabilities = Object.entries(next.capabilities);
    // 常规轮询只有检查时间变化时，避免重新渲染表情目录的发送按钮。
    if (capabilities.length === Object.keys(previous).length && capabilities.every(([key, enabled]) => previous[key] === enabled)) {
      next.capabilities = previous;
    }
    workspace.value = next;
    connected.value = true;
  }
  async function refresh({ clearErrors = false } = {}) {
    if (busy.value || disposed || refreshing) return;
    refreshing = true;
    if (clearErrors) actionError.value = '';
    controller?.abort();
    controller = new AbortController();
    const version = ++requestVersion;
    try {
      const payload = await readWorkspace(controller.signal);
      if (disposed || version !== requestVersion) return;
      accept(payload);
      readError.value = '';
    } catch (failure) {
      if (disposed || version !== requestVersion) return;
      readError.value = failure.message || '读取失败';
      connected.value = false;
    } finally {
      refreshing = false;
      if (!disposed && version === requestVersion) loading.value = false;
    }
  }
  async function change(path, body) {
    if (busy.value || disposed) return;
    busy.value = true;
    actionError.value = '';
    controller?.abort();
    requestVersion++;
    let accepted = false;
    try {
      const payload = await updateWorkspace(path, body);
      if (!disposed && (payload.workspace || typeof payload.status === 'string')) {
        accept(payload);
        accepted = true;
        loading.value = false;
        readError.value = '';
      }
    } catch (failure) {
      if (!disposed) actionError.value = failure.message || '操作未完成';
    } finally {
      busy.value = false;
      if (!disposed && !accepted) await refresh();
    }
  }
  const canSend = computed(() => connected.value && workspace.value.status === 'active' && Boolean(workspace.value.target?.id) && !busy.value);
  const bindingKey = computed(() => {
    const binding = workspace.value.binding;
    return binding ? `${binding.pid}:${binding.startedAt}:${binding.accountId}` : '';
  });
  onMounted(() => {
    if (!initial) void refresh();
    timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 5000);
  });
  onBeforeUnmount(() => { disposed = true; controller?.abort(); requestVersion++; clearInterval(timer); });
  return {
    workspace, loading, busy, error, connected, canSend, bindingKey, refresh,
    selectTarget: contact => change('/workspace/target', { contactId: contact.id, bindingKey: bindingKey.value }),
  };
}
