# P19 titles：任务卡短标题

基线：`cffff687`（snap14）。工作区：`G:/Project/momo-wt/p19-titles`。本次只调整展示，未改规划 schema、执行要求、总控上下文、Rust、设置、依赖或模型请求；未提交、推送或启动 MOMO。

审查续修：倍率仅在展示时保留最多 2 位小数并去掉末尾 0，run9 的 `4.824499411071849` 显示为“4.82 倍”，`4` 和 `1.5` 分别显示为“4 倍”和“1.5 倍”，不改写 `task.data`；视频放大目前使用目标短边参数，其他种类没有直接展示倍率的入口；本次指定四项复跑均退出 0，日志在 `work/build-cache/p19-titles/factor-review/`。

## 改动

- `src/core/agentRuntime/taskDisplayTitle.ts`：纯标题函数，复用派生能力的 `assetName`、图片编辑操作的 `label` 和 `ENHANCE_ENGINES`，不复制派生能力名称表；实际产物尺寸/路径数优先，未产出时显示目标长边或倍率。生成类取清洗后的首句，连省略号最多 18 个字符；先清理完整 ID、画布编号与长十六进制签名，再截短。
- `src/core/agentRuntime/agentPlainText.ts`：原有内部术语替换函数原样移入纯模块；`agentUserStatus.ts` 继续导出原接口，避免标题与状态模块相互依赖。
- `src/core/agentRuntime/agentUserStatus.ts`：进行中使用短标题；完成说明汇总短名称、产物指标与分区，不重复尺寸。
- `src/modules/agent/agentRunPresentation.ts`：计划、当前成果和历史版本使用统一短标题；成果展示对象单独保留完整 `goal`。仅当前成功尝试显示实际产物指标，运行、待做、失败和返工不拿旧图当本轮产物；重复指标不再显示两遍。
- `src/modules/agent/AgentRunFeed.tsx`、`AgentRunPlan.tsx`：成果与计划悬停保留原始 goal，无障碍定位名称使用短标题；“详细记录 → 任务记录”的完整要求保持原样。
- `src/core/agentRuntime/qualityReportText.ts`、`bridge.ts`：报告主文使用短标题和中文状态；任务 ID、修订、完整执行要求、错误、逐项检查规则和诊断，以及旧版本检查说明集中保留在末尾“技术记录”。
- `scripts/test-agent-task-display-title.mjs`、`scripts/qa/fixtures/agent-task-display-title.json`：脱敏精简双任务夹具只保留 kind、data、goal、实际尺寸/路径数。覆盖本地放大 4096×4096、矢量 35 条路径、16 个可运行种类、14 个派生种类、9 个图片编辑操作、全部放大方式、首句/清洗/截短/空摘录、无效目标、不可变性、精确完成说明及报告分区。
- `scripts/test-agent-p19-titles-ui.mjs`、`scripts/qa/agent-p19-titles.html`、`scripts/qa/agent-p19-titles.tsx`：真实任务卡与真实展示适配器，独立浏览器内存夹具，展示预览图为本地 SVG 示意图；不执行任务或请求模型。端口只读 `MOMO_QA_PORT` 并检查合法性，Vite 忽略 work/docs/src-tauri。
- 既有测试调整：`scripts/test-agent-user-status.mjs`、`scripts/test-agent-p19-design-ui.mjs`、`scripts/test-agent-feed-codex-recovery.mjs`，理由见下。
- 使用说明：`docs/使用说明/MOMO自主创作-分区与版本.md`。

保护文件检查：`agentEngine.ts`、`utils.ts`、`goalSupervisor.ts`、`conversation.ts`、`goalContext.ts`、AGENTS.md、src-tauri 和回归政策/排除登记均未改动。

## 前后实测

真实截图输入是 `work/build-cache/p19-titles/real/{canvas-completed,card-top}.png`，只读且未修改。标题原来是“执行前核验画布…”和“直接使用与放大…”，现在分别为“本地放大 · 4096×4096”和“智能矢量 · 35 条路径”。

用相同精简双任务夹具，实际执行 `cffff687` 的状态函数与本次函数：完成说明从 **239 字符降至 75 字符**；这是精简夹具测量，不冒充完整原生运行记录的长度。原始 ID 和签名可在原始 goal 悬停及详细记录核对。完整前后结果见 [before-after.json](before-after.json)。

完成说明逐字断言：

> 已完成：本地放大（4096×4096）、智能矢量（35 条路径），并整理成「原图 / 放大 / 矢量」3 个分区。可点击成果查看，或继续提出修改要求。

浏览器 RED 用例在修改消费者之前真实复现了包含两段 goal、画布 ID、节点 ID 与签名的旧完成说明，退出 1；保留 [red-ui-failure.json](red-ui-failure.json)。报告小节的单元断言也先失败，再实现通过。

## 验证结果

所有编译、缓存、临时文件和测试证据均在 `work/build-cache/p19-titles`；TEMP/TMP/TMPDIR 显式指向该目录。相关回归为全速 12/6，驱动端口 2662–2679，独立浏览器 RED/GREEN 用 2661；没有运行整套业务回归。

| 检查 | 最终退出码 | 说明 |
| --- | --- | --- |
| `test-agent-task-display-title.mjs` | 0 | 新增单元、报告及精确文案断言；最终补充旧版本提示保留断言后独立复跑通过 |
| `test-agent-p19-titles-ui.mjs` | 0 | 完成/进行中、计划/成果、悬停/详细记录、无障碍名、数据不变、零外网/页面错误；8 张截图 |
| `test-agent-user-status.mjs` | 0 | 原停止原因与严格完成判断保持；递归纯模块守卫通过 |
| `test-agent-feed-codex-recovery.mjs` | 0 | 原测试桩缺导出导致首轮 1，修复测试桩后独立复跑 0 |
| `test-agent-feed-cost-consent.mjs` | 0 | 费用确认入口 |
| `test-agent-feed-stop-during-continue.mjs` | 0 | 继续期间停止 |
| `test-agent-p19-design-ui.mjs` | 0 | 原任务卡/进行中旧图保护、主题和窄屏检查 |
| `test-agent-p19-layout-ui.mjs` | 0 | 分区界面 |
| `test-agent-p19-layout.mjs` | 0 | 分区规则 |
| `test-agent-p19-uiint.mjs` | 0 | 界面集成 |
| `test-agent-p19-uiint-browser.mjs` | 0 | 浏览器集成 |
| `test-agent-p19-uiint2-review.mjs` | 0 | 界面复核 |
| `test-agent-capability-coverage.mjs` | 0 | 能力登记覆盖 |
| `test-agent-feed-known-preflight.mjs` | 1 | 缺历史原生夹具，未跑到业务断言 |
| `test-agent-run-feed-delivery-view.mjs` | 1 | 缺历史 closed44 夹具，未跑到业务断言 |
| `npx --no-install tsc --noEmit` | 0 | 首轮发现未使用导入，已修复并独立复跑；最终 [tsc.log](tsc.log) |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-titles/dist` | 0 | [build.log](build.log)；保留现有大块体积提示，无构建失败 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 563 项通过、0 失败；182 项不支持静态预检、89 项部分覆盖，后者不能冒充完整断言通过；实际耗时 642.5 秒 |

全量打包结果见 [bundle-check-summary.json](bundle-check-summary.json) 与 [bundle-check.log](bundle-check.log)。预检仅链接可还原入口，不执行业务断言，也不等于整套回归。

相关叶子测试最终 **13 项退出 0，2 项因缺夹具退出 1**。驱动首轮退出 1（当时还包括已修复的 tsc/恢复测试桩问题），没有改写或掩盖首轮记录；[summary.json](summary.json) 分别记录初次和最终退出码、初次失败日志路径。完整工作日志保留在 `work/build-cache/p19-titles/`。最终代码版本另行复跑了短标题单元、类型检查、正式构建和核心任务卡浏览器用例，均退出 0；其余已通过回归没有扩大重跑。

## 既有断言和测试桩调整理由

1. `test-agent-user-status.mjs` 原来强制只依赖 `../types`。中文名称必须复用已有纯登记，因此允许两个明确的纯展示模块，并递归检查所有静态依赖仍只在 core 内、没有 Store、界面、React 或外部宿主。没有删除任何原行为断言，分层检查范围扩大。
2. `test-agent-p19-design-ui.mjs` 定位按钮名称从原 goal 改为“生成图片 · 放大到 3840×3840”，与该夹具实际 `imageGen` 类型一致。仍精确匹配名称、点击真实组件并严格断言只选中 `result-0`；其他进度、旧图隔离及尺寸断言全部保留。
3. `test-agent-feed-codex-recovery.mjs` 在基线已有 `retryAgentGoalPlanning` 导入，但 runtime 桩未导出，导致打包失败。补充一个调用即抛错的桩，禁止该恢复用例意外重新规划；原有恢复、组件筛选、归档与状态刷新断言未改。

## 截图

以下均来自自动浏览器断言通过后的真实任务卡组件。三主题截图 640×1250，窄屏截图 390×1250；未移动现有控件，未改产品 CSS。目视核对短标题、三主题、完成说明和窄屏计划，原始 ID 仅在悬停/折叠详情保留。

| 状态 | 云白 | 深空蓝 | 深邃黑 | 窄窗口 |
| --- | --- | --- | --- | --- |
| 完成 | [截图](completed-light.png) | [截图](completed-dark.png) | [截图](completed-black.png) | [截图](completed-narrow.png) |
| 进行中 | [截图](running-light.png) | [截图](running-dark.png) | [截图](running-black.png) | [截图](running-narrow.png) |

浏览器断言汇总：[browser-summary.json](browser-summary.json)。三主题实际令牌不同、无横向溢出、任务卡完整在窗口内、无页面错误、无外网请求；8 张 PNG 合计约 0.36 MB。

## 需要主仓补跑

- `test-agent-feed-known-preflight.mjs` 需要 `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json`。
- `test-agent-run-feed-delivery-view.mjs` 需要同目录 `revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` 与 `isolated-programmatic-delivery-evidence/work/closed44-evidence-packet.json`。
- 本工作区提供的只读副本只有 `agent-runtime.json`、`comfy-templates.json`，不含上述历史文件。未读取其他项目或 AppData，未生成替代夹具，也未修改 `p18-integ-outside.json` / `p13-integ-policy.mjs`。建议补齐夹具后在主仓跑这两项；不用新增排除或预期失败登记。
- 按 worker 分工没有跑整套业务回归、真实模型/付费生成、真实显卡/ComfyUI/OCR/Python或原生 GUI；没有宣称这些已通过。
