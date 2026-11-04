# 朋友圈适配

目标 DLL 为 4.2.0.13，SHA-256 见 [moments-evidence.json](moments-evidence.json)。全部入口从本版本离线反汇编独立确认，未复用其他版本偏移；AGI/WXcc、WXccPlus、DYCC 未找到可直接移植的朋友圈适配。

`agents/moments.js` 追加到 contacts agent，复用已有 `queue`、`verifyAccount` 和已读取联系人集合。`moments({contactId,cursor})` 的 `contactId` 是当前工作账号好友列表中的真实 username。只调用显式 username 的相册入口 `311be30`，不调用全联系人时间线 `3114d90`；原生方法自行等待 CGI。调用前后核对工作账号，结果只保留指定作者。

结果 `items` 包含 `postId`（十进制字符串）、`author`、`createdAt`（Unix 秒）、`text`。这些字段由原生 XML 解析器的 `id`、`username`、`createTime`、`contentDesc` 字面量及目标写入位置证明。结果对象和字符串按原生 shared owner / MSVC string 析构释放。`nextCursor` 为本页末 postId，空页返回 null；原生 `hasMore` 标志含义尚未确定。

媒体读取 `ContentObject+118` 原生 shared vector，返回 `nativeType/title/url/width/height`，分别由 XML 解析器的同名字面量及写入位置证明。只读取 URL 对象的首个文本字段，不读取 key、enc 或解密数据；图/视频枚举尚未独立证明，保留 `nativeType`，不猜 `kind`。

`4482f80` 将社交 type 1/7 加入 likes（`item+50`）并增加 `+48` 计数，type 2/8 加入 comments（`+70`）并增加 `+68` 计数。两组条目返回原生作者、显示名、文本、时间及 type，字段来自 `4453a00` 与原生 action DTO 构造链。`interactionSupported` 直接反映 `item+380` 是否为空，表示当前普通互动路径可适配，不能替代真实写验证。

客户端 `415818f` 还会调用 `31082f0` 读取指定作者本地页（10 项，flags=4）。片段合并同一作用域的网络页和原生本地页，按 postId 去重；`nativeItemCount`、`localItemCount` 分别保留过滤前数量。用 `311b3f0` 消费本地 vector，`311b890` 释放原生页，不手写 allocator 释放。

本地页构造首次尝试误传 JS `false`，被现有 `fn` 包装为 `E_NATIVE_CALL_UNKNOWN:311b3f0`。Frida 官方源码将 `bool` 映射为整数类型 `ffi_type_schar`，其 QuickJS 编组只接受 Number/BigInt；该参数会在进入目标函数前报 `expected an integer`，不能把包装错误解释为访问冲突。现改传数字 `0`，原生 bool 返回统一经 `Boolean(...)` 转为 JSON 布尔，详见证据文件的官方源码链接。

最终指定唯一授权作者采集成功：首个本地原生页 10 条、媒体 28 项；下一页 0 条且结束游标为空，采集阶段零写操作。网络页为 0 条，transport type `0`、business code `-2` 且状态文本为空，不能宣称网络刷新成功。原生 `311c1c0` 与 UI `44277cb` 只把非零 transport type 当作失败，因此保留 `nativeStatus:{type,code,message}` 并读取同作者本地页。`-2` 的具体含义尚未确定，不解释为空相册或隐私拒绝。真实 author、postId、正文、目标日期与快照仅留 `.local/`，不进入 Git 或默认日志。

`likeMoment({requestId,contactId,postId})`、`commentMoment({requestId,contactId,postId,content})` 已实现普通帖子路径：分别调用 `3132f60`、`3134930`，不调用 UI。上层核对账号隔离的已采集快照，片段要求已知联系人，每次通过 `310e5a0` 重新取得真实对象，核对作者、postId，再按值转交新返回的 shared owner。片段不保留跨请求 native 指针，也不增加会令重启后快照失效的进程内帖子清单。评论输入为原生 string 与两个空附加 vector；回复 pair 为空。独立静态审阅核对了 UI 调用点、80 字节内容结构和两份 owner 的消费位置，审阅本身未调用原生写入口。

原生方法返回 true 对应 `submitted/nativeAccepted:true`；调用后返回 false 或异常对应 unknown 并停用，禁止重试。额外扩展对象 `item+380` 非空时原生 UI 使用其他路线，当前不适配。所有片段载入时均不执行原生操作。

用户明确授权后，针对同一指定帖子点赞、评论各执行一次，均返回 submitted。HTTP 重新读取同一帖子，确认 `likedBySelf:true` 和 `exactOwnComment:true`。随后 HTTP 复用原两份 requestId，均 cached 返回 submitted，`additionalNativeWrites:0`。微信保持存活，collect/like/comment 的 `nativeValidation` 均已启用；真实作者、帖子标识、请求标识与评论正文未写入本文件。
