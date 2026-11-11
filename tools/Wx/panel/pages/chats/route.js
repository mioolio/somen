/** 边界：微信聊天记录页面入口。 */
export default {
  path: '/wechat/chats',
  name: 'wechat.chats',
  component: () => import('./ChatsPage.vue'),
  meta: { title: '聊天记录' },
};
