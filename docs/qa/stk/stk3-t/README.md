# stk3-t：合并后测试替身与快照跟进

基线 `abba0d82`，工作区 `G:/Project/momo-wt/stk3-t`。目标 15 项全部退出 0；补充集 15 项中 13 项退出 0、2 项因缺历史夹具退出 1；异步入口覆盖退出 0。共 32 项：30 通过、2 失败（含预检发现后追加的画布运行器用例）。`tsc` 和构建均退出 0。

只修改 17 个测试脚本与 1 份审查后的快照，产品 `src/`、Rust、依赖、驱动、策略登记和断言门槛均未变；未提交、未推送、未调用外部编码服务或真实收费模型。内置子代理只分担互不重叠的测试文件/纯描述核对；主代理检查实际 diff 并串行运行行为验收。界面无产品改动，截图是现有测试宿主的三主题及窄窗口证据。

## 环境与命令

- TEMP/TMP/TMPDIR、缓存、构建均位于本工作区 G 盘的 `work/build-cache/stk3-t`；`node_modules` 保持只读链接点，未安装依赖。
- 开跑检查 Windows TCP 保留段，3320–3339 不在保留列表；所有驱动设置 `MOMO_QA_PORT=3320`、`MOMO_QA_PORT_END=3339`、`MOMO_QA_JOBS=1`、`MOMO_QA_BROWSER_JOBS=1`。仅一个测试/预检驱动同时运行。
- 行为测试：`node scripts/run-p13-integ.mjs --normal --family=<agent|codex|canvas|mock|sticker|run> --skip-build --no-cache <逐项脚本>`。每组实际命令及退出码见 [summary.json](summary.json)，驱动标准输出见 [logs](logs)。没有运行整套行为回归、真实 GPU/ComfyUI/OCR/远端模型。
- 类型：`node node_modules/typescript/bin/tsc --noEmit`，退出 0；构建：`npm run build -- --configLoader runner --outDir work/build-cache/stk3-t/dist`，退出 0。构建有现有大 chunk 提醒，无错误。
- 行为集完成后只运行一次全目录静态预检：`node scripts/run-p13-integ.mjs --normal --bundle-check --skip-build`，退出 1；616 通过、1 失败、196 无法静态还原，其中已通过项 99 为部分覆盖。唯一失败为 test-canvas-task-runtime 的 modelMeta 桩缺 normalizeGptImageSize；预检发现后已补接真实纯模块，并用普通档单独跑该用例退出 0，直接验证了同一 esbuild 链接入口。按约定未第二次运行全目录预检，保留该次预检原始退出码，不将后续单项验证改写成整次预检通过。完整入口范围与限制见 [bundle-check.json](bundle-check.json)。无法静态还原和部分覆盖不算行为测试通过。

## 每项修改理由与断言强度

以下脚本均在 `scripts/`。保留原工作区 CRLF，并逐文件核验无混合换行；仓库 Git blob 为 LF、检出为 CRLF，摘要分别保留基线 Git blob 与当前工作文件的 SHA-256 及换行统计。

| 文件 | 修改理由与保留的边界 |
| --- | --- |
| `test-agent-paid-enhance-chain.mjs` | AST 抽取落图函数遗漏新 import；从真实纯模块导出并注入 `agentCanvasTaskTitle`，保留原执行边界与全部断言。 |
| `test-agent-paid-edits-chain.mjs` | AST 抽取落图函数遗漏新 import；从真实纯模块导出并注入 `agentCanvasTaskTitle`，保留原执行边界与全部断言。 |
| `test-agent-derived-local-chain.mjs` | AST 抽取落图函数遗漏新 import；从真实纯模块导出并注入 `agentCanvasTaskTitle`，保留原执行边界与全部断言。 |
| `test-agent-paid-lighting-chain.mjs` | AST 抽取落图函数遗漏新 import；从真实纯模块导出并注入 `agentCanvasTaskTitle`，保留原执行边界与全部断言。 |
| `test-agent-derived-local-chain-cutout-hybrid.mjs` | AST 抽取落图函数遗漏新 import；从真实纯模块导出并注入 `agentCanvasTaskTitle`，保留原执行边界与全部断言。 |
| `test-agent-derived-local-chain-video.mjs` | AST 抽取落图函数遗漏新 import；从真实纯模块导出并注入 `agentCanvasTaskTitle`，保留原执行边界与全部断言。 |
| `test-agent-derived-plan.mjs` | AST 抽取落图函数遗漏新 import；从真实纯模块导出并注入 `agentCanvasTaskTitle`，保留原执行边界与全部断言。 |
| `test-agent-media-offline-chain.mjs` | AST 抽取落图函数遗漏新 import；从真实纯模块导出并注入 `agentCanvasTaskTitle`，保留原执行边界与全部断言。 |
| `test-agent-video-plan-options.mjs` | AST 抽取落图函数遗漏新 import；从真实纯模块导出并注入 `agentCanvasTaskTitle`，保留原执行边界与全部断言。 |
| `test-agent-derived-write-guards.mjs` | u 的配字模块新增依赖尺寸校验与 PNG 编码；尺寸校验按 AST 接真实纯 `checkImageSize`，`canvasPng` 仍是抛错的受控执行桩。像素读取只允许既有内存夹具，写入/变更防护断言不变。 |
| `test-agent-multi-human.mjs` | 同样补齐上述导出；尺寸校验接真实声明，编码、读取与转换仍拒绝真实执行，人工确认/零收费断言保留。 |
| `test-codex-structured-output.mjs` | `AGENT_TEXT_LABELS` 真实声明移到只依赖类型的 `canvasTask/textDisplay.ts`，改在新位置抽取；schema 的其他真实声明仍来自 `textContract.ts`。严格格式、键序和运输断言不变。 |
| `fixtures/agent-paid-descriptors.json` | 逐字段核对 14 类能力、31 个派生 schema，仅 `context.storyboard.purpose` 与 `descriptors.storyboard.purpose` 两项变化：分镜仅用于明确视频需求、每镜 time 必填，普通 N 张图片走 imageGen。来自 n2（storyboard-planning 测试默认证据目录为 stk3-n2）已合并的 `derivedCapabilities/multiNative.ts` 有意路由文案。q 的六档画质、u/v 其余目录/schema 已一致，无需盲目刷新。保留 2 空格、CRLF、未转 ASCII 的中文、键序，完整序列化相等断言及旧 vectorize 快照不变。 |
| `test-agent-goal-review-facts.mjs` | 两处完整 deepEqual 精确增加 v 的 `goalMediaParameters.ts` 参数事实。imageGen 的配置/成功请求/实际输出尺寸与实际数量分开；第一项 count=1，防伪项配置 count=120 而采用数量仍为 1，empty/failed 仍为 0、video 仍为 2。历史账本无新式请求，因此 requests=[]；1×1 来自本测试明确的 dimensions 端口。数量、归属、当前 attempt、删除/其他 run/task/board 和幂等断言全部保留。 |
| `test-agent-run-preset.mjs` | 通过真实 `updateMockPreferences({enabled:true})` 打开开发开关，并 finally 关闭。M 会过滤 Settings 中手造的测试服务商，且只接受开发入口发布的型号，因此执行夹具改用 `getMockProviderCard()` 的两种真实型号；原按 ID/协议的零费用断言仍逐项核对，原估价 0、test billing、免确认、耗尽 API 预算仍成功、一次执行断言保留，并新增实际 modelId 与 submitted=1 断言。新增关闭开关的显式型号/助手选模/全局默认三路用例，全部拒绝且零节点、零 flow、零提交；显式入口先报精确型号不存在，另外两路报开关未开，按各真实入口精确断言，不笼统匹配任意失败。 |
| `test-agent-append-landing-consistency.mjs` | 补充集实跑同样遇到标题 ReferenceError，导致受控落图失败/固定 ID 冲突断言未到达目标路径；接真实标题纯函数，不改落图/回滚断言。修改前 17 通过/6 失败，修改后完整通过。 |
| `test-agent-review-stability.mjs` | 手造任务缺少 `AgentTaskDraft.goal:string`；新文字用途路径读取 goal.trim()，4 项技能提交用例提前 TypeError。只给公共夹具补中性 `goal:'目标'`，技能来源拒绝、冻结规则、签名和提交次数断言不变。修改前 16 通过/4 失败，修改后完整通过。 |

另有预检追加修复：`test-canvas-task-runtime.mjs` 的 modelMeta 桩从真实纯模块重导出 normalizeGptImageSize，并仅为该桩设置解析目录。标题新增引用带入配字元数据及延迟执行分支，故另补两个最窄执行边界：assetFiles.fetchBytes 拒绝；imagePixels 真实抽取 checkImageSize，rasterizeImageBytes/imageCanvas/canvasPng/loadImage 全部拒绝。没有补出可工作的网络配置，原识图/家族桩和全部计划、持久化、撤销、布线断言不变。普通档追加验证见 [日志](logs/test-canvas-task-runtime.log)，退出 0；无需修改产品。

完整两项快照 before/after 与参数事实见 [contract-diff.json](contract-diff.json)。没有删除断言、改阈值、样本特判、扩大执行放行或为缺夹具编造替代输入。

## 15 项目标前后结果

修改前的 15 项退出 1 来自用户提供的主仓实测 [main-failures.log](logs/main-failures.log)，不冒充本工作区重跑。本地另在修改前复现 write-guards、multi-human 缺导出与 run-preset 开关错误：三项均退出 1，具体堆栈见对应 `*-baseline.log`。下面最终结果全在本工作区用普通档独立运行；每项执行时脚本 SHA 与最终脚本相同，无测试缓存命中。

| 测试 | 修改前退出码 | 最终退出码 | 证据 |
| --- | --- | --- | --- |
| `test-agent-paid-enhance-chain.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-paid-enhance-chain.log) |
| `test-agent-paid-edits-chain.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-paid-edits-chain.log) |
| `test-agent-derived-local-chain.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-derived-local-chain.log) |
| `test-agent-paid-lighting-chain.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-paid-lighting-chain.log) |
| `test-agent-derived-local-chain-cutout-hybrid.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-derived-local-chain-cutout-hybrid.log) |
| `test-agent-derived-local-chain-video.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-derived-local-chain-video.log) |
| `test-agent-derived-plan.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-derived-plan.log) |
| `test-agent-media-offline-chain.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-media-offline-chain.log) |
| `test-agent-video-plan-options.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-video-plan-options.log) |
| `test-agent-derived-write-guards.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-derived-write-guards.log) |
| `test-agent-multi-human.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-multi-human.log) |
| `test-codex-structured-output.mjs` | 1（主仓历史） | 0 | [日志](logs/test-codex-structured-output.log) |
| `test-agent-derived-registry.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-derived-registry.log) |
| `test-agent-run-preset.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-run-preset.log) |
| `test-agent-goal-review-facts.mjs` | 1（主仓历史） | 0 | [日志](logs/test-agent-goal-review-facts.log) |

## 指定检索补充集与覆盖

按用户指定检索等价执行 `rg -l -g 'test-*.mjs' 'aiWire|taskDisplayTitle|textDisplay|imageCaptionPixels|stickerPixel' scripts`，最终匹配 25 项，去掉已列入目标集的 10 项后，额外 15 项如下。不是整套行为回归。新增 textDisplay 引用使 structured-output 自然进入检索结果，已在目标表执行一次。

| 额外测试 | 退出码 | 结果 | 证据 |
| --- | --- | --- | --- |
| `test-agent-append-landing-consistency.mjs` | 0 | 通过 | [日志](logs/test-agent-append-landing-consistency.log) |
| `test-agent-canvas-clean-ui.mjs` | 0 | 通过 | [日志](logs/test-agent-canvas-clean-ui.log) |
| `test-agent-canvas-clean.mjs` | 0 | 通过 | [日志](logs/test-agent-canvas-clean.log) |
| `test-agent-comfy-recovery.mjs` | 0 | 通过 | [日志](logs/test-agent-comfy-recovery.log) |
| `test-agent-review-stability.mjs` | 0 | 通过 | [日志](logs/test-agent-review-stability.log) |
| `test-agent-sticker-preset.mjs` | 0 | 通过 | [日志](logs/test-agent-sticker-preset.log) |
| `test-agent-task-display-title.mjs` | 0 | 通过 | [日志](logs/test-agent-task-display-title.log) |
| `test-agent-text-deliverables.mjs` | 0 | 通过 | [日志](logs/test-agent-text-deliverables.log) |
| `test-agent-text-only-task-scope.mjs` | 1 | 缺历史夹具，需主仓补跑 | [日志](logs/test-agent-text-only-task-scope.log) |
| `test-agent-user-status.mjs` | 0 | 通过 | [日志](logs/test-agent-user-status.log) |
| `test-canvas-wire-apply.mjs` | 0 | 通过 | [日志](logs/test-canvas-wire-apply.log) |
| `test-mock-provider-billing.mjs` | 0 | 通过 | [日志](logs/test-mock-provider-billing.log) |
| `test-sticker-performance.mjs` | 0 | 通过 | [日志](logs/test-sticker-performance.log) |
| `test-sticker-split.mjs` | 1 | 缺历史夹具，需主仓补跑 | [日志](logs/test-sticker-split.log) |
| `test-sticker-ui.mjs` | 0 | 通过 | [日志](logs/test-sticker-ui.log) |

`test-run-task-coverage.mjs` 退出 0，见 [日志](logs/test-run-task-coverage.log)。新增内容仅测试宿主/夹具，没有新增产品异步入口，无需改 `run-task-coverage.json`。

## 未通过与主仓交接

1. `test-agent-text-only-task-scope.mjs` 退出 1：缺 `work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt`。测试已执行到历史文本读取，ENOENT 保留在日志中；没有制造输入或跳过断言。
2. `test-sticker-split.mjs` 退出 1：Worker/主线程一致性用例缺 `work/build-cache/g26-fixtures/g26-transparent.png`。其余 15 个用例（含现有真实 2.6 表情整图）通过，缺图项未视为通过；没有用 `--pure` 隐去浏览器分支。

请 Claude 在具备这两份原始夹具的主仓，普通档补跑以上两项。无需重跑已经确认脚本 SHA 一致的本轮 15 项；合并后的整套回归按主仓统一安排。`scripts/qa/p18-integ-outside.json` 未改，未申请增加预期失败或排除登记。未发现需要修改产品代码的证据。

## 截图与清理

现有助手确认/完成文案宿主共 6 张：云白/深空蓝/深邃黑，各 320px 与 520px；见 [screenshots](screenshots)。用例布局检查、页面异常/外部请求/真实模型调用均通过，26/26 个 preset 用例见 [preset-cases.json](preset-cases.json)。

构建/临时清理状态以 [summary.json](summary.json) 的 cleanup 为准；历史只读夹具、node_modules 链接点、源码及主仓进程不做清理。

已确认记录到的 32 个测试子进程与 1 个新增浏览器进程均退出。清理任务缓存、构建 dist、临时脚本和两份 guards 编译宿主的命令在 CreateProcess 前被自动审批审查拒绝，工具仅返回 `blocked by policy`。没有删除文件，没有换工具或命令绕过；本轮缓存保留在 G 盘任务目录。证据已归档并独立于待清理缓存。
