# MOMO Windows 本机算力引擎

`momo-local-bridge` 是独立 Rust 控制台程序。默认入口为 `http://127.0.0.1:14310`。程序使用当前 Windows 用户的配置，启动浏览器端工作流之前，先在本机控制台完成配对。

## Windows 团队成员启动

把分发目录 APP/local-bridge 整个复制到每位成员的 Windows x64 电脑，双击 momo-local-bridge.exe 并保持控制台开启。在浏览器打开 https://www.jinpengi.site:8118 或 https://canvas.jinpengi.site:8118，在本机引擎配对入口输入控制台显示的六位数字。每台电脑单独配对。图像处理器随程序提供，媒体功能需安装对应的 FFmpeg 工具。

两个线上来源及下述两个本地开发来源均已预置。需要收紧或修改白名单时，把 config.example.json 复制为 %APPDATA%/momo-local-bridge/config.json，编辑 allowedOrigins 后重启。命令行 --allowed-origins 接受逗号分隔的完整列表，优先于配置文件。命令行设置只对当前启动有效。

## 构建与运行

在本目录执行：

```powershell
cargo check
cargo test
cargo build --release
.\target\release\momo-local-bridge.exe --port 14310 --allowed-origins https://canvas.example.com
```

下次启动可从 `%APPDATA%/momo-local-bridge/config.json` 读取设置。把示例域名、路径换成本机值。只有使用本机托管启动时才需要配置 `comfyRoot`。

```json
{
  "port": 14310,
  "allowedOrigins": ["https://www.jinpengi.site:8118", "https://canvas.jinpengi.site:8118", "http://localhost:14300", "http://127.0.0.1:14300"],
  "comfyRoot": "G:/AI/ComfyUI_windows_portable",
  "comfyPort": 8188,
  "comfyAllowedNodes": []
}
```

来源精确匹配协议、主机和端口。填浏览器发送的规范 Origin，省略路径和尾斜杠。开发来源 `http://localhost:14300`、`http://127.0.0.1:14300` 默认可用。桥的请求目标使用数字地址 `127.0.0.1`。缺失或未获许可的 Origin 返回 403。获准的 OPTIONS 预检回显 Origin，准许 PNA、GET/POST/OPTIONS 与 Authorization、Content-Type。

本机控制台显示一个有效期五分钟的六位数字码，输入 `refresh` 后回车可换码。连续五次错误触发五分钟冷却。配对成功消费该码，签发 32 字节随机凭证并以十六进制返回。凭证绑定发起配对的 Origin，同一用户的新配对替换原凭证。凭证保存在同一用户目录的 `credential.json`。要撤销配对，可停服后删除此文件再启动。

## HTTP 接口

除预检、健康检查、配对外，请求头必须带 `Authorization: Bearer <token>`。JSON 请求使用 `Content-Type: application/json`。错误响应包含中文 `error` 字段。

| 方法与路径 | 请求 | 成功响应 |
| --- | --- | --- |
| GET /api/health | 发送 Origin | `{version, requiresPairing, paired, capabilities}`，paired 表示当前来源已有配对 |
| POST /api/pair | `{"code":"012345"}`，保留开头的零 | `{"token":"…"}` |
| POST /api/rpc | `{"command":"system_stats","params":{}}` | `{"result":…}` |
| POST /api/transfer/run | 下方任务 JSON | 202，`{"taskId":"…"}` |
| GET /api/events/:taskId | 带凭证的 fetch 请求 | SSE 事件流，终态事件后结束 |
| GET、POST /api/comfy/* | 下方开放的 ComfyUI API | 上游状态与流式响应 |

### 环境检测和后台托管

| RPC 命令 | 参数、作用和结果 |
| --- | --- |
| runtime_env_detect | 返回 gpu、python、ffmpeg、comfyui 和 capabilities。检查回环服务、托管目录、现有安装、模型/插件和手动位置。手动配置键为 python、ffmpeg、comfyRoot。 |
| system_stats | 返回 CPU 占用率、已用与总内存、GPU 名称、显存总量及适配器列表。内存为字节，无法采样的利用率或显存占用为 null。 |
| runtime_install_component | `{"componentId":"…"}`，等待文件下载并校验后返回。内置锁定清单支持 `uv-package` 压缩包及模型文件，例如 `grounding-dino-base/model.safetensors`。 |
| runtime_mirror_cancel | `{"componentId":"…"}`，取消对应的进行中下载，保留可续传部分。 |
| comfy_launch_direct | `{}`，复用已运行实例，或从本地配置的可信安装目录静默启动。返回 starting 后轮询状态。 |
| comfy_bg_status、comfy_bg_stop | `{}`，返回 owned、running、port、pid、status。停止操作仅终止本桥拥有的进程树。 |
| comfy_bg_logs | `{"lines":200}`，读取最近日志，返回 `{"lines":[…]}`。 |

组件安装使用仓库的 `config/mirrors.default.json` 和 `tools/vector-parts/runtime-lock.json`。如需接入自己的 NAS 缓存，在本机配置目录添加 `components.json`：

```json
{
  "nasMirror": "https://canvas.example.com/api/mirrors/",
  "components": {}
}
```

可在 components 中以组件 ID 登记目标文件相对路径 `destination`、精确字节数 `bytes`、可信发布方的 `sha256` 和候选文件地址 `urls`。例如分发已解包的 FFmpeg 单文件时可指定 `ffmpeg/bin/ffmpeg.exe`。各站的文件地址不同，可用 `mirrorPaths` 将源 ID（如 tuna、aliyun、ustc、modelscope、hf-mirror）映射到实际文件路径。NAS 优先，其余按镜像表及组件清单切换。下载支持 Range，验证大小与 SHA-256 后原子落盘。安装器交付清单中的文件，压缩包保留压缩格式。

ComfyUI 代理在已托管端口或配置的本机端口工作。GET 开放 system_stats、queue、prompt、history、history/:id、object_info、object_info/:class、models、models/:category、embeddings 和 view。POST 开放 prompt、queue、interrupt、free 和 upload/image。桥限制路径和工作流节点，额外的自定义节点需本机用户在 comfyAllowedNodes 中逐类授权；启用前应确认这些节点可接受网页提供的输入。

### NAS 媒体直传

```json
{
  "taskId": "upscale-input-01",
  "command": "passthrough_verify",
  "params": {},
  "downloadUrl": "https://canvas.example.com/media/download?sig=...",
  "uploadUrl": "https://canvas.example.com/media/upload?sig=..."
}
```

NAS 应为两个地址签发短时权限。引擎只访问配置白名单中的 HTTP(S) Origin，校验并固定连接地址，禁用代理和重定向。可追加 64 位十六进制 `expectedSha256`，校验失败会终止上传。基础处理器 `passthrough_verify` 和 `image_copy` 原样传递字节。
| command | params 与输出 |
| --- | --- |
| local_upscale | scale 为倍率（默认 2），或用 targetLongEdge 指定目标长边像素，两者择一且必须放大。format 可选 png（默认）、webp、jpeg。PNG/WebP 保留透明通道，JPEG 合成白底。 |
| local_denoise | strength 为 1–100 的数值，四舍五入取整，默认 55，preserveDetail 为布尔值（默认 true）。调用桌面版同源滤波算法，按原尺寸输出 PNG。 |
| vectorize_image | 空对象。vtracer 在 CPU 上将位图轮廓转成 SVG，按 image/svg+xml 上传。 |
| media_probe | 空对象。ffprobe 探测独立音视频文件，回传包含 format 和 streams 的 JSON。 |
| media_transcode | format 为 mp4（默认，H.264/AAC）、mp3 或 wav。startSeconds 可指定非负起点，durationSeconds 可指定正数时长，单位为秒，最大七天。缺省处理整段。 |

例如，任务 JSON 中使用 `"command":"local_upscale","params":{"scale":2,"format":"png"}` 即可请求两倍放大。媒体处理器接受固定选项。请在设置页配置本机 FFmpeg，探测功能需要同套工具中的 ffprobe。处理失败的中文原因通过 SSE error 事件返回。

下载流写入临时文件，上传使用带 Content-Length 的二进制 POST，NAS 应返回 `{"assetId":"新素材标识"}`。图像处理输入上限 128 MiB，矢量化输入上限 800 万像素，其他图像处理上限 6400 万像素；直传和媒体单文件上限 32 GiB，最多四个并行任务。任务编号由字母、数字、连字符、下划线组成，重复编号返回 409。

订阅时使用能设置 Authorization 的 fetch 流读取器。事件名为 `progress`、`complete` 或 `error`；data 含 taskId、stage、bytes，可带 total、assetId、error。阶段依次为 queued、download、process、upload 和终态。空闲时每 15 秒发送 SSE 注释心跳，断线重连可读取保留的各阶段最新状态。任务记录在进程内保留，最多 256 条，完成记录按一小时期限回收。

### 验证范围

`cargo test` 使用真实回环 HTTP 服务验证来源限制、PNA、配对与凭证绑定、环境 RPC，以及 12 MiB 的模拟 NAS 下载、回传和 SSE 完成事件。新增用例从模拟 NAS 下载真实 PNG，分别校验两倍放大、去噪及矢量化回传的文件。线上配对、群晖签名地址及成员电脑的实际配置需在部署环境验证。
