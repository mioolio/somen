/** 边界：平台选择器的独立网页入口，仅按需加载本目录页面。 */
export default {
  path: '/wechat',
  name: 'wechat.instances',
  component: () => import('./InstancesPage.vue'),
  meta: { title: '平台选择器' },
};
