/** 边界：未匹配地址的独立入口，不覆盖平台命名路由。 */
export default {
  path: '/:pathMatch(.*)*',
  name: 'missing',
  component: () => import('../../shell/EmptyHost.vue'),
};
