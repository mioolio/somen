# 平台桥接器协议 v1

## 目录和身份

每个平台完整放在 `tools/<桥接器>/`，例如微信为 `tools/Wx/`。桥接器目录名以字母开头，可包含字母、数字、下划线和连字符；manifest 的稳定业务 id 以小写字母开头，仅含小写字母、数字和连字符。目录名与 id 无需相同。

```text
tools/<桥接器>/
  manifest.json
  README.md
  server/
    register.mjs
    <独立服务功能文件>
  panel/
    register.js
    pages/
      <page>/
        route.js
        Page.vue
    components/
    composables/
  native/                 可选：操作系统适配
  runtime/                可选：独立原生工作进程
  versions/
    <版本号>/             版本专属偏移、散列、代码与证据
```

`tools/core/` 保留给通用核心。桥接器互不导入，也不能反向引用 core 或 apps。核心和应用不得导入具体桥接器实现，只通过通用发现与注册契约加载。

QQ 和 DY 当前仅有预留说明，没有 manifest，不会注册为平台。实现新桥接器不需要修改核心或全局映射清单。

## manifest 与发现

微信示例：

```json
{ "id": "wechat", "label": "微信", "path": "/wechat", "apiVersion": 1, "enabled": true }
```

后端自动扫描 `tools/*/manifest.json`，公布 `{ id, label, path, apiVersion, bridge, status }`。其中 bridge 取实际目录名，微信为 `Wx`，不从 id 推断；API 仍为 `/api/wechat`。同一稳定 id 不能由多个桥接器共享。

`enabled: false` 禁用平台。桥接器目录整体新增、移出、放回或切换 enabled 后重启 `npm run dev`。缺少 manifest 的预留目录不加载。

## 服务端注册

`server/register.mjs` 导出 `register({ router, onDispose })`，可以异步：

```js
// Boundary: register only this bridge's API and resources.
export function register({ router, onDispose }) {
  router.get('/instances', async () => ({ instances: [] }));
  onDispose(() => { /* 释放资源 */ });
}
```

宿主添加 `/api/<id>` 前缀，插件不能注册其他平台接口。返回值序列化为 JSON。抛出的 error.code 和 error.message 转为 503；错误信息应对本机用户可读，不含密钥或原始内存。

异步导入及注册最多等待 5 秒，失败回滚自己的路由和 cleanup；退出调用 cleanup，异步任务应响应停止信号。清理也有超时。同步死循环无法在同一 Node 进程内隔离，因此插件是受信任本地代码。

## 独立网页

每个网页在 `panel/pages/<page>/route.js` 独立注册，例如：

```js
// Boundary: this page's route and lazy component only.
export default {
  path: '/wechat',
  name: 'wechat.instances',
  component: () => import('./InstancesPage.vue'),
  meta: { title: '平台选择器' },
};
```

route.js 默认导出单个路由对象，按需加载页面或已有共用组件。子页面另建自己的页面目录和 route.js，禁止在 children 中堆写页面。路由和别名均属于 `/<id>`，命名路由使用 `<id>.` 前缀，不能覆盖宿主或其他平台路由。

`panel/register.js` 仅声明插件信息、导航并自动聚合页面：

```js
// Boundary: discover this bridge's page entries and declare navigation.
const pages = import.meta.glob('./pages/*/route.js', { eager: true });
export default {
  id: 'wechat',
  label: '微信',
  path: '/wechat',
  routes: Object.values(pages).map(page => page.default),
  navigation: [
    { id: 'selector', label: '平台选择器', path: '/wechat' },
    { id: 'workspace', label: '工作', path: '/wechat/workspace' },
  ],
};
```

禁止集中 routes.js、逐项导入页面清单或在 register.js 中声明页面路由数组。通用壳页面遵守同样规则，位于 `apps/panel/pages/<page>/`，由 main.js 自动聚合。

前端通过 `tools/*/panel/register.js` 通配符发现入口，读取 `/api/platforms` 后按实际 bridge 目录和相同 id 匹配，只启用后端 ready 的平台，不维护映射清单。组件访问页面时才加载。

## 导航、版本与隐私

navigation 中的模块路径必须属于本插件并对应注册路由，不能重名或指向其他平台。通用壳据此显示平台父项、模块和面包屑；没有 navigation 的插件使用单入口。

平台注册可选用 `layout: 'desk'`。该平台的所有模块使用同一文字侧栏和工作区，配色跟随系统主题，页面提供自己的标题与内容。

选择器负责绑定工作实例，工作模块只消费已选上下文，不重复选择。名称、菜单和业务路径属于插件，通用壳不包含平台名称判断。

版本实现放在桥接器自己的 `versions/<版本号>/`，自动发现并核对 DLL 散列及代码证据；未知版本不跨版本复用。未验证功能保持禁用。

区分实例与辅助进程；账号必须有本次活跃实例的可验证证据。历史目录、昵称或单个字符串命中不能直接作为登录身份。真实账号、联系人、绑定、账本、媒体与诊断只放 `.local/`，日志默认脱敏。真实发送仅限用户明确授权的唯一联系人，结果未知不自动重试。
