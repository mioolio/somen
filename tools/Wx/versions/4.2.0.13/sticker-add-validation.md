# 4.2.0.13 添加收藏适配

边界：只针对 `sticker-add-evidence.json` 固定散列的安装 DLL 独立分析。片段通过已有 `prepare`、账号绑定和 Qt 队列工作，不接受浏览器提供的 MD5、XML 或地址。主代理已分别验证收到表情的资源准备及正常 Add stage 完成；首次未知结果仍保留为未知，没有重试。

## 收到表情的原生来源

`stickerAddQueryStart(contactId)` 和 `stickerAddQueryEnd()` 围住已验证联系人对应的历史查询。观察 `0x6b087c0` 的返回时，原生历史 vector 仍持有 `RecordMessage`，没有跨请求保留裸记录指针。该转换器的 R8 为当前账号用户名；输出 `MessageDto+0x50` 为消息发送人，两项分别核对账号和指定联系人。

仅处理收到的 type 47。记录中的 `+0x288/+0x290` 是已解析内容的 shared pair；存在时调用本版本 `0x23a7a00(outPair, RecordMessage*)`。此函数核对消息类型和解析类型，创建独立的 `EmoticonDataInfo` shared owner，并原生复制 MD5、包、下载及鉴权字段。输出 pair 留在驻留脚本的私有 Map 中，以联系人及 serverId 查找；返回网页的来源标识由宿主生成。`stickerAddHasSource(contactId,serverId)` 只返回布尔值。

主代理只读实测收到 4 项，4 项都已有解析对象，并成功保留 4 个独立 DTO，捕获错误为 0。`stickerAddSourceInfo(contactId,serverId)` 在现有 GUI 队列比较私有 MD5 与当前收藏，只返回 `hasNativeSource`、`alreadyAdded` 两个布尔值。缺少解析对象时不生成可添加来源，不改写原历史记录，也不按 MD5 猜造模型。

## 添加入口与完成结果

原生朋友圈菜单、聊天预览等不同调用者共用 `0x20fce90(service,outStage,sharedDto)`。它保留 DTO 并构造 stage；`0x42f9250` 才会启动 producer `0x2120010`，后者把任务 `0x21204a0` 放入原生队列。任务取得空本地路径时直接返回错误码 `7`；非空路径失效时才走其下载分支。适配层因此先独立完成[资源准备](sticker-resource-validation.md)，重新确认媒体文件存在后，再调用当前账号的 EmoticonManager 添加入口并等待原生 future。

片段使用三个原生空 `std::function` 作为附加 UI continuation，调用者不提供新的回调机器码。函数对象、source location 字符串、stage、返回 token 及 service/context/registry shared owners 都保持驻留。既有 Qt 回调和两个观察器也不卸载、不 detach、不终止 worker。

完成观察先在 `0x21204a0` 核对任务 `+0xf8` 的 DTO 等于当前来源模型。`0xf910` 为每个 stage 分配独立的 `0x18` 字节 shared owner，其对象指针经 `0x5f2b0` 复制后，从任务 `+0x10` 传到完成上下文 `+8`。按此原生 continuation 标识关联请求，不依赖工作线程是否切换。`0x21216c0` 的上下文首指针还须等于保留的 service；其 RDX 参数首个 int32 是原生完成码。

同一 stage 的客户端 UI 消费者 `0x42f9e60` 也读取该 int32，完成码为 0 进入成功处理，非零进入错误处理。正常完成返回、完成码为 0 且账号仍匹配时，才返回 `status:'submitted', added:true`。这与消息服务器送达无关。入口返回或 stage 构造完成不能作为成功；超时、异常及开始后的非零完成码保留为 unknown，不自动重试。

资源准备失败且未进入 Add 时返回 `failed`、`nativeEntryCalled:false`。请求超时后即使下载继续完成，也不会继续进入 Add。固定阶段、匹配计数和原生码用于诊断，不记录真实来源标识、路径或 MD5。

观察点不加入 callable `PREFIX`：hook 会修改函数入口字节，后续 inspect 不能再拿原始入口与已挂钩代码比较。原始前缀及完整函数散列仅记录在版本证据中，由固定 DLL 散列约束。

## 当前验证

- 主代理完成只读来源捕获：received/records/parsed/captured 均为 4，errors 为 0。
- 对一个当时未收藏的来源首次调用 Add，约 `260ms` 返回 `unknown`，没有重试。纯 RPM 收藏数稳定为 `5`；是否为缺少本地资源导致的错误码 `7` 仅为推断，没有把该次结果改为成功。
- 后续另选已经收藏的来源验证 Add：`nativeCode:0`、`status:'submitted'`，job、DTO、continuation 和 service 匹配计数均为 `1`，完成阶段为 `result-account-check`。原生正常 stage 完成链已验证。
- 本次事件中目录刷新曾短暂返回 `6` 项，后续纯 RPM 稳定为 `5` 项，没有新增 MD5。宿主按真实 key 去重；这次成功回执不作为新增收藏的证明。
- 对唯一未收藏的来源，仅调用资源准备 RPC，返回 `{ready:true,prepareCalled:true}`；收藏数前后均为 `5`，`favoriteAddCalls:0`、`msgSends:0`。资源准备与正常 Add 分段验证，没有再次调用首次未知项的 Add。
- 独立静态交叉复核确认 DTO shared owner 的保留/复制、starter ABI 及 service/context 所有权；运行验证中的全部来源和完成上下文匹配。两个 agent 文件语法检查通过，本次功能验证未发送消息。
