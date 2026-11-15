<script setup>
/** 边界：组合微信识别专属视图；扫描逻辑、格式化与单项展示由独立模块负责。 */
import { useRouter } from 'vue-router';
import { useInstances } from '../../composables/use-instances.js';
import { usePlatformSelection } from '../../composables/use-platform-selection.js';
import { primeWorkspace } from '../../composables/use-workspace.js';
import { formatTime, formatDuration } from '../../utils/format.js';
import WechatPage from '../../components/WechatPage.vue';
import ScanStats from '../../components/ScanStats.vue';
import ScanToolbar from '../../components/ScanToolbar.vue';
import ScanNotice from '../../components/ScanNotice.vue';
import InstanceRow from '../../components/InstanceRow.vue';
import InstancesEmpty from '../../components/InstancesEmpty.vue';
import '../../styles/page.css';
import '../../styles/instances.css';

const { snapshot, loading, error, query, autoRefresh, filteredInstances, scan } = useInstances();
const router = useRouter();
const { selecting, selectingKey, error: selectionError, select, instanceKey, isWorking } = usePlatformSelection();
async function setAsWork(instance) {
  const workspace = await select(instance);
  if (!workspace) return;
  primeWorkspace(workspace);
  try { await router.push({ name: 'wechat.workspace' }); }
  finally { primeWorkspace(undefined); }
}
</script>

<template>
  <WechatPage title="平台选择器">
    <template #actions>
      <button type="button" class="wx-text-button" :disabled="loading || selecting" @click="scan">{{ loading ? '扫描中' : '重新扫描' }}</button>
    </template>
    <div class="wx-page-scroll">
      <div class="wx-page-pad">
        <ScanStats :snapshot="snapshot" :loading="loading" />
        <ScanNotice :error="error" :warnings="snapshot?.warnings || []" :loading="loading" :has-snapshot="Boolean(snapshot)" @retry="scan" />
        <p v-if="selectionError" class="instance-selection-error" role="alert">{{ selectionError }}</p>

        <section class="instances-panel surface" aria-labelledby="instances-title" :aria-busy="loading">
          <div class="panel-heading"><div class="panel-title"><h2 id="instances-title">实例</h2><span class="result-count">{{ snapshot?.instanceCount ?? '—' }}</span></div></div>
          <ScanToolbar v-model:query="query" v-model:auto-refresh="autoRefresh" />
          <div v-if="loading && !snapshot" class="scan-loading" role="status">扫描中</div>
          <div v-else-if="!snapshot && error" class="scan-initial-error">暂无扫描结果</div>
          <template v-else-if="filteredInstances.length"><div class="instance-columns" aria-hidden="true"><span>账号</span><span>PID</span><span>版本</span><span></span></div><div class="instance-list"><InstanceRow v-for="instance in filteredInstances" :key="instance.id || instance.pid" :instance="instance" :selection-busy="selecting" :selecting="selectingKey === instanceKey(instance)" :working="isWorking(instance)" @select="setAsWork" /></div></template>
          <InstancesEmpty v-else :searching="Boolean(query.trim())" :restricted="Boolean(snapshot?.warnings?.length)" @clear="query = ''" />
          <div v-if="snapshot" class="panel-footer"><span class="scan-time"><span>上次扫描 {{ formatTime(snapshot.scannedAt) }}</span><span v-if="error" class="stale-label">上次结果</span></span><span class="scan-duration">耗时 {{ formatDuration(snapshot.durationMs) }}<span v-if="query.trim()"> · 匹配 {{ filteredInstances.length }} 项</span></span></div>
        </section>

      </div>
    </div>
  </WechatPage>
</template>
