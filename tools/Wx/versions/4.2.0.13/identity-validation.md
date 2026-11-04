# 4.2.0.13 账号识别验证

2026-11-04，Windows x64。DLL SHA-256：`afe3d02c58bada3c35009c0cd58ee1f57b2a00fe53237d0dce649107fddb9a20`。

- 离线：完整共享指针 getter 字节唯一定位 `0x469a0`；账号入口 `0x47220` 仅排除 RIP 位移后唯一匹配，从新版指令推导 manager 全局 `0xbd0fdf0`。核对 manager vtable `0x9057b98` 的 `+0x60` 槽及 COL。
- 对象：从新版 owner 构造器 `0x37e2f0`、工厂 `0x65f60` 到 `0x65980` 的赋值链，确认 owner/control 写入 manager `+0x68/+0x70`；owner vtable 为 `0x90d7fe8`，COL 校验通过。用户名 getter `0x388030` 返回 `+0x48`，构造代码确认该字段复制登录资料首个字符串。
- 实测：对唯一微信主进程使用现有 `CurrentAccount.cs`、`ProcessMemory.cs` 只读接口，结果成功（`verified:true`）。进程创建时间、文件版本和散列、代码字节、对象类型、引用计数及账号双读一致性均通过。工具仅输出成功状态和版本，未输出或保存账号值。

本记录仅覆盖账号识别；未使用 Frida，未执行微信原生函数，未读取联系人或发送消息。
