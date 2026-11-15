/** 边界：微信本地设置的独立页面入口。 */
export default {
  path: '/wechat/settings',
  name: 'wechat.settings',
  component: () => import('./SettingsPage.vue'),
  meta: { title: '设置' },
};
