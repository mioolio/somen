/** 边界：微信工作网页的独立入口，仅按需加载本目录页面。 */
export default {
  path: '/wechat/workspace',
  alias: ['/wechat/chats', '/wechat/contacts', '/wechat/emoticons'],
  name: 'wechat.workspace',
  component: () => import('./WorkspacePage.vue'),
  meta: { title: '工作', fillContent: true },
};
