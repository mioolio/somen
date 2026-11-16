/**
 * 边界：单次发送请求与回执展示。无重发、定时发送或消息持久化。
 * 未确认结果锁住后续发送；已提交表示原生调用结束，可发送新的草稿。
 */
import { ref, shallowRef, computed, watch } from 'vue';
import { updateWorkspace } from '../api/workspace.js';

export function useWorkspaceSend({ workspace, canSend, bindingKey, sendScope, refresh }) {
  const sending = ref(false);
  const receipt = ref(null);
  const receiptScope = shallowRef(null);
  const error = ref('');
  const uncertain = ref(false);
  const enabled = computed(() => canSend.value && Boolean(sendScope.value) && !sending.value && !uncertain.value);
  watch(bindingKey, () => { receipt.value = null; receiptScope.value = null; error.value = ''; uncertain.value = false; });
  watch(() => workspace.value.lastReceipt, value => {
    if (!value || value.requestId !== receipt.value?.requestId) return;
    if (value.status === 'sent' || value.status === 'submitted' || value.status === 'failed') {
      receipt.value = { ...value, kind: receipt.value.kind };
      uncertain.value = false;
      if (value.status !== 'failed') error.value = '';
    }
  });
  async function send(path, payload, scope = sendScope.value) {
    const current = sendScope.value;
    if (!enabled.value || !scope || scope.targetKey !== current.targetKey ||
        scope.bindingKey !== current.bindingKey || scope.contactId !== current.contactId) return false;
    const capability = ({ '/send/text': 'text', '/send/image': 'image', '/send/emoticon': 'emoticon', '/send/sticker': 'sticker' })[path];
    if (workspace.value.capabilities?.[capability] !== true) return false;
    const requestId = crypto.randomUUID();
    const account = scope.bindingKey;
    sending.value = true;
    error.value = '';
    receipt.value = { requestId, status: 'pending', kind: capability };
    receiptScope.value = scope;
    try {
      const result = await updateWorkspace(path, { ...payload, requestId, bindingKey: account, contactId: scope.contactId, targetKey: scope.targetKey });
      if (account !== bindingKey.value) return false;
      const responseReceipt = result.receipt || result;
      const status = ['sent', 'submitted', 'unknown', 'failed'].includes(responseReceipt.status) ? responseReceipt.status : 'unknown';
      receipt.value = { ...responseReceipt, requestId, status, kind: capability };
      uncertain.value = status === 'unknown';
      return status === 'sent' || status === 'submitted';
    } catch (failure) {
      if (account !== bindingKey.value) return false;
      const unknown = failure.outcome !== 'not-sent';
      error.value = failure.message || '发送未完成';
      receipt.value = { requestId, status: unknown ? 'unknown' : 'failed', kind: capability };
      uncertain.value = unknown;
      return false;
    } finally {
      sending.value = false;
      await refresh();
    }
  }
  return {
    sending, receipt, receiptScope, error, uncertain, enabled,
    sendText: (content, scope) => send('/send/text', { content }, scope),
    sendImage: (image, scope) => send('/send/image', image, scope),
    sendEmoticon: (selection, scope) => {
      const { emoticonId, kind } = typeof selection === 'string' ? { emoticonId: selection } : selection || {};
      if (typeof emoticonId !== 'string' || !emoticonId.trim() || (kind !== undefined && !['emoji', 'sticker'].includes(kind))) return Promise.resolve(false);
      return send(kind === 'sticker' ? '/send/sticker' : '/send/emoticon', { emoticonId }, scope);
    },
  };
}
