# ux-u 助手面板 WebM 夹具复现与验收

**根因属于 (b)。** 原版夹具按 12 次绘制和定时器决定何时停止。CPU 满载时，录制可以在首个 VP8 帧写入容器前结束。原样满载 60 次抓到 1 个零帧文件，Chrome 和 FFprobe 都在读取媒体数据前拒绝了它。修正后，完整面板测试空载连续 5 次、满载连续 5 次均通过，每次 16 项。[失败原件](probe/loaded/001.webm) · [分块、事件和解码诊断](probe/loaded/001.json) · [十轮验收与样本复核](verify/audit.json)

## 原样复现

2026-11-19，Windows 11 Pro x64 10.0.26300，Ryzen 9 3900X（12 核、24 个逻辑处理器），Node 24.14.0、Playwright 1.62.1、无头 Chrome 157.0.8103.79、FFprobe 2025-11-17 构建。两组分别使用本地测试地址的 2662 和 2663 端口。探针在各自的浏览器中逐次录制，页面的画布、尺寸、颜色、12 Hz 采集、12 次绘制、90 ms 定时、无参数 `recorder.start()` 和原 `finishWebm` 都取自修改前的测试。原测试 SHA-256 为 `f1bf58f8d44b92ff7d71efd7b94a9dc297509f933e20526317618b97d29ecf8b`。[录制函数快照](probe/original-record.mjs) · [解析函数快照](probe/original-finish.mjs) · [探针](probe/record.mjs)

| 原版探针 | 录制次数 | 原解析失败 | 原文件首帧解码失败 | 实际写入的 VP8 帧 | 录制耗时 |
|---|---:|---:|---:|---|---:|
| [无额外负载](probe/idle/summary.json) | 60 | 0 | 0 | 60 份各 12 帧 | 1131.6–1200.9 ms |
| [24 个忙循环进程](probe/loaded/summary.json) | 60 | 1 | 1 | 58 份各 12 帧、1 份 11 帧、1 份 0 帧 | 1127.7–1200.3 ms |

每组都保留了 `001.webm` 至 `060.webm` 原始字节和同名 JSON。120 次各收到一个非空分块。JSON 记录每个分块的大小和事件时间、录制耗时、SHA-256、原解析结果、FFprobe 视频包数与解码帧数。本机画布轨道没有提供 `track.stats`。两组完成后，再用 Chrome 从原始字节读取 `requestVideoFrameCallback`，119 份取得 64×64 首帧。回放使用独立的视频元素，录制中的画布只供 MediaRecorder 采集。零帧样本的计数由文件结构确认。[首帧检查](probe/inspect-frames.mjs)

## 失败位置

满载第 1 次录制耗时 1145.9 ms。唯一分块为 110 字节，`start` 事件在 1145.4 ms 派发，`dataavailable` 在 1145.5 ms 派发。坏件 SHA-256 为 `34625a59ca017ae414573bcb4a21464514f695d9806955fa676098939005795c`。下面的偏移均从文件开头计数。[原始事件时间](probe/loaded/001.json)

| 偏移 | 失败样本 | 解析含义 |
|---|---|---|
| `0x00–0x03` | `1A 45 DF A3` | EBML Header 的 ID |
| `0x04` | `9F` | 一字节 size VINT，载荷长度 31 |
| `0x05–0x23` | 31 字节，末尾 `42 85 81 02` | Header 完整，和健康样本的头逐字节一致 |
| `0x24–0x6D` | 连续 74 个 `00`，随后 EOF | 旧解析器寻找 Segment，在 `0x24` 读下一个根元素 ID 时遇到 `00`。VINT 没有起始标记，尚未读到元素 ID 或长度字段 |

空载第 1 份健康样本在 `0x24` 有 Segment ID `18 53 80 67`，`0x28` 起为八字节有限长度 `01 00 00 00 00 00 04 D0`，即 1232 字节。后续可定位 SeekHead、合法 Void、带 Duration 的 Info、Tracks、Cluster 和 Cues。坏件连 Segment 都缺失。FFprobe 对坏件报告 `0x00 at pos 36 (0x24) invalid as first byte of an EBML number`，Chrome 回放报告 `DEMUXER_ERROR_COULD_NOT_OPEN`。[健康原件](probe/idle/001.webm) · [独立读回结果](verify/audit.json)

旧解析器的构造对照覆盖了合法 Void、八字节有限或未知 size，以及在 ID 或 size 中切块后按序拼回，四种均解析成功。截断 ID、缺失 size、八字节 size 只剩三字节均可触发历史断言。空输入报缺 Segment，已读出 size 但载荷不足报元素越界。此次真实样本命中的是根 ID 位置的零字节。[构造字节与逐项结果](directed/ebml-cases.json) · [EBML VINT 规范](https://www.rfc-editor.org/rfc/rfc8794.html#section-4)

**与 Chrome 源码的对应关系。** 这版 Chromium 在启用可寻址 WebM 且没有指定时间片时使用内存文件封装器，指定时间片则使用 live 封装器。其固定版本的 libwebm 在首帧进入时写正常 Segment 头，文件模式结束时还会回填索引与头部。这解释了零帧时仍可能拿到非空缓冲。实机另外执行了同一 JS 任务内启动后立即停止、画一次立即停止、空画布等待 1.1 秒三种对照，三份文件均与满载坏件逐字节相同。历史回归未留原始字节，本次定位的是相同报错的实测机制。[Chromium 模式选择](https://github.com/chromium/chromium/blob/157.0.8103.79/third_party/blink/renderer/modules/mediarecorder/media_recorder_handler.cc#L555-L572) · [对应 libwebm 版本](https://github.com/chromium/chromium/blob/157.0.8103.79/DEPS#L2525-L2526) · [首帧写头](https://github.com/webmproject/libwebm/blob/6184f4484a826724b5293837134ab9492261b941/mkvmuxer/mkvmuxer.cc#L3818-L3824) · [结束时回填](https://github.com/webmproject/libwebm/blob/6184f4484a826724b5293837134ab9492261b941/mkvmuxer/mkvmuxer.cc#L3205-L3233) · [零帧对照](directed/no-frames.mjs)

## 改动

仅修改项目文件 [scripts/test-agent-panel-layout.mjs](../../../scripts/test-agent-panel-layout.mjs)。测试仍由画布和真实 VP8 MediaRecorder 生成 WebM。现在以 100 ms 时间片持续录制，把每个非空分块按顺序交给浏览器的 MediaSource。原生解封装器确认第一段连续可播放区间至少三次向前推进、且覆盖 ≥0.9 秒时，录制器才停止。三次推进是已封装视频到达的证据，推进次数只作为下界。收到最后一个分块并完成解析后，用媒体时间轴末端补写 Duration。[SourceBuffer 缓冲区间定义](https://www.w3.org/TR/media-source-2/#dom-sourcebuffer-buffered)

录制超过 12 秒仍未达到条件会失败，中文诊断列出绘制次数、分块字节、可播放区间进度与耗时。录制器、轨道、定时器和对象 URL 都在本次调用内收尾。选择、粘贴和拖入共用同一个夹具生成结果，准备失败时三个入口都会报告原始原因。原有首帧读像素、寻帧、有限时长、附件封面和移除断言仍在各自入口执行。此次改动只影响测试夹具，旧画布和旧节点使用原有应用代码。

定向回归把首个有效绘制推迟 1.6 秒。旧实现启动和停止各一次，捕获 0 帧，报告原断言。修正后仍只启动和停止各一次，FFprobe 实际解码 13 帧，64×64、1.074 秒。持续阻止画布出帧的对照按期报告 12 秒超时、0 次推进和 0 ms 媒体时长。[旧输出](directed/original-delayed.json) · [修正后输出](directed/fixed-delayed.json) · [无帧诊断](directed/fixed-starved.json)

## 验证命令与退出码

以下命令从工作区根目录运行，`$u` 表示 `work/build-cache/ux-u`。三个临时目录变量均显式设置为 `G:\Project\momo-wt\ux-k\work\build-cache\ux-u\tmp`。完整面板测试使用同一目录作 `MOMO_QA_CACHE`，各轮 `MOMO_QA_EVIDENCE` 指向独立目录。十轮验证使用相同的测试文件 SHA-256 `269eee70a81cf584b54e49a4daa66f703fe6f1302bdc5ef5e3842ea8e1c99d93`。[空载退出记录](verify/idle/exits.json) · [满载退出记录](verify/loaded/exits.json)

| `node scripts/test-agent-panel-layout.mjs` | `MOMO_QA_PORT` | 退出码 | 通过项 | 解码器读到的时长 |
|---|---:|---:|---:|---:|
| [空载 1](verify/idle/1/test.log) | 2660 | 0 | 16/16 | 1.091 s |
| [空载 2](verify/idle/2/test.log) | 2661 | 0 | 16/16 | 1.085 s |
| [空载 3](verify/idle/3/test.log) | 2662 | 0 | 16/16 | 1.177 s |
| [空载 4](verify/idle/4/test.log) | 2663 | 0 | 16/16 | 1.091 s |
| [空载 5](verify/idle/5/test.log) | 2664 | 0 | 16/16 | 1.091 s |
| [满载 1](verify/loaded/1/test.log) | 2670 | 0 | 16/16 | 1.184 s |
| [满载 2](verify/loaded/2/test.log) | 2671 | 0 | 16/16 | 1.357 s |
| [满载 3](verify/loaded/3/test.log) | 2672 | 0 | 16/16 | 1.263 s |
| [满载 4](verify/loaded/4/test.log) | 2673 | 0 | 16/16 | 1.176 s |
| [满载 5](verify/loaded/5/test.log) | 2674 | 0 | 16/16 | 1.173 s |

| 探针与定向验证命令 | 退出码 | 结果 |
|---|---:|---|
| `node "$u/probe/record.mjs" idle 60` | 0 | 原样空载，60 次完成 |
| `node "$u/probe/record.mjs" loaded 60` | **1** | 原样满载，60 次完成，捕获 1 份失败样本 |
| `node "$u/probe/inspect-frames.mjs" idle loaded` | 0 | 对全部 120 份原件检查首帧，Chrome 和 FFprobe 的解码结果逐份一致 |
| `node "$u/directed/no-frames.mjs"` | 0 | 三种真实零帧对照均触发旧断言 |
| `node "$u/directed/ebml-cases.mjs"` | 0 | 11 个输入的原解析结果符合预期，修正后的诊断指出 `0x24`，四份定向坏件与满载原件相同 |
| `node "$u/directed/late-first-frame.mjs" original delayed` | **1** | 旧实现未等到延迟首帧 |
| `node "$u/directed/late-first-frame.mjs" fixed delayed` | 0 | 单次录制得到可解码视频 |
| `node "$u/directed/late-first-frame.mjs" fixed starved` | 0 | 持续无帧时返回预期诊断并停止 |
| `node "$u/verify/run-five.mjs" idle` | 0 | 空载连续 5 次 |
| `node "$u/verify/run-five.mjs" loaded` | 0 | 同一满载时段内连续 5 次 |
| `node "$u/verify/audit.mjs"` | 0 | 独立核对 120 份原件哈希、分块字节合计、帧数、十轮退出码、语法和负载 PID |
| `git diff --check -- scripts/test-agent-panel-layout.mjs` | 0 | 补丁格式通过 |

独立运行 FFprobe 统计视频包、解码帧并读取时长。`probe/idle/001.webm` 退出 `0`，12 个包、12 帧。`probe/loaded/001.webm` 退出 `1`，首个非法字节位于 `0x24`。`directed/fixed-delayed.webm` 退出 `0`，13 个包、13 帧。完整参数及返回内容见[复核脚本](verify/audit.mjs)和[复核记录](verify/audit.json)。

| `node --check` 的文件 | 退出码 |
|---|---:|
| `scripts/test-agent-panel-layout.mjs` | 0 |
| `$u/probe/record.mjs` | 0 |
| `$u/probe/original-record.mjs` | 0 |
| `$u/probe/original-finish.mjs` | 0 |
| `$u/probe/inspect-frames.mjs` | 0 |
| `$u/probe/cpu-load.mjs` | 0 |
| `$u/directed/no-frames.mjs` | 0 |
| `$u/directed/late-first-frame.mjs` | 0 |
| `$u/directed/ebml-cases.mjs` | 0 |
| `$u/verify/run-five.mjs` | 0 |
| `$u/verify/audit.mjs` | 0 |

每轮的日志旁均有 `summary.json` 和原测试生成的截图，包括云白、深空蓝、深邃黑主题下的 320/720 像素面板，以及视频附件首帧。[云白窄面板](verify/idle/1/panel-light-320.png) · [深空蓝窄面板](verify/idle/1/panel-dark-320.png) · [深邃黑窄面板](verify/idle/1/panel-black-320.png) · [视频附件](verify/idle/1/panel-video-reference.png) · [语法检查记录](verify/syntax.json)

## 负载进程与再次采集

每轮施压用 24 个独立 Node 忙循环。父进程收到全部 PID 的启动握手后采样各核的累计 CPU 时间。探针施压 101.597 秒，完整验证施压 134.925 秒，两段采样均为 99.97%–100%，加权均值四舍五入为 100.00%。父进程在 `finally` 通知退出，等待每个子进程的 `close`，再逐个用 `process.kill(pid, 0)` 检查是否存在。两批各 24 个退出码均为 `0`。独立复核时两批 PID 均返回 `ESRCH`，存活数为 **0**。[探针负载记录](probe/loaded/cpu-load.json) · [验收负载记录](verify/loaded/cpu-load.json)

再次采集时设置新的 `MOMO_WEBM_RUN` 可保留本次证据。以下 PowerShell 示例写到 `probe/runs/<本次编号>/`。在独立输出目录执行 `record.mjs idle 1` 和 `inspect-frames.mjs idle` 的路径检查均退出 `0`，该单份样本单独存放。[路径检查记录](probe/runs/path-check/idle/summary.json)

```powershell
$u = 'work/build-cache/ux-u'
$env:TEMP = $env:TMP = $env:TMPDIR = (Resolve-Path "$u/tmp").Path
$env:MOMO_WEBM_RUN = 'sample-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
$env:MOMO_QA_PORT = '2662'
node "$u/probe/record.mjs" idle 60
$env:MOMO_QA_PORT = '2663'
node "$u/probe/record.mjs" loaded 60
node "$u/probe/inspect-frames.mjs" idle loaded
```
