/** 边界：宿主首页的独立入口，不声明平台业务路由。 */
export default {
  path: '/',
  name: 'host',
  component: () => import('../../shell/EmptyHost.vue'),
};
