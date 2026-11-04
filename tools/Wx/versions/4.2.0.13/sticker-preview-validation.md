# 收藏表情预览

范围为已绑定账号现有收藏媒体。版本字节与 ABI 见 [sticker-preview-evidence.json](sticker-preview-evidence.json)。目录读取、预览 HTTP 和放大操作不触发下载、添加、发送或目录创建，不卸载现有原生 worker。

`currentAccountEmoticonRoot()` 从当前账号缓存路径表读取 native kind `11`，实测为 `business/emoticon`。收藏文件按原生配置目录及模型标识精确定位；本机三个真实文件均位于该账号 `Persist/<前两位>/<标识>`。路径与原生标识只通过私有 IPC 留在运行时，HTTP 仅接受当前目录的 opaque id。

这些文件不是可直接显示的图片：三个原文件均为整文件 AES。适配在现有原生队列中调用本地 credential getter 和原生解密叶，凭据始终留在 Frida 内，不存入仓库或 HTTP。AutoBuffer 和原生字符串在复制结果后由对应析构函数释放；独立静态复核确认读链、参数和所有权。

只读 RPM 与本机 AES 验证解出一个 PNG、两个 WXGF；原 PNG 的明文 MD5 与模型一致。两个真实 WXGF 经本仓库 Windows FFmpeg 的内存管道得到有效 PNG，尺寸分别为 `288×300`、`240×240`。WXGF 仅显示静态首帧；已有 PNG、JPEG、GIF、WebP 保留原字节，原 GIF 可继续播放。

主代理在原绑定的新运行时验证：三个收藏 HTTP 均返回 `200 image/png`，PNG 签名全部有效，首次读取约 `0.6s`。每个 opaque id 缓存解码结果，缩略图与大图复用；图片请求使用已有工作快照，不重复 OS 扫描。默认骰子、剪刀石头布继续使用已校验 DLL 的真实 PNG。

本地文件与 opaque HTTP 两项最小测试、既有目录三项测试及 Vue 组件编译通过。图片点击只打开大图，发送是独立按钮，未绑定收件人也可预览。本次预览验证没有任何 Add 或消息发送。

浏览器实际核对：收藏分组显示三个真实缩略图，第一项放大图清晰，弹窗完整居中且关闭按钮可见；验证未发送消息。
