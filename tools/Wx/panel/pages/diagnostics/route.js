/** 边界：微信故障跟踪入口。 */
export default {
  path: '/wechat/diagnostics',
  name: 'wechat.diagnostics',
  component: () => import('./DiagnosticsPage.vue'),
  meta: { title: '故障跟踪' },
};
