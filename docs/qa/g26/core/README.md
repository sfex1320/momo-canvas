# GPT Image 2.6 核心层验收

基线：`591dd019`；当前工作区：`G:/Project/momo-wt/g26-core`。**核心层，无界面**，g26-ui 负责控件、预览及使用说明。未改 Rust、价格表、Agent 规划/schema、Codex 会员实现；未提交、未推送。

## 2026-11-12 审查后小修正

本次只修改 gptImageOptions.ts、runner.ts、services/imageGen.ts、两份 G26 测试以及本验收记录，不触碰界面或其他工作区。

- runner 和协议准备入口共用 filterGptImageOptions；按路由后的型号能力先过滤本次 outputFormat/gifFrameCount/gifFrameMs/complexity，再进行校验。节点数据和历史参数保留原值；结果说明“当前型号不支持 GIF/SVG，已按静态图片生成”。帧数/时长等残留值即使越界也不参与本次静态请求校验。
- 支持 2.6 的 GIF/SVG 继续严格校验；markup 独立保留支持与互斥检查。普通 PNG 不强制单次提交，GIF/SVG 与已有严格任务保持单次提交。
- 原“非 2.6 的 GIF/SVG 必须报错”断言按本次明确要求改为：不报错、不发送全部四类新参数、结果有原因说明、原输入不变；覆盖 2.5/2/Seedream/Codex/自定义/Gemini。
- 原“所有 2.6 都是单次提交”断言改为：GIF/SVG 为单次提交；2.6 普通 PNG/未选格式与 2.5 相同，保持原重试设置。支持型号上的 GIF/SVG 限制没有放宽。

新增场景先在修改前复现：请求测试退出码 1、runner 测试退出码 1；修正后全部通过。最新逐项退出码、实际日志见 [审查修正汇总](review-fix/summary.json)。

| 本次命令 | 退出码 |
| --- | --- |
| node scripts/test-gpt-image-26-assets.mjs | 0 |
| node scripts/test-gpt-image-26.mjs | 0 |
| node scripts/test-gpt-image-26-runner.mjs | 0 |
| node scripts/test-gpt-image-26-vision.mjs | 0 |
| node scripts/test-gpt-image-26-inputs.mjs | 0 |
| node scripts/test-gpt-image-26-vector-inputs.mjs | 0 |
| node scripts/test-gpt-image-26-markup.mjs | 0 |
| node scripts/test-image-upload.mjs | 0 |
| npx --no-install tsc --noEmit | 0 |
| node scripts/test-image-gen-diagnostics.mjs | 0 |
| node scripts/test-image-request-compat.mjs | 0 |
本次只运行指定测试和额外两项直接相关的请求/诊断回归；未重跑整套业务回归或构建，未发真实模型请求。

## 已实现

- Flare / Sunburst 与前缀别名识别；2.6 沿用 2.5 的透明背景、六档质量和尺寸规则，目录更新同时导入两代。
- 新输出参数只在 OpenAI 协议 2.6 发送；GIF 帧数 2–16 的整数，每帧至少 20ms，四舍五入到 10ms；缺省帧数/时长/复杂度不注入默认值。GIF 不带蒙版；GIF/SVG 不能同时请求透明；SVG 数量和并行必须都为 1，超限报错、不静默改数。
- multipart 标注文件为 markup.png，与原图成对缩放。2.5/2.6 OpenAI 支持；其他型号/协议、缺原图、与 mask 同用均在请求前拒绝。笔迹之外完全透明，按编辑器红色笔迹颜色生成；采用模型原始结果，不把标注当成局部合成蒙版。
- 文件头优先于 output_format/dataURL MIME，声明冲突保存到结果诊断；GIF 保存 image/gif，SVG 保存 image/svg+xml。模型 SVG 在展示/收录前清除脚本、事件、外部链接、DTD 和危险样式；正常图形、内部引用、安全样式保留。
- GIF 尺寸取第一帧逻辑画布；SVG 读取 width/height/viewBox；无固有尺寸显示“矢量，无固定像素尺寸”，不使用浏览器 300×150 默认值误报尺寸。
- 仅支持的 GIF/SVG 输出（以及原有严格任务）强制单次提交，不自动重试或换模型；普通 2.6 PNG 与 2.5 沿用原重试/备用设置。服务器原 message、param、code 保留；GIF/SVG 权限错误提供中文说明。不发送 response_format、svg 模型选择参数、stream、partial_images 或压缩字段。

## 请求录制对照

`test-gpt-image-26.mjs` 用 `git show 591dd019:src/core/services/imageGen.ts` 编译基线适配器，录制当前/基线实际请求。12 组旧请求全部相同：JSON 比较完整序列化字符串；multipart 比较字段顺序、字符串值、文件名、MIME 与文件原始字节（随机 boundary 不作为稳定字节比较对象）。不发真实网络请求。完整对照见 [request-before-after.json](request-before-after.json)。

| 情况 | 基线 / 旧请求 | 本轮行为 |
| --- | --- | --- |
| 无新字段、2.5、普通型号 | 原有 model/prompt/n/size 等字段 | 请求内容保持一致 |
| 2.6 GIF | 不识别新字段 | output_format=gif、frame_count、frame_duration_ms、complexity |
| 2.6 SVG | 不识别新字段 | output_format=svg，n=1；多张/多路零请求 |
| 2.6 PNG/旧 PNG | 原静态路径 | 明确选 PNG 才发送；帧参数不发送 |
| 其他型号 / Codex / 自定义协议 | 原通道 | 残留输出格式、帧设置和复杂度均不带入本次请求；GIF/SVG 不报错，结果说明按静态图片生成，节点值保留 |
| 标注 edits | 不支持 markup | 原图 + markup.png，不带 mask |

示例 GIF JSON（prompt=隔离测试，6 帧、137ms）：

```json
{"model":"gpt-image-2.6-flare","prompt":"隔离测试","n":1,"size":"1024x1024","output_format":"gif","frame_count":6,"frame_duration_ms":140,"complexity":"medium"}
```

## 下游入口核对

| 入口 | 实际处理与验证 |
| --- | --- |
| services/imageGen.prepareImageRequest → imageUpload.prepareImageUpload | 无论是否启用压缩，所有家族先处理参考副本；GIF 已转成 PNG 第一帧，SVG 已栅格化为 PNG；说明保存到生图结果诊断 |
| OpenAI edits / Gemini / Seedream 等 OpenAI 兼容及自定义图片协议 | 共用上述入口；PNG/JPEG/WebP 旧字节不变；标注/蒙版与首图同步坐标 |
| ComfyUI uploadImageToComfy | 共用 rasterizeImageBytes，上传内容检查为 PNG 文件头；进度说明转换；未连接真实 ComfyUI |
| 拆件：maskCanvas.loadImg、imagePixels.loadImage、imagePixelBytes、decodeImagePixels | GIF 固定第一帧，SVG 清理后栅格化；Worker 正常接收 PNG。直接在缺少 SVG 解码能力的 Worker 读 SVG 会给出先另存 PNG 的明确提示 |
| 本地放大：runner.runEnhanceLocal | 原生推理输入先走 imagePixelBytes，转换说明写结果详情；真实模型未运行，离线 runner/原生桩路径已验 |
| SeedVR / 矢量放大 | 已核对 readImagePixels / imagePixelBytes 共用入口，实际硬件链路留主仓 |
| 结构化矢量 probeVectorAsset / 旧智能矢量 prepareSmartVectorInput | 输入副本转 PNG，保留原始字节 SHA 和工程包；原生引导回评也使用 PNG。16384 长边 / 64MP 旧限制不放宽，超限明确拒绝 |
| 图库 assetStore.collect → assetFiles.storeAssetFile | 真实生产函数 + 内存文件桩验证 .gif/.svg 扩展名、MIME、文件大小及字节完全一致 |

参考图转换沿用上传尺寸上限；本地通用入口默认 8192 长边 / 24MP；矢量路径保留既有 16384 / 64MP 上限并拒绝超限。原 GIF/SVG 资产与无损工程包不转码。

## 官方说明未逐项明确的内容

本轮采用任务提供的 2026-11-12 官方核对结论；链接仍为 [OpenAI 图片生成指南](https://developers.openai.com/api/docs/guides/image-generation)。透明背景、xhigh/max 质量、任意尺寸按 2.5 同等规则发送；服务器拒绝则保留原始原因；GIF/SVG 不自动降低质量、改尺寸、换格式或换模型，普通 PNG 沿用原重试和备用设置。GIF 使用任务提供的实测上限 16 帧，超过上限在本地拒绝，不按指南摘要 64 帧发送。未发送需单独开通的 SVG 模型选择对象。

`pricing.ts` 保持每张估算；**2.6 实际按 token 计费，官方说明单张可能高于 2.5**。本任务没有付费调用，因此没有验证实际账单、账号 GIF/SVG 权限或真实画质。

## 改动文件

核心：

- src/core/imageInfo.ts
- src/core/imagePixels.ts
- src/core/imageUpload.ts
- src/core/maskCanvas.ts
- src/core/modelCatalog.ts
- src/core/modelMeta.ts
- src/core/nodeEdit.ts
- src/core/paidImageEditCore.ts
- src/core/runner.ts
- src/core/services/comfy.ts
- src/core/services/imageGen.ts
- src/core/services/imageResult.ts
- src/core/services/llm.ts
- src/core/types.ts
- src/core/vectorRebuild/runner.ts
- src/core/vectorRebuild/smartNative.ts
- src/core/vectorRebuild/store.ts
- src/core/gptImageOptions.ts
- src/core/sanitizeSvg.ts

测试/测试入口：

- scripts/qa/image-upload.mjs
- scripts/test-agent-goalrun-strict-schema.mjs
- scripts/test-agent-image-request-dispatch.mjs
- scripts/test-agent-multi-human.mjs
- scripts/test-agent-paid-enhance-chain.mjs
- scripts/test-chat-continuity.mjs
- scripts/test-codex-key-order.mjs
- scripts/test-codex-schema-types.mjs
- scripts/test-codex-strict-required.mjs
- scripts/test-codex-structured-output.mjs
- scripts/test-codex-whitespace-loop.mjs
- scripts/test-edit-resolution-compose.mjs
- scripts/test-image-continuity.mjs
- scripts/test-image-request-compat.mjs
- scripts/test-model-request-scope.mjs
- scripts/test-parts-comfy-engine.mjs
- scripts/test-parts-mask-runtime.mjs
- scripts/test-parts-svg-text-runtime.mjs
- scripts/test-parts-text-vector.mjs
- scripts/test-prompt-output.mjs
- scripts/test-vector-rebuild-core.mjs
- scripts/test-vector-rebuild-lifecycle.mjs
- scripts/test-gpt-image-26-assets.mjs
- scripts/test-gpt-image-26-inputs.mjs
- scripts/test-gpt-image-26-markup.mjs
- scripts/test-gpt-image-26-runner.mjs
- scripts/test-gpt-image-26-vector-inputs.mjs
- scripts/test-gpt-image-26-vision.mjs
- scripts/test-gpt-image-26.mjs
- scripts/test-image-upload.mjs

## 验收与限制

各项原始退出码、修复后复跑和静态预检范围见 [summary.json](summary.json)。新增 G26 请求、runner、标注、输入、安全、矢量和资产链路全部通过；上传压缩 19 项、拆件蒙版 8 组、放大方式及模型接续离线测试通过。类型检查和前端构建退出码均为 0（构建保留既有大 chunk 警告）。

首轮相关回归 52 项：43 通过、9 失败；其中测试桩/路径/端口继承/并行编辑时点问题在修正或稳定源码下定点复跑，最终仅剩下面三项需要真实夹具（退出码仍保留为 1，不记通过）：

- test-p13-integration-runtime.mjs：缺 work/build-cache/parts-fixtures/real-20261106/job.fixture.json。
- test-parts-mask.mjs：缺 work/build-cache/parts-fixtures/redraws/manifest.json；前六组纯像素/流程检查已经通过，整项未通过。
- test-vector-parts-vision-runtime.mjs：缺 work/build-cache/parts-fixtures/autumn-poster-screenshot.png，图片解码失败后页面未挂载；主仓补夹具后复跑。

- 追加检查 test-codex-strict-adapter.mjs：缺 work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json，退出码 1；没有跨工作区寻找或伪造历史数据。

静态预检首次 757 入口：569 通过、5 缺桩失败、183 不支持静态还原，耗时 1637 秒。修复五处后，视觉共用入口新增依赖按此前实际输入图筛选定点预检 31 项：27 通过、1 缺桩、3 不支持静态还原；最后一项矢量核心补桩后单独预检通过（1/1，退出码 0）。合并有效静态结果中已无失败；动态未覆盖仍明确保留。

视觉对话 prepareVisionMessages 也复用同一转换器（1600 长边），GIF/SVG 始终 PNG，普通 PNG/JPEG 仍走原压缩路径；未改 Codex 分支、模型/账号或输出 schema。新视觉测试 8 项与 14 项追加旧对话/视觉/矢量测试通过，另一项历史夹具缺失见上。

正常转换和“矢量，无固定像素尺寸”留在结果说明，不会作为尺寸错误进入错误中心；真实尺寸偏差仍会记录。新 runner 测试 7 组覆盖两条路径。

按任务分工未跑整套业务回归、真实 GPU/ComfyUI/OCR/Python/网络/付费模型、桌面应用或 g26-ui 的视觉验收；没有启动、重启或强杀 MOMO，没有访问用户 AppData。建议主仓补跑上述四项夹具测试与一次整套回归，再按既定授权做真实 2.6 GIF/SVG/markup 接口验收。未修改预期失败/排除登记文件。

## 既有断言与测试修正理由

**主轮未放宽既有业务断言；本次审查小修正仅更新两个已被最新产品要求取代的 G26 预期，理由见下方。**

- image-request-compat：每个用例重置 uploads/codex 计数，仍断言不支持请求的准备/调用次数为 0；原测试计数跨用例累计，新统一参考准备入口使旧隔离缺陷暴露。
- image-continuity、agent-image-request-dispatch：新增纯函数接真实实现；静态内嵌图测试的资产读边界继续拒绝，未放行文件/网络。
- agent-paid-enhance-chain：补共享 PNG 读取边界，仍核验本地接续输入哈希必须等于本次模型原始结果。
- agent-multi-human、edit-resolution-compose：只补缺失导出，误调用仍抛错。
- parts-comfy-engine：只原样接受合法 PNG 的测试桩，其他格式拒绝；真实 GIF/SVG 转换由新增像素测试验证。
- parts-mask-runtime：访问本次生成的 cache/index.html，支持 MOMO_QA_CACHE；原来固定旧目录导致测试没有加载本次页面。
- image-upload：复用原 19 项断言，端口由 MOMO_QA_PORT 提供，证据写 MOMO_QA_EVIDENCE；新增可自动运行的隔离 Vite 入口。
- p13-integ-driver：源码未修改；以任务起始端口 2800 单独复跑通过，避免嵌套清单继承父测试单个高位端口后剩余范围少于并发槽位。

- 视觉对话/Codex 的旧适配器测试：新增参考副本边界桩，GIF/SVG 误入旧桩会报错，旧参数/严格 schema/停止/流式断言全部保留；新视觉测试走真实转换器。
- goalrun-strict-schema 与 vector-rebuild-lifecycle：缓存和端口接受既有环境变量，不放宽业务断言。
- parts-svg-text-runtime 与 parts-text-vector：广泛 service 桩排除 imageResult，真实加载纯嗅探/安全函数，其余执行边界保持隔离。

所有构建、缓存与临时文件位于 G 盘本工作区；最终证据体积与清理结果记入 summary.json。

清理限制：自动审批拒绝递归清理本轮 work/build-cache/g26-core，工具仅返回 blocked by policy。未改用其他命令或工具绕过；本轮 G 盘缓存保留，约 327.6 MiB，释放 0。源码、证据与 node_modules 均保留，依赖目录条目数仍为 27。最终证据约 525.0 KiB（小于 20MB）。
