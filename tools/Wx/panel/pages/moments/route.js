/** 边界：朋友圈独立网页路由。 */
export default {
  path: '/wechat/moments', name: 'wechat.moments',
  component: () => import('./MomentsPage.vue'), meta: { title: '朋友圈' },
};
