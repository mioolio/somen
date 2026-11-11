/** 边界：微信检测日志的独立网页入口，仅按需加载本目录页面。 */
export default {
  path: '/wechat/diagnostics',
  name: 'wechat.diagnostics',
  component: () => import('./DiagnosticsPage.vue'),
  meta: { title: '错误日志' },
};
