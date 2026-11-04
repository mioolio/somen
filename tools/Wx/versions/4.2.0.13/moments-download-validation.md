# SNS 图片原生获取

DLL SHA256：`afe3d02c58bada3c35009c0cd58ee1f57b2a00fe53237d0dce649107fddb9a20`。

- 界面任务 `0x413dab0` 经 `0x45d10 → 0x47310` 取得宿主 runner，在 `0x413de0c` 调用 `0x3141a0`，第 5 参数为 `1`。其函数对象 VT `0x98d1728` 的 invoke `0x413e150 → 0x413e360 → 0x413e5e0`。另一任务 `0x4140ec0` 使用相同 runner 和入口。这与现有 `contacts.js` 的 `queue()` 一致。
- `0x413e5e0` 取得当前账号 registry 后，调用 `0x312bf80(registry, outServicePair)`，在 `0x413e7c4` 调用 `0x589ea90(service, outBufferPair, ownedMediaPair, imageType, scene)`。`0x4162c90` 的界面调用明确传入原图类型 `2`、scene `200`。
- `0x589ea90` 消耗传入的媒体 sharedpair；适配器从已核对的真实帖子媒体向量复制并增加一次 owner 强引用。下载任务自己持有媒体 pair，适配器在返回后释放返回 buffer、帖子及服务 pair。
- 已缓存路径通过 `0xadac20 → 0xaeed40` 读取最终 buffer。缺失路径通过 `0x589ed90 → 0x58aa010` 构造原生任务，`0x589ee80` 提交，再以 `0x58ac9a0(..., -1)` 等待。后者保存当前 native Task，调用 coroutine yield，由原生完成链恢复；不能在无 Task TLS 的原始 RPC 线程或 Qt GUI 队列直接调用。
- `0x589ee80` 的任务 map 操作没有另行加锁；只复用上述宿主 executor，不另建线程或手工构造任务、完成回调。`0x2c87c0` 为 `mov rax,[rcx+0x10]; ret`，界面在 `0x413e85a` 用其结果记录 buffer 大小。
- 私有 RPC `momentsImageDownload({contactId, postId, mediaIndex, mediaId})` 固定使用 `2/200`，只返回 `{downloaded, byteLength}`。不导出裸指针、凭据或 buffer 内容；图片仍由已有真实缓存路径与 V2 解码流程读取。

2026-11-05：拼接后的 Node VM 定义加载通过。先对一张已确认未缓存的图片进行一次私有 RPC 获取，约 2847ms 返回 `downloaded:true`，随后权威路径解码得到与 buffer 长度一致的 10990 字节 JPEG，并通过完整像素解码。

该验证通过后启用普通 HTTP 的按需获取：缩略缓存缺失时读取同一媒体大图，仍缺才使用上述原生入口；预览从大图生成 240×240 图片，大图保留完整内容。当前 10 条动态、28 张图片的 56 个缩略/大图端点全部成功并通过完整像素解码。列表约 7ms，浏览器实际加载 28 张、破图 0，点击大图可见。验证没有任何发送、收藏、点赞或评论，密钥与原生路径没有进入 HTTP 或仓库。
