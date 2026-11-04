# 微信 API

`npm run dev` 后使用 `http://127.0.0.1:5173/api/wechat`。先从 `/instances` 取得真实实例，再向 `/workspace/select` 提交 `{pid,startedAt}`。所有功能沿用该工作账号，不自动换号。

| 方法 | 路径 | 参数 |
| --- | --- | --- |
| GET | `/contacts` | 返回 `items` 与 `complete`；`refresh=1` 重新读取 |
| GET | `/contacts/profile` | 查询参数 `contactId`；默认读已保存资料，`refresh=1` 重新读取 |
| GET | `/emoticons` | 可选查询参数 `query`；默认复用目录，`refresh=1` 重新读取 |
| GET | `/emoticons/preview` | 查询参数 `id`，来自目录的收藏表情 ID；返回真实图片 |
| GET | `/emoticons/received` | 查询参数 `contactId`、`limit`（默认 50） |
| POST | `/emoticons/add` | `{requestId,contactId,sourceId}`，sourceId 来自收到表情列表 |
| POST | `/send/sticker` | `{requestId,emoticonId}`，只发送给工作页绑定的联系人 |
| GET | `/moments` | 查询参数 `contactId`，读取已保存快照 |
| GET | `/moments/media` | 查询参数 `contactId/postId/index/size`；size 为 `preview` 或 `content`，使用快照中的同源链接 |
| POST | `/moments/collect` | `{contactId,cursor:null}`；下一页使用上次的 `nextCursor` |
| POST | `/moments/like` | `{requestId,contactId,postId}`，postId 来自采集结果 |
| POST | `/moments/comment` | `{requestId,contactId,postId,content}`，普通文字评论 |
| GET | `/diagnostics` | 最近检测、原生操作及退出定位记录 |

先读取联系人，再获取资料、收到表情或采集朋友圈。每次写操作使用独立小写 UUID 作为 `requestId`；相同请求编号与相同内容只执行一次。`submitted` 表示原生已受理或完成对应操作，`unknown` 不自动重试。表情 `sourceId` 绑定本次运行，服务重启后刷新来源列表。

资料字段为 `username`（内部用户名）、`alias`（微信号）、`nickname`、`remark`、`country/province/city`、`avatar:{bigUrl,smallUrl,md5}`、`addedAt`（ISO）与 `addedDate`（上海日期）。客户端未提供的可选字段不编造；`collectedAt` 是本次采集时间。

朋友圈返回 `items`、`nextCursor`、`hasMore` 和原生状态。动态包含 `postId/author/authorName/createdAt/text`、媒体 URL/原生类型/尺寸、赞与评论及 `interactionSupported`。媒体的 `previewUrl/contentUrl` 为同源图片入口，页面显示缩略图并支持点击大图；`kind:image` 表示该网页出口只提供验证过的图片，`nativeType` 保留原值。ID 保持十进制字符串，日期统一 ISO。普通动态支持点赞和文字评论；扩展动态使用微信另一条原生路线，当前以 `interactionSupported:false` 标明。

媒体在图片请求时才读取，JSON 不等待解码。先读取已有缓存；缺失时调用微信原生图片服务获取大图，缩略图缺失时从同一大图生成 240×240 预览。当前 10 条动态的 28 张图片、56 个缩略/大图端点均已实际验证成功，结果缓存在 `.local/`。原生路径与解码凭据只进入私有 worker，不返回 HTTP、不保存密钥。请求失败时显示简短提示。

采集读取指定作者的客户端本地页并调用原生网络页；保留 `localItemCount/nativeItemCount/nativeStatus`。当前实测本地 10 条、网络 0 条、状态 0/-2，不宣称已抓取客户端不可见的完整历史。资料、快照、媒体与账本只保存在 `.local/`，默认日志不含账号、联系人 ID 或正文。

页面分别为 `/wechat/contacts`、`/wechat/emoticons`、`/wechat/moments`，每页独立注册路由。打开页面默认复用已保存数据，收到的表情通过“读取表情”按钮加载。收藏图片可点击放大，发送使用独立按钮。表情添加先走微信原生资源准备，文件就绪后才进入添加；未准备完成或超时不会在后台继续添加。点赞、评论只按明确请求执行，不做批量或自动互动。
