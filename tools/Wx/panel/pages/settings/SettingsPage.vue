<script setup>
/** 边界：编辑本机留痕设置并提供故障跟踪入口。 */
import { onMounted, ref } from 'vue';
import { ChevronRight } from 'lucide-vue-next';
import { workspaceRequest, updateWorkspace } from '../../api/workspace.js';
import WechatPage from '../../components/WechatPage.vue';

const settings = ref(null);
const busy = ref(false);
const error = ref('');
async function load() {
  busy.value = true;
  error.value = '';
  try { settings.value = await workspaceRequest('/settings'); }
  catch (cause) { error.value = cause.message; }
  finally { busy.value = false; }
}
async function toggle(event) {
  const traceEnabled = event.target.checked;
  event.target.checked = settings.value.traceEnabled;
  busy.value = true;
  error.value = '';
  try { settings.value = await updateWorkspace('/settings', { traceEnabled }); }
  catch (cause) { error.value = cause.message; }
  finally { busy.value = false; }
}
onMounted(load);
</script>

<template>
  <WechatPage title="设置">
    <div class="wx-page-scroll">
      <div class="wx-page-pad wx-settings">
        <div class="surface wx-settings-panel">
          <label v-if="settings" class="wx-settings-row">
            <span><strong>留痕记录</strong><small>在本机保存已读取的消息和朋友圈，用于查看撤回或删除前的内容。</small></span>
            <input type="checkbox" role="switch" :checked="settings.traceEnabled" :disabled="busy" @change="toggle" />
          </label>
          <p v-else-if="busy" class="wx-settings-row" role="status">读取中</p>
          <button v-else class="wx-text-button" type="button" @click="load">重试</button>
          <RouterLink to="/wechat/diagnostics" class="wx-settings-row"><span>故障跟踪</span><ChevronRight :size="16" /></RouterLink>
          <p v-if="error" class="wx-settings-error" role="alert">{{ error }}</p>
        </div>
      </div>
    </div>
  </WechatPage>
</template>

<style scoped>
.wx-settings { width: min(100%, 720px); }
.wx-settings-panel { padding: 0 18px; }
.wx-settings-row { display: flex; min-height: 63px; align-items: center; justify-content: space-between; margin: 0; padding-block: 12px; gap: 14px; }
.wx-settings-row + .wx-settings-row { border-top: 1px solid var(--color-border); }
.wx-settings-row small { display: block; margin-top: 4px; color: var(--color-muted); font-size: 12px; }
.wx-settings-row input { flex-shrink: 0; width: 20px; height: 20px; accent-color: var(--color-primary); }
.wx-settings-error { color: var(--color-danger); }
</style>
