/** 边界：好友资料独立网页路由。 */
export default {
  path: '/wechat/contacts', name: 'wechat.contacts',
  component: () => import('./ContactsPage.vue'), meta: { title: '好友资料' },
};
