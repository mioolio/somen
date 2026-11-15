<script setup>
/** 边界：展示工作微信的监控状态、Windows 故障证据和本地错误日志。 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { workspaceRequest } from '../../api/workspace.js';
import { formatTime } from '../../utils/format.js';
import WechatPage from '../../components/WechatPage.vue';
import './diagnostics.css';

const diagnostics = shallowRef({ events: [], logStatus: null, tracking: null });
const loading = ref(false);
const error = ref('');
const events = computed(() => [...diagnostics.value.events].reverse());
const tracking = computed(() => diagnostics.value.tracking);
const windowsStatus = {
  pending: '正在查询 Windows 故障记录',
  found: '已找到同一微信进程的 Windows 故障记录',
  missing: '暂无匹配的 Windows 故障记录，退出原因待确认',
  failed: 'Windows 故障记录读取失败',
};
const trackingStatus = { active: '正在跟踪', interrupted: '工作中断', stopped: '已停止', idle: '尚未选择工作微信' };
const exactTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Shanghai' });
const displayTime = value => exactTime.format(new Date(value));
const labels = {
  'workspace.interrupted': '工作中断',
  'workspace.restore.failed': '恢复工作失败',
  'workspace.scan.failed': '检测失败',
  'workspace.select.failed': '选择失败',
  'workspace.select.rejected': '选择未完成',
  'workspace.crash.event': '微信崩溃',
  'workspace.crash.query.failed': '崩溃记录读取失败',
  'send.completed': '发送异常',
  'send.failed': '发送失败',
  'native.action-result': '原生操作异常',
  'native.action-error': '原生操作异常',
  'action.completed': '操作异常',
  'action.failed': '操作失败',
  'native.operation-failed': '原生操作失败',
  'native.sticker-error': '表情包发送异常',
  'native.send-result': '原生发送异常',
  'native.detached': '原生连接断开',
  'native.agent-error': '原生脚本异常',
  'native.worker-error': '原生进程异常',
  'native.worker-exit': '原生进程退出',
  'native.operation-timeout': '原生操作超时',
  'native.initialization-failed': '原生初始化失败',
  'native.initialization-retained': '原生初始化中断',
  'native.worker-unhandled-error': '原生进程未处理异常',
  'native.worker-unhandled-rejection': '原生进程未处理错误',
  'host.exit': '服务退出',
  'host.uncaught': '服务异常',
  'child.exit': '子进程退出',
  'child.error': '子进程异常',
  'sticker-observer.script-error': '表情观察脚本异常',
};
const operations = { text: '文字', image: '图片', sticker: '表情包', sendText: '发送文字', sendImage: '发送图片', sendSticker: '发送表情包', contacts: '读取联系人', stickers: '读取表情包', bindTarget: '绑定联系人', 'bind-target': '绑定联系人', init: '初始化', initialize: '初始化', dispose: '结束会话' };
const statuses = { accepted: '已接受', submitted: '已提交', sent: '已发送', unknown: '结果未知', failed: '失败', started: '已开始', completed: '已完成',
  'operation-start': '操作开始', 'operation-failed': '操作失败', 'send-start': '开始发送', 'send-result': '发送结果', 'target-bound': '联系人已绑定', ready: '已就绪', 'contacts-read': '联系人已读取' };
const phases = { 'gui-queued': '等待界面线程', 'ui-submit': '提交表情包', 'ui-returned': '原生调用返回', 'batch-entry': '进入消息提交', 'batch-observe': '检查提交结果', 'batch-accepted': '客户端已接受', 'batch-unconfirmed': '提交结果未确认', 'send-sticker': '发送表情包' };
Object.assign(operations, { contactProfile: '读取好友资料', receivedStickers: '读取收到表情', prepareReceivedSticker: '准备表情资源', addSticker: '添加表情', emojiAdd: '添加表情', moments: '采集朋友圈', momentsRead: '采集朋友圈', momentsLike: '朋友圈点赞', momentsComment: '朋友圈评论', likeMoment: '朋友圈点赞', commentMoment: '朋友圈评论' });
Object.assign(phases, { queued: '等待执行', 'account-check': '核对账号', service: '取得原生服务', 'resource-check': '检查表情资源', 'resource-prepare': '准备表情资源', 'resource-check-after': '核对表情资源', 'allocate-stage': '创建添加任务', 'source-location': '设置任务来源', stage: '准备添加', start: '启动添加', started: '添加已启动', job: '执行添加', result: '添加结果', 'result-account-check': '核对完成账号' });
const operation = value => operations[value] || value;
const status = value => statuses[value] || value;
const phase = value => phases[value] || value;
async function refresh() {
  if (loading.value) return;
  loading.value = true;
  error.value = '';
  try { diagnostics.value = await workspaceRequest('/diagnostics', { timeout: 10000, signal: lifetime.signal }); }
  catch (cause) { if (!lifetime.signal.aborted) error.value = cause.message; }
  finally { loading.value = false; }
}
const lifetime = new AbortController();
let timer;
onMounted(() => {
  void refresh();
  timer = setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 15000);
});
onBeforeUnmount(() => { clearInterval(timer); lifetime.abort(); });
</script>

<template>
  <WechatPage title="故障跟踪">
    <template #actions>
      <button type="button" class="wx-text-button" :disabled="loading" @click="refresh">{{ loading ? '读取中' : '刷新' }}</button>
    </template>
    <div class="wx-page-scroll">
      <div class="wx-page-pad">
        <p v-if="error" class="wx-diagnostics-error" role="alert">{{ error }}</p>
        <section v-if="tracking" class="wx-tracking surface" aria-label="当前跟踪">
          <div class="wx-tracking-status" :data-status="tracking.status"><strong>{{ trackingStatus[tracking.status] }}</strong></div>
          <dl v-if="tracking.pid" class="wx-tracking-meta">
            <div><dt>PID</dt><dd>{{ tracking.pid }}</dd></div>
            <div v-if="tracking.version"><dt>版本</dt><dd>{{ tracking.version }}</dd></div>
            <div v-if="tracking.lastCheckedAt"><dt>最近检测</dt><dd>{{ displayTime(tracking.lastCheckedAt) }}</dd></div>
            <div v-if="tracking.exitObservedAt"><dt>发现中断</dt><dd>{{ displayTime(tracking.exitObservedAt) }}</dd></div>
          </dl>
          <p v-if="tracking.reason?.message">{{ tracking.reason.message }}</p>
          <p v-if="windowsStatus[tracking.crashQuery.status]" class="wx-tracking-windows">{{ windowsStatus[tracking.crashQuery.status] }}</p>
        </section>
        <section class="wx-diagnostics-records surface" :aria-busy="loading">
          <h2>错误记录</h2>
          <div v-if="diagnostics.logStatus && !diagnostics.logStatus.available" class="wx-diagnostics-status unavailable">日志不可写</div>
          <ol v-if="events.length" class="wx-diagnostics-list">
            <li v-for="(event, index) in events" :key="`${event.at}-${index}`">
              <time>{{ displayTime(event.time || event.at) }}</time>
              <div class="wx-diagnostics-event">
                <strong>{{ labels[event.type] || event.type }}</strong>
                <dl>
                  <div v-if="event.pid"><dt>PID</dt><dd>{{ event.pid }}</dd></div>
                  <div v-if="event.version"><dt>版本</dt><dd>{{ event.version }}</dd></div>
                  <div v-if="event.faultModule"><dt>模块</dt><dd><code>{{ event.faultModule }}</code></dd></div>
                  <div v-if="event.code || event.errorCode"><dt>{{ event.type === 'workspace.crash.event' || event.errorCode ? '异常码' : '代码' }}</dt><dd><code>{{ event.code || event.errorCode }}</code></dd></div>
                  <div v-if="event.faultOffset"><dt>偏移</dt><dd><code>{{ event.faultOffset }}</code></dd></div>
                  <div v-if="event.eventId"><dt>Windows 事件</dt><dd>{{ event.eventId }}</dd></div>
                  <div v-if="event.exitCode != null"><dt>退出码</dt><dd><code>{{ event.exitCode }}</code></dd></div>
                  <div v-if="event.agent"><dt>原生脚本</dt><dd><code>{{ event.agent }}<template v-if="event.lineNumber">:{{ event.lineNumber }}<template v-if="event.columnNumber">:{{ event.columnNumber }}</template></template></code></dd></div>
                  <div v-if="event.agentSha256" class="wx-diagnostics-wide"><dt>脚本散列</dt><dd><code>{{ event.agentSha256 }}</code></dd></div>
                  <div v-if="event.nativeCode != null"><dt>原生码</dt><dd><code>{{ event.nativeCode }}</code></dd></div>
                  <div v-if="event.operation || event.kind"><dt>操作</dt><dd>{{ operation(event.operation || event.kind) }}</dd></div>
                  <div v-if="event.status"><dt>结果</dt><dd>{{ status(event.status) }}</dd></div>
                  <div v-if="event.phase"><dt>阶段</dt><dd>{{ phase(event.phase) }}</dd></div>
                  <div v-if="event.reason"><dt>断开状态</dt><dd><code>{{ event.reason }}</code></dd></div>
                  <div v-if="event.crashed"><dt>进程</dt><dd>意外退出</dd></div>
                  <div v-if="event.frames?.length" class="wx-diagnostics-wide"><dt>代码位置</dt><dd><code>{{ event.frames.join(' · ') }}</code></dd></div>
                  <div v-if="event.lastOperation" class="wx-diagnostics-wide"><dt>故障前最近操作</dt><dd>{{ operation(event.lastOperation) }}<span v-if="event.lastOperationStatus"> · {{ status(event.lastOperationStatus) }}</span><time v-if="event.lastOperationAt"> · {{ formatTime(event.lastOperationAt, true) }}</time></dd></div>
                </dl>
              </div>
            </li>
          </ol>
          <p v-else class="wx-diagnostics-empty">{{ loading ? '加载中' : '暂无错误' }}</p>
        </section>
      </div>
    </div>
  </WechatPage>
</template>
