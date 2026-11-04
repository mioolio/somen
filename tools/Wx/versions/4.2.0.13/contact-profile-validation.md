# 4.2.0.13 好友资料核对

日期：2026-11-05。DLL 指纹与具体字段证据见 `contact-profile-evidence.json`。

`contact-profile.js` 追加在现有 `contacts.js` 后，提供 `contactProfile({contactId})`。目标须已经出现在当前绑定账号的联系人缓存，读取使用原有账号证明、原生任务队列、精确用户名 lookup 与 shared owner，不改变好友资料。

可返回用户名、微信号、备注、昵称、国家、省份、城市、大小头像 URL、头像 MD5、添加时间 `addedAt`（ISO）与 `addedDate`（上海日期）。不存在的地区或添加时间字段不生成值。空备注保留真实空字符串。

只读实机核验在新鲜 PID、精确创建时间及已有 `CurrentAccount` 前后身份校验下进行。唯一授权普通联系人的用户名、微信号、昵称、三项地区、大小头像 URL 与头像 MD5 均取得真实值；备注为空。值与完整私有结果仅放 `.local/`，没有写入版本证据。

添加时间来自服务器属性 `ContactCreateTime`：解析代码 `0x108ce33` 比对属性名，非零整数写入 Contact `+0x2ec`，并置 `+0x308` 的 `0x100` 位；`0x105180c` 还提供独立读取证据。资料页存在 `became_friend_time` 控件。该联系人字段换算到 `Asia/Shanghai` 的日期与真实微信资料卡“添加时间”一致，比较结果为 `matches:true`；未使用缓存或进程创建时间替代。

片段通过 VM 定义加载检查。这里只读核验了原始字段，完整 RPC 调用由宿主接线后核验；本次没有新附加进程、发送消息、改动微信或卸载脚本。
