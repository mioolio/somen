# 微信 API

`npm run dev` 后使用 `http://127.0.0.1:8080/api/wechat`。先从 `/instances` 取得真实实例，再向 `/workspace/select` 提交 `{pid,startedAt}`。所有功能沿用该工作账号，不自动换号。

| 方法 | 路径 | 参数 |
| --- | --- | --- |
| GET | `/workspace` | 返回当前工作账号、发送目标 `target`、绑定标识 `targetKey` 和能力 |
| POST | `/workspace/target` | `{bindingKey,contactId}`，手动启用当前选中的可发送好友 |
| GET | `/contacts` | 返回 `items` 与 `complete`；`refresh=1` 重新读取 |
| GET | `/contacts/profile` | 查询参数 `contactId`；默认读已保存资料，`refresh=1` 重新读取 |
| GET | `/chats` | 当前账号已加载的聊天对象、微信号、头像地址、分类 `kind` 和发送资格 `isSendTarget`；`refresh=1` 更新列表 |
| GET | `/chats/recent` | 读取当前账号已保存的最近聊天，返回 `bindingKey`、`recentIds`、`items` 和 `selfAvatarUrl` |
| GET | `/chats/history` | 查询参数 `contactId`；下一页传上次的 `nextCursor` 为 `before` |
| GET | `/chats/image` | 查询参数 `id`，来自聊天历史的图片预览地址。返回与消息摘要匹配的本地缓存图片 |
| GET | `/emoticons` | 可选查询参数 `query`；默认复用目录，`refresh=1` 重新读取 |
| GET | `/emoticons/preview` | 查询参数 `id`，来自表情目录或聊天记录的预览地址。返回缓存图片 |
| POST | `/emoticons/chat/load` | `{id,automatic?}`，使用该条聊天记录的 `stickerLoadId`。自动补载串行处理，原生加载完成后返回 `{ready:true}` |
| GET | `/emoticons/received` | 查询参数 `contactId`、`limit`（默认 50） |
| POST | `/emoticons/add` | `{requestId,contactId,sourceId}`，sourceId 来自收到表情列表 |
| POST | `/send/text` | 发送范围与 `{requestId,content}` |
| POST | `/send/image` | 发送范围与 `{requestId,dataUrl,fileName}` |
| POST | `/send/emoticon` / `/send/sticker` | 发送范围与 `{requestId,emoticonId}` |
| GET | `/moments` | 读取已保存的首页时间线；可选 `contactId` 读取指定好友相册 |
| GET | `/moments/media` | 使用快照中的同源链接。图片支持 `preview` / `content`，视频支持 `video` 和单段 HTTP Range |
| POST | `/moments/collect` | `{cursor:null}` 采集朋友圈首页；下一页使用上次的 `nextCursor`。可选 `contactId` 读取指定好友相册 |
| POST | `/moments/like` | `{requestId,contactId,postId}`，postId 来自采集结果 |
| POST | `/moments/check-like` | `{postId}`，只读核对点赞列表及当前账号状态 |
| POST | `/moments/check-deletion` | `{postId}`，只读核对留痕中的动态。明确收到删除状态才标为已删除 |
| POST | `/moments/comment` | `{requestId,contactId,postId,content}`，普通文字评论 |
| GET | `/diagnostics` | 当前进程跟踪状态、最近的错误日志及匹配的 Windows 故障证据 |
| GET / POST | `/settings` | 读取或修改本地留痕设置。修改参数 `{traceEnabled}`，默认为 `true` |

表情目录跟随工作账号，可直接查看收藏、默认表情和普通表情。朋友圈首页无需读取或选择好友。好友资料和收到表情 API 使用已读取的联系人。每次发送、收藏或互动使用独立小写 UUID 作为 `requestId`；相同请求编号与相同内容只执行一次。`submitted` 表示原生已受理或完成对应操作，`unknown` 不自动重试。表情 `sourceId` 绑定本次运行，服务重启后刷新来源列表。

4.2.0.13 可以在 `/chats` 返回的普通好友中手动选择发送目标，行的 `isSendTarget` 表示可启用。仍使用单一发送目标的旧版沿用本机 `.local/wechat/send-test-contact.json`。

每个发送请求都包含 `bindingKey`、`contactId`、`targetKey`。`bindingKey` 来自 `/chats/recent`，由工作 PID、进程创建时间和账号标识组成。`targetKey` 由启用目标的响应返回，重新绑定时更新。范围过期会拒绝发送。

资料字段为 `username`（内部用户名）、`alias`（微信号）、`nickname`、`remark`、`country/province/city`、`avatar:{bigUrl,smallUrl,md5}`、`addedAt`（ISO）与 `addedDate`（上海日期）。客户端未提供的可选字段不编造；`collectedAt` 是本次采集时间。

工作页按时间读取客户端已加载聊天对象的本地历史。`items` 保留原生类型、发送者、创建时间和客户端提供的正文。留痕开启时，读取过的消息按账号归档到 `.local/wechat/chat-archive.sqlite`。最新一页可见时会定时刷新，识别到微信撤回记录时显示已经归档的原文。尚未读取就被撤回的内容无法从本地归档恢复。

朋友圈返回 `items`、`nextCursor`、`hasMore` 和原生状态。动态包含 `postId/author/authorName/createdAt/text`、媒体 URL/原生类型/尺寸、赞与评论及 `interactionSupported`。媒体的 `previewUrl/contentUrl` 为同源图片入口，页面显示缩略图并支持点击大图；`kind:image` 表示该网页出口只提供验证过的图片，`nativeType` 保留原值。ID 保持十进制字符串，日期统一 ISO。普通动态支持点赞和文字评论；扩展动态使用微信另一条原生路线，当前以 `interactionSupported:false` 标明。

媒体按需读取，动态列表请求不等待解码。图片先读取缓存，缺失时使用微信原生服务获取大图并生成预览。视频单独读取已识别的 MP4，支持按字节分段播放，当前单文件上限 32 MiB。原生路径与解码凭据只进入私有 worker，不经 HTTP 返回。留痕开启时媒体与动态快照按账号保存在 `.local/`。

采集读取当前账号可见的朋友圈首页和本地缓存，网络不可用时使用本地页。响应保留 `localItemCount/nativeItemCount/nativeStatus`。点赞已提交后只读查一次动态详情，当前账号出现在点赞者中时显示“已点赞”。动态因分页或权限暂未出现时保留旧快照，只有微信明确返回删除信息才在作者名字旁标记。错误日志不含账号、联系人 ID 或正文。

工作页集成好友资料、聊天记录和共享表情。朋友圈和设置各有页面。表情发送在工作页执行。表情添加先走微信原生资源准备，文件就绪后才进入添加；未准备完成或超时不会在后台继续添加。点赞、评论只按明确请求执行。
