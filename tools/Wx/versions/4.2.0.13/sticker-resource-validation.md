# 收到表情的资源准备

范围仅为散列固定的微信 `4.2.0.13`，函数字节和调用边界见 [sticker-resource-evidence.json](sticker-resource-evidence.json)。离线 ABI 核对完成后，主代理已独立验证原生资源准备；该次验证没有调用 Add 或发送。

收到消息生成的 DTO 通过虚表 `+0x60` 获取已经存在的本地媒体。两个候选文件都不存在时，该方法返回空字符串；原生 Add 会直接返回错误码 `7`，不会在这个分支启动下载。首次未知回执是否属于此原因仍未证实，不应重试该项 Add。

`sticker-resource.js` 在既有原生 `queue` / `currentTask` 内调用 `0x20fbe90(service,outResult,borrowedDto,1000)`。该方法内部启动 EmoticonManager 下载并完成原生 future 等待，返回的是 `0x28` 字节的完成结果：首字节 bool、`+8` 的有主字符串。它不是可直接当成功处理的 future。返回后析构字符串，再重新核对本地文件存在。

标准路径方法可能建立本账号的缓存目录；资源准备会下载本地媒体，不是纯 RPM。它不调用收藏添加或发送入口。来源 DTO、service 及其所属上下文继续由驻留脚本保留，不卸载或终止 worker。

内部验证 RPC `prepareReceivedSticker({contactId,serverId})` 只接受当前代次已经捕获的消息来源，返回 `{ready,prepareCalled}`，不返回路径或 MD5，不触发 Add。宿主负责把私有 opaque sourceId 映射为参数。

`addSticker` 先完成资源准备，只有完成 bool 和新的文件存在检查均成功才进入既有 Add。准备失败返回 `failed`、`nativeEntryCalled:false`、`finishReason:'resource-not-ready'`。原有十二秒计时覆盖整个请求；超时后即使下载继续完成，也不会进入 Add，不自动重试。

当前验证：两个 agent 文件语法检查通过，安装 DLL 散列和证据全部匹配。主代理对唯一未收藏的来源单独调用 `prepareReceivedSticker`，实际返回 `{ready:true,prepareCalled:true}`，收藏数前后均为 `5`，`favoriteAddCalls:0`、`msgSends:0`。这证明已有捕获 DTO 可经原生下载及等待，达到本地媒体存在的状态。

另一个已经收藏的来源已完成正常 Add stage 验证，原生码 `0`，job、DTO、continuation 和 service 全部匹配；详见[添加验证](sticker-add-validation.md)。首次未知项的 Add 未重试，资源准备成功不将该次未知结果改为成功。两段验证不宣称新增收藏或消息送达。来源及 service/context owner 已独立静态交叉复核，验证全过程保留驻留 worker。
