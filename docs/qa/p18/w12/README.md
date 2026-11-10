# P18-W12 画布视频放大

已新增「视频放大」节点，视频工具条「编辑 → 视频放大（SeedVR2）」在右侧创建并连线，创建不自动运行。节点底栏提供目标短边、模型、4n+1 批大小、原音轨开关及可选显存清理；运行进度、停止、视频预览、实际尺寸/耗时角标与资产收录已接入。

工作区：G:/Project/momo-wt/p18-w12；基线：9410a9e。本人直接实施，未调用其他 Agent/外部编码服务；未改 Rust、未安装依赖、未启动或重启 MOMO，未提交/推送，未读写用户 AppData。所有任务产物、缓存和浏览器配置位于本工作区 G 盘目录。

## 实现与取舍

- 图片/视频共享 enhanceSeedvrWorkflow 的输入说明解析、必填值构造、模型枚举与 cache_model/offload/tiled 加载器；图片旧链路 28 项定向回归通过。
- 按附件构造 LoadVideo → GetVideoComponents → SeedVR2 → CreateVideo → SaveVideo。原 fps 直接连回；关闭音轨时不传 audio。种子固定 42；3B Q4 优先，其他模型按 object_info 选择，默认标签显示实际选项。
- 参数按本次 object_info 范围/步长钳制，批大小向下取 4n+1。跨批重叠启用并钳在插件范围和批大小内，批量 1 关闭；未知必填输入在上传前拒绝。
- 附件的 PreviewAny 仅返回文本，SaveWEBM 也写 output；本轮使用 SaveVideo MP4/H.264，前缀 momo_tmp/seedvr2_video。**ComfyUI output/momo_tmp 下留有本次结果，可手动清理**。设置卡、节点参数提示和结果详情均说明；不删除用户 ComfyUI 文件。
- 取消在收到本任务 prompt_id 且仍推理时调用 interruptComfy；准备期不清队列，下载期只取消本次读取。不可用、缺节点、推理/下载失败均报中文原因，不重试、不自动换方式或模型。
- 超过 10 秒或预计超过 300 帧提示资源风险；估算包含 Q4/FP8/Q8/FP16 权重常驻、VAE/运行时与整段帧缓冲。帧数为时长×fps 的估算；浏览器拿不到原 fps 时暂按 30fps，只影响估算，实际工作流保留原 fps。模型内部未提供的阶段不伪造独立计时。

[ComfyUI 上传实现](https://github.com/Comfy-Org/ComfyUI/blob/master/server.py) 将 multipart 的 image 字段按原字节写入 input，不限制为图片；本轮沿用 uploadVideoToComfy，并由假服务核对上传完整视频字节。[SaveVideo/CreateVideo](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_video.py) 与 [PreviewAny](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_preview_any.py) 的输出方式也已核对。真实用户实例的上传与编码能力仍需沙箱外实跑。

## 改动文件

核心：

- src/core/types.ts
- src/core/stores/boardStore.ts
- src/core/runner.ts
- src/core/runControl.ts
- src/core/nodePreview.ts
- src/core/enhanceSeedvr.ts
- src/core/enhanceSeedvrWorkflow.ts
- src/core/enhanceSeedvrVideo.ts
- src/core/enhanceSeedvrVideoWorkflow.ts
- src/core/services/comfy.ts

界面与注册：

- src/modules/canvas/nodeCatalog.tsx
- src/modules/canvas/SmartCanvas.tsx
- src/modules/canvas/NodeEditMenu.tsx
- src/modules/canvas/canvas.css
- src/modules/canvas/VideoEnhanceConfigPanel.tsx
- src/modules/canvas/nodes/VideoEnhanceNode.tsx
- src/modules/settings/tabs/ComfyTab.tsx
- src/modules/settings/tabs/HotkeysTab.tsx

测试与说明：

- scripts/test-enhance-seedvr-video-workflow.mjs
- scripts/test-enhance-seedvr-video.mjs
- scripts/p18-seedvr-video-real.mjs
- scripts/test-node-controls.mjs
- scripts/run-task-coverage.json
- docs/使用说明/MOMO超清增强-使用说明.md
- docs/qa/p18/w12/：本记录、汇总 JSON、命令日志、16 张截图。

## 验收

| 命令 | 最后退出码 | 已验证范围 |
| --- | --- | --- |
| node scripts/test-enhance-seedvr-video-workflow.mjs | 0 | 7 组：真实 schema、连线、音轨、4n+1、钳制、缺节点/模型、不兼容必填项、旧新版输出、常驻权重/量化资源估算 |
| node scripts/test-enhance-seedvr-video.mjs | 0 | 10 组：新类型注册、真实组件菜单、HTTP/WS 桩链路、资产/下游、取消、错误、模型显示、清显存、三主题/窄窗口 |
| node scripts/test-enhance-seedvr.mjs | 0 | 图片版 28 组兼容性回归 |
| node --experimental-strip-types scripts/test-node-controls.mjs | 0 | 统一视频预览含 videoEnhance，现有媒体控制回归 |
| node node_modules/typescript/bin/tsc --noEmit | 0 | 项目类型检查；后续 npm build 再执行 tsc |
| npm run build -- --configLoader runner --outDir work/build-cache/p18-w12/dist | 0 | 前端构建；日志含大 chunk、本机 npm 与临时启动器警告 |
| node scripts/p18-seedvr-video-real.mjs --help | 0 | CLI 语法/参数入口 |
| 真实脚本的同配置 Node bundle/import 离线检查 | 0 | 产品工作流与 runComfyTemplate 可在 Node 导入，无服务请求 |
| node scripts/test-run-task-coverage.mjs | 1 | 全仓既有清单漂移；本任务新增项已逐条登记并独立比对，见 coverage-audit.json |
| MOMO_QA_SOURCE_REF=9410a9e node scripts/test-run-task-coverage.mjs | 1 | 同一测试在基线也失败，保留原断言，未批量重写旧清单 |
| node scripts/run-p13-integ.mjs --bundle-check | 0 | 154 通过 / 0 失败；22 无法静态覆盖，11 部分覆盖；43.1 分钟 |

每个命令的工作目录、G 盘缓存、退出码、耗时和原始日志保存在各子目录 command.json / command.log；总汇见 summary.json。bundle-check 使用 full 模式、10 槽和 1740–1749 范围，不运行业务断言或浏览器/模型。

前后核对：原画布视频放大入口/节点类型为 0，本轮各新增 1；创建保持 idle 且 0 次提交。桩成功/失败各仅提交 1 次；推理取消 interrupt/clear 各 1 次，预先取消与下载取消为 0 次全局中断；失败与取消不入库。图片链路保留 28 项通过。

协议桩复用仓库 16×16 黑色视频，并把假服务声明的分辨率上限设为 16，以验证一般范围钳制和实际下载尺寸；截图的 16×16 不是实际超分质量/速度结果。未放宽任何业务断言或模型门槛。构造器/核心模块先红灯；随后修复公开回调类型、隔离 Vite 依赖加载、菜单定位器歧义及默认模型标签错误，再取得最后结果。

截图（1440×960；窄窗口 760×820）：

| 主题 | 菜单 | 空态 | 运行 | 完成 |
| --- | --- | --- | --- | --- |
| 云白 | [菜单](browser/menu-light.png) | [空态](browser/empty-light.png) | [运行](browser/running-light.png) | [完成](browser/done-light.png) |
| 深空蓝 | [菜单](browser/menu-dark.png) | [空态](browser/empty-dark.png) | [运行](browser/running-dark.png) | [完成](browser/done-dark.png) |
| 深邃黑 | [菜单](browser/menu-black.png) | [空态](browser/empty-black.png) | [运行](browser/running-black.png) | [完成](browser/done-black.png) |
| 窄窗口 | [菜单](browser/menu-narrow.png) | [空态](browser/empty-narrow.png) | [运行](browser/running-narrow.png) | [完成](browser/done-narrow.png) |

## Claude 补跑

未执行真实 ComfyUI/GPU、原生 MOMO GUI 或主仓全量回归。合入后需主仓跑整套；沙箱外使用现有 ComfyUI 和 ffprobe 运行一次：

```powershell
node scripts/p18-seedvr-video-real.mjs http://127.0.0.1:8188 scripts/fixtures/agent-retained-video.mp4 --resolution 720 --batch 5 --ffprobe <ffprobe.exe路径>
```

脚本只提交一次，默认产物到 work/build-cache/p18-w12/real/：workflow.json、seedvr2-result.mp4、report.json。报告核对源/结果分辨率、fps、逐帧计数和音轨；失败保留结果/任务 ID，不重提。验证 UI 或原生宿主前请保留用户的在途任务与未保存编辑。

已清理本轮编译产物、测试缓存、临时脚本与浏览器配置，共 64.0 MiB（按文件逻辑字节统计）。清理前校验绝对路径均位于本工作区缓存内，链接点为 0；依赖目录条目数前后 27 → 27，未修改依赖。附件 video-object-info.json 保留。详见 cleanup.json。
