# 微信好友资料与收到表情读取

新增独立好友资料模块和 `/wechat/contacts` 页面，使用既有工作账号。`GET /api/wechat/contacts` 读取当前个人联系人缓存；`GET /api/wechat/contacts/profile?contactId=…` 返回用户名、微信号、昵称、备注、国家、省、市、大小头像 URL、头像 MD5 和真实添加时间，采集结果保存到账号/进程寿命隔离的 `.local/wechat/features/`。`collectedAt` 只表示采集时间，绝不代替好友添加时间。

4.2.0.13 的资料原生片段为 `agents/contact-profile.js`：复用已验证的 Contact lookup，通过当前版本反射 schema、账号资料序列化及协议转换双重证据确认字段。唯一联系人实机 RPC 成功，微信号、地区和头像存在，备注真实为空；未修改好友信息或发送消息。字段证据为本版本 `contact-profile-evidence.json`，真实值不入 Git。

表情 HTTP 注册移至独立 `server/stickers/`。新增 `GET /api/wechat/emoticons/received?contactId=…&limit=50`，只返回指定联系人收到的 type 47 项目、时间及本运行不透明 sourceId。原始 XML、鉴权字段和原生地址不返回网页。

收到表情的查询业务入口及三个析构函数对当前 DLL 独立映射，完整指令归一化一致；当前版本入口为 `0x56e5830`，不是运行时复用旧版本地址。结果 DTO 在回调内复制，原生回调持续驻留。实机读取到 4 条收到表情，零发送；版本证据见 `received-stickers-evidence.json`。

添加时间来自服务器 `ContactCreateTime` 属性，presence 在 Contact+308 的 0x100 位，值位于 +2ec。独立 getter 与微信资料卡“添加时间”按上海日期核对一致。API 返回 `addedAt`（ISO）与 `addedDate`（完整日期）；HTTP 实测字段均存在且与 UI 日期一致，备注如实为空。没有用消息时间、缓存时间或本次采集时间代替。
