/** 边界：表情包网页的独立入口，仅按需加载本目录页面。 */
export default {
  path: '/wechat/emoticons',
  name: 'wechat.emoticons',
  component: () => import('./EmoticonsPage.vue'),
  meta: { title: '表情包' },
};
