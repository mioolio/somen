# 2026-11-04 · 工具器、平台桥接器与独立页面路由

## 目录和职责

按用户要求将自动化工具统一放入 `tools/`。`tools/core/` 保存开发入口、结构检查和通用内核；`tools/Wx/` 保存微信桥接器的服务、网页、原生运行时、诊断及版本适配。`tools/QQ/`、`tools/DY/` 仅保留接入说明，未实现自动化能力，不注册虚构实例或页面。

迁移关系：

| 旧路径 | 新路径 |
| --- | --- |
| `kernel/` | `tools/core/kernel/` |
| `tools/dev.mjs`、`tools/vite.config.mjs`、`tools/check-boundaries.mjs` | `tools/core/` 下的同名文件 |
| `platforms/wechat/` | `tools/Wx/` |
| `panel/pages/InstancesPage.vue` | `panel/pages/instances/InstancesPage.vue` |
| `panel/pages/WorkspacePage.vue` | `panel/pages/workspace/WorkspacePage.vue` |

桥接器目录名与 API 标识分离：宿主从实际目录生成公开 `bridge: 'Wx'`，稳定业务标识仍是 `wechat`。前端按 `bridge` 匹配入口，API、页面地址及 `.local/wechat/` 数据位置保持兼容。未设置 manifest 的目录不加载。

版本继续使用桥接器内部的 `versions/<version>/` 独立目录，分别保存 manifest、DLL 散列、身份偏移、代码校验及 agents。没有新增中央平台表或版本映射，没有放宽原生能力和发送校验。

## 页面规范

每个网页使用 `pages/<page>/route.js` 注册单个具名路由，动态加载对应 Vue 页面；宿主两页复用现有组件。微信选择器与工作页、宿主首页与缺失页均已迁移。桥接器 `panel/register.js` 和宿主 `main.js` 只自动发现并聚合页面注册，不集中手写页面路由；原微信 `panel/routes.js` 已删除。

结构检查仅补充页面目录、独立入口及聚合方式，原有依赖方向、源码行数和根目录文件数量约束更新为新路径。按用户补充要求撤掉额外防御判断和复杂测试，不增加包装组件或重复说明文件；开发要求写入 AGENTS.md。

## 迁移范围与验证

原有表情目录、提交观察器等未提交工作随微信目录保留；提交仅包含目录和规范迁移，不合并这批功能改动。更新 npm workspace 路径和锁文件，离线执行 `npm install --ignore-scripts --offline --no-audit --no-fund` 修复本机工作区链接，没有更改依赖版本。

验证：`npm run check` 通过；现有 `npm test` 共 128 项通过。本轮只新增两项必要验证：桥接器目录与业务 id 分离匹配，以及 Vite 自动聚合并懒加载迁移后的两个微信页面；已有移除/还原用例同步新目录。没有新增边界测试矩阵。

测试使用合成数据、临时目录、无 Frida 的模拟子进程或 Vite 开发转换，没有启动业务服务、附加微信、发送消息、运行生产构建或部署。
