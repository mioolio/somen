# SOMEN

面向 Windows 的本地平台工作台。自动化工具器放在 `tools/`，通用核心和各平台桥接器独立组织。

**当前仅支持 WINDOWS（64 位 Windows 10/11，Node.js 24+）。**

```powershell
npm install
npm run dev
```

浏览器打开 <http://127.0.0.1:5173>，无需先打包。关闭服务使用 Ctrl+C。若端口占用，在 PowerShell 设置 `$env:SOMEN_PORT=5180` 后启动。

```text
tools/
  core/                启动、内核、结构检查，无平台实现
  Wx/                  微信桥接器，拥有自己的前后端与版本适配
  QQ/                  QQ 桥接器预留，尚未实现
  DY/                  抖音桥接器预留，尚未实现
apps/panel/            通用 Vue 面板壳与独立页面
tests/                 宿主、桥接器边界及业务验证
docs/                  架构、插件协议、开发记录
```

微信提供多进程识别、工作账号绑定、好友完整资料、文字/图片/表情包发送、收到表情添加收藏，以及指定好友的朋友圈采集、点赞和评论。4.2.0.13 已完成这些能力的原生验证；其他版本按独立声明提供能力。先在“微信 → 平台选择器”选定实例，再进入“工作”“好友资料”“表情包”“朋友圈”或“检测日志”。真实发送与互动仅验证用户授权的唯一联系人；身份变化或结果未知即停用，不自动重试。在线表情搜索尚未适配。

桥接器由 `tools/*/manifest.json` 自动发现。目录名和稳定业务 id 分开：`Wx` 的 id 为 `wechat`，API 仍使用 `/api/wechat`。前端按后端公布的 `bridge` 匹配实际目录，无全局映射清单。QQ 和 DY 的预留目录没有 manifest，不会被注册为平台。

每个网页在自己的 `pages/<page>/` 中维护 `route.js`，按需加载页面或已有共用组件；插件入口仅自动聚合，不集中堆写路由。桥接器整个目录移出、放回或修改启用状态后，重启服务生效，无需修改核心。新增平台遵循[插件协议](docs/plugin-contract.md)。

```powershell
npm test
npm run check
```

服务只监听本机回环地址。真实联系人、工作选择、发送账本、媒体和诊断仅保存在被忽略的 `.local/`，日志不含正文和真实账号/联系人 ID。微信各版本的偏移、DLL 散列、原生代码及证据独立保存在 `tools/Wx/versions/<版本号>/`，不跨版本兜底。

更多说明见[架构](docs/architecture.md)、[微信 API](docs/wechat-api.md)、[微信桥接器](tools/Wx/README.md)及[开发记录](docs/development/2026-11-05-wechat-feature-apis.md)。
