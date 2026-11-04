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

微信提供多进程识别、工作账号绑定、联系人读取、文字/图片发送、内置表情目录与本地搜索。在“微信 → 平台选择器”中选定工作实例，在“微信 → 工作”处理联系人、发送和日志。发送限定为用户授权的唯一普通联系人；账号或进程身份变化即停用发送，结果未知不自动重试。原生表情包发送、在线搜索和收藏添加尚未启用。

桥接器由 `tools/*/manifest.json` 自动发现。目录名和稳定业务 id 分开：`Wx` 的 id 为 `wechat`，API 仍使用 `/api/wechat`。前端按后端公布的 `bridge` 匹配实际目录，无全局映射清单。QQ 和 DY 的预留目录没有 manifest，不会被注册为平台。

每个网页在自己的 `pages/<page>/` 中维护 `route.js`，按需加载页面或已有共用组件；插件入口仅自动聚合，不集中堆写路由。桥接器整个目录移出、放回或修改启用状态后，重启服务生效，无需修改核心。新增平台遵循[插件协议](docs/plugin-contract.md)。

```powershell
npm test
npm run check
```

服务只监听本机回环地址。真实联系人、工作选择、发送账本、媒体和诊断仅保存在被忽略的 `.local/`，日志不含正文和真实账号/联系人 ID。微信各版本的偏移、DLL 散列、原生代码及证据独立保存在 `tools/Wx/versions/<版本号>/`，不跨版本兜底。

更多说明见[架构](docs/architecture.md)、[微信桥接器](tools/Wx/README.md)及[开发记录](docs/development/2026-10-30.md)。
