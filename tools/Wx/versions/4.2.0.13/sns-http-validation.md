# SNS 图片 HTTP 解码

DLL SHA256：`afe3d02c58bada3c35009c0cd58ee1f57b2a00fe53237d0dce649107fddb9a20`。

- `0x518d320` 为 `SnsImageDownload::__MakeRequestUseHttp`。URL 来自任务参数 `+0x508`；User-Agent 为 `MicroMessenger Client`。`X-RuleKey`、`X-ExpectRuleKey` 来自运行结果 `+0xa40/+0xa60`，日志 `0x513140a` 将其标为 usedrule/expectrule，不能当作媒体 token。
- `0x51892d0` 在 `0x5189a33..0x5189a69` 读取响应 `x-Enc`，其整数非零时启用解码。
- `0x518cab0` 在 `0x518cc43` 调用 `0x2adc280(source, length, output, key64)`；key64 来自任务参数 `+0x2f8`。
- `0x2adc280` 使用 `0x51a1340(state, &key64, 1)` 初始化 ISAAC64；`0x51a14b0` 做两轮状态混合，`0x51a1080` 生成 256 个结果，`0x51a1030` 逆序取数。每个 64 位结果按大端字节序与完整响应体逐字节 XOR。
- 纯算法已按上述函数静态核对。仅响应声明 `x-Enc` 非零时解码，不能根据描述中的 encIndex 猜测响应加密状态。HTTP 分支未取得真实图片，正式媒体链不使用该研究实现。

2026-11-05：模块加载和合成响应接线通过；ISAAC64 实现经另一代理对上述五个函数逐指令复核一致。

当前账号的实际配置已只读 RPM 核对：Mars Context 全局 map 为 `0xbd21998`，精确 `default` Context 的 `+0x28` manager map 中，CdnManager VT 为 `0x92666a8`；其 `+0x48` sharedpair 对象就是 CdnContext，首指针等于 default Context，AppConfig sharedpair 位于 CdnContext `+0x8`。`0x2a6fd30` 读取 AppConfig `+0x160` 原始 bytes，`0x2ad9f70` Base64 编码为 `X-Reserve`。不能先按 UTF8 解码。

AppManager VT `0x9261958` 的 callback VT `0x9261468`，版本/设备 getter 分别为 `0xe0d0c0/0xe0d0e0`。经 host getter `0x43fc0`（直接返回 host `+0xc8`），ClientVersion 来自 host `+0x148` uint32，以 `%X` 编码；ClientOs 来自 host `+0x178` stdstring。设备名没有读取。固定 headers 另包括 `Accept: */*`、`Content-Type: application/octet-stream`、`Connection: Keep-Alive`。

对同一当前真实缩略图，原始 URL 加实际上述配置及 host 自己分配的 C-Seq/X-TaskId 后，仍返回 HTTP 400，Server `ImgHttp3.0.0`、body 0 bytes、x-Enc 未开启，尚未取得 HTTP 图片；未扩到 28 项。原生计数器未修改，实际凭据未输出或保存。没有添加推测的 token/query/auth 映射。

随后在精确绑定账号和所选资源范围内使用驻留只读 observer，用户手动打开图片后仅捕获成功的本地缓存打开，HTTP/protocol/response hook 均无命中。未重新附加、卸载或终止已有 worker。原始记录只在 `.local`。
