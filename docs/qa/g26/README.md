# GPT Image 2.6 接入（2026-11-12）

用户要求：加入 GPT Image 2.6 的模型配置与相关设置，含 GIF、SVG 等新功能；Claude 规划，Codex（Fast 档、两路并行）实现。

## 官方事实（OpenAI 接口参考与图片生成指南，2026-11-12 核对）

| 项 | 内容 |
|---|---|
| 型号 | `gpt-image-2.6-flare`（快）、`gpt-image-2.6-sunburst`（复杂创作）；无不带后缀的别名与日期快照 |
| 输出格式 | `png`/`webp`/`jpeg`/`gif`/`svg`（生成与编辑接口都列出） |
| GIF | `frame_count` 2–16（默认 9；指南写 64，社区实测超过 16 返回 400）、`frame_duration_ms` ≥20（默认 200，按 10ms 取整）；不支持流式、局部预览、蒙版、自定义压缩；需开通该型号 GIF 预览权限 |
| SVG | 只能 `n=1`；结果为 base64 的 SVG 文本；`svg.model` 只在开通 SVG 模型选择时需要（本轮不发送） |
| 复杂度 | `complexity` low/medium/high；不发时两型号按 high；不另收费 |
| 标注引导 | 编辑接口 `markup`：与首张原图同尺寸的透明 PNG，不能与 `mask` 同用；指南写 2.5 与 2.6 支持 |
| 未写明 | 2.6 的透明背景、xhigh/max 质量、任意尺寸——按与 2.5 相同处理，服务端拒绝时原样报出 |

## 任务与合并

| 任务 | 内容 | Claude 审查 / 合并 |
|---|---|---|
| 基线（Claude） | `ImageGenData` 加 `outputFormat/gifFrameCount/gifFrameMs/complexity`，`EditChannel` 加 `markup`；`modelMeta.ts` 加 `isGptImage26`、`gptImage26Features`、`gptMarkupSupport` | 两个 worker 共用的约定，先合入再派发 |
| g26-core | 2.5 识别处扩到 2.6（质量六档、型号说明、透明背景、模型目录同步、扩图尺寸）；`gptImageOptions.ts` 统一校验并组装 `output_format/frame_count/frame_duration_ms/complexity`；`markup` 编辑通道；结果按文件头识别 GIF/SVG（不再一律 PNG）；`sanitizeSvg` 清除脚本、事件、外链；GIF/SVG 作参考图或本地处理时统一转 PNG（GIF 第一帧、SVG 栅格化） | 审查要求续接修两处：①切到不支持的型号后残留的 2.6 设置改为不发送并在结果上说明（与界面「已不发送」一致），不再报错；②只有 GIF/SVG 请求强制单次提交，2.6 普通出图保持与 2.5 相同的重试行为。修后接受 |
| g26-ui | 生图参数浮层「输出 / 帧数 / 每帧时长 / 复杂度」；GIF/SVG 时透明背景禁用、SVG 锁单路 1 张；节点 GIF 角标「GIF · N 帧」、悬停播放、预览直接播放，SVG 角标；局部重绘「标注引导（GPT 2.5/2.6）」通道；设置「GPT Image 型号维护」同时查询 2.5/2.6；使用说明 `docs/使用说明/GPT Image 2.6.md` | 接受 |
| Claude 合并后小改 | 生图面板判断 2.6 能力前先做 Grsai 线路转换（与执行层一致）；标注引导模式下隐藏「保持原图尺寸」（该模式直接采用模型输出），改为灰字「采用模型原始输出」，使用说明补一句；`imagePixels.ts` 的 `loadImage`：调用方的 `blob:` 地址恢复原加载方式（g26-core 改成重新读取并回收，`test-parts-cross-origin`「调用方 blob 不被回收」失败），只对 `data:` 形式的 GIF/SVG 转 PNG | 主仓复跑通过 |
| 长任务清单（Claude） | 快档里 `test-run-task-coverage` 要求登记本轮新增的异步入口：`imagePixels.rasterizeImageBytes`、`imageUpload.prepareImageReference/prepareReference`、`maskCanvas.maskToMarkup`、`llm.prepareVisionMessages` 调用 2→3，以及 `ui/imageMedia.tsx` 的 GIF 帧数读取缓存。逐个核对：均为沿用调用方取消信号与归属的格式转换/请求准备或只读缓存，没有独立提交模型或写入；按同文件既有条目登记 | 单独复跑通过 |

## 验证（主仓）

- 新增 10 个测试（`test-gpt-image-26*.mjs` 7 个、`test-g26-*-ui.mjs` 3 个）全部通过；worker 缺夹具的 `test-parts-mask`、`test-codex-strict-adapter`、`test-p13-integration-runtime`、`test-vector-parts-vision-runtime` 通过；`test-parts-p5b-suite` 通过，`test-parts-p6c-suite` 第一次因上述 `blob:` 回退失败 1 项，修后 `test-parts-cross-origin` 17/17。
- `tsc`、构建通过。快档回归结果见下。
- 没有发真实付费请求：GIF 预览权限、SVG 实际效果、2.6 透明背景与 xhigh/max 质量需要用户账号真实验证。

## 快档回归

`--quick`（打包预检＋历史耗时 ≤60 秒的离线测试＋链路冒烟，全速，72.5 分钟）：打包预检 577 通过、0 失败；测试 669 通过、4 失败，全部已处理：

| 失败项 | 原因 | 处理 |
|---|---|---|
| test-run-task-coverage | 新增异步入口未登记 | 见上「长任务清单」 |
| test-scene-runner、test-canvas-task-runner | 测试替身只按静态 `import {…}` 生成同名导出，runner 新代码用 `const {…} = await import(…)` 动态取 `grsaiGptRoute` 等 | 两个测试的替身解析同时识别动态导入的名字（只匹配标识符列表），并补「非 2.6 型号」的替身值；断言不变 |
| test-vector-palette-worker-runtime | **产品回退**：`decodeImagePixels` 把浏览器英文原文（The source image could not be decoded.）带给用户，原来是中文「图片解码失败」 | GIF/SVG 转换失败保留中文原因，普通解码失败恢复「图片解码失败」 |

四项连同跨源、2.6 输入/runner 测试及 7 项链路冒烟单独复跑 13/13 通过；`tsc` 0。

**未跑整套回归**（改到 `types.ts` 等共用层按规则应在提交前跑一次，约 2.5 小时，用户要求先提交）。

## 真实出图验证（用户 OpenAI 账号，调试实例按操作流程，2026-11-12）

| 项 | 修复前 | 修复后 |
|---|---|---|
| 设置 → 更新模型列表 | OPENAI 同步出 2.6 Flare/Sunburst | — |
| 静态图（复杂度低、质量低） | 7.1 秒 1024² PNG | — |
| GIF | 4 帧×单帧 1024² 被拒（各帧拼成总图，长边不能超过 3840）；改 512² 后 20 秒成功，4 帧×250ms | 单帧尺寸缺省「自动」（官方推荐）：请求 size=auto，接口选 512²，11 秒成功；每帧上限 2000ms；拼图超限报错翻成中文建议 |
| SVG | 被拒：账号要求 `svg.model`；官方指南写明编辑接口不支持 SVG | 新增「SVG 生成模型 / 推理强度」；SVG 只能文字生成（有参考图时提交前拦下）。`gpt-6.1-terra` 64 秒生成 35 条路径的矢量图 |
| 透明背景 | 画面正确，但 2.6 主体 Alpha=254，诊断误报透明 100% | 生成诊断按 Alpha<250 统计：45.8% |
| 标注引导 | 标注把目标整块涂红盖住，模型改错了耳机罩 | 标注层只画轮廓线，模型改对了圈出的耳机罩 |

实际计费请求 7 次（另 2 次被接口拒绝，不收费）。修复由 g26-fix（Fast 档）完成，主仓复跑相关测试全部通过；markup 测试改读固定夹具 `work/build-cache/g26-fixtures/g26-transparent.png`（真实结果，本机，不入库，不清理）。证据 `real/`、`fix/`。

修复合入后打包预检：577 通过、0 失败（186 项不支持静态预检、153 项部分覆盖，与之前相同）。
