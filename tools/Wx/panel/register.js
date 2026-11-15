/** 边界：微信面板的唯一发现入口；仅声明导航与本平台路由，不修改宿主。 */
import { MessagesSquare } from 'lucide-vue-next';

const pages = import.meta.glob('./pages/*/route.js', { eager: true });

export default {
  id: 'wechat',
  label: '微信',
  path: '/wechat',
  settings: '/wechat/settings',
  icon: MessagesSquare,
  navigation: [
    { id: 'selector', label: '平台选择器', path: '/wechat' },
    { id: 'workspace', label: '工作', path: '/wechat/workspace' },
    { id: 'moments', label: '朋友圈', path: '/wechat/moments' },
  ],
  routes: Object.values(pages).map(page => page.default),
};
