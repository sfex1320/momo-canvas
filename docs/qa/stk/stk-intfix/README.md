# stk-intfix 合并后回归修复

基线 `87712dc7`；工作区 `G:/Project/momo-wt/stk-intfix`。仅使用 Codex 内置子智能体分工，主智能体独立检查实际 diff、断言和关键验收；未提交、未推送。

## 结果

指定 45 项中 **35 项通过（退出 0）**，**10 项因缺历史夹具退出 1**，没有剩余的非夹具失败。另 14 项相关测试全部通过；追加的连续对话实际入口测试 20/20、次数授权与三主题/360px界面检查也通过。缺夹具的项目没有伪造、跳过或计为通过。汇总见 [result-summary.json](result-summary.json)，逐项原始退出码见 [target-results.json](target-results.json)。

| 检查 | 退出码与实际结果 |
| --- | --- |
| 45 项首轮定向驱动 | 1：18 项业务测试通过，17 项测试宿主待返工，10 项缺夹具；另 tsc/build 通过 |
| 17 项返工 + 14 项相关测试 | 0：31 项测试全部通过；另 tsc/build 通过 |
| 全脚本 `--bundle-check` | 1：584 passed、1 failed、188 unsupported、93 partial，577.7 秒；唯一失败为连续对话 React 桩缺 lazy |
| 修复后的该项定向 `--bundle-check` | 0：1 passed、0 failed、0 unsupported；该项实际运行 20/20 也通过 |
| `test-run-task-coverage.mjs` | 0：2097 异步入口、270 长任务标记/账本、36 beginTask、8 类重开映射通过 |
| `npx tsc --noEmit` | 0 |
| 指定前端构建 | 0 |

完整预检后只调整了该连续对话测试的 React 桩，因此仅重验该项，没有重跑未变的其余脚本。unsupported/partial 是预检工具覆盖限制，不代表测试运行通过。原报告、失败修复与定向复核见 [bundle-check/verification.json](bundle-check/verification.json)。

构建命令：`npm run build -- --configLoader runner --outDir work/build-cache/stk-intfix/dist`。最终主包与体积门实际使用的生产产物逐字节一致，SHA256 为 `dd71884aca88691178401ca287104a6db289d19a15ad5ec76306b3d7b7748bb4`，见 [build-result.json](build-result.json)。

## 产品修复

1. 增量预览曾把历史运行数据按新规划白名单重验，合法的 `imageOperation: edit` 被拒。现在历史参数保持原样，新返工 patch 仍按完整规划白名单校验；新增输出选项、组合与最终模型能力检查照常执行。原图库输入路径新增显式 undefined、透明 PNG、GIF、缺模型守卫和 SVG 参考图拒绝用例；未知 admin patch 仍拒绝。
2. 规划 schema 旁与派生目录重复提供字段/费用索引。仅在派生目录已经包含完整字段时去掉重复项；普通 imageGen/videoGen/comfy 索引保留，完整参数仍由只读能力说明获取。透明/GIF/SVG 模型能力和表情包规则均保留。
3. 表情包设置、配字条/预览、图片包按钮、次数卡和 NodeEditMenu 按需加载；图像处理依赖移到原异步入口内，并在加载后复核归属与取消。首次加载有灰色状态提示，加载后维持原实例和浮层状态。沿用原控件位置，使用说明已更新。

主包 **2036097 → 1967850 字节**，门槛仍为 `<2000000`；首轮只拆新增小卡片为 2015069，继续将共享的 NodeEditMenu 按需加载后达标。预检未发现 capability 注册环。

## 规划字符分段

从合并快照真实函数与同一入库历史夹具独立重建前后请求；计数为 `JSON.stringify` 后的 JavaScript 字符数。**45384 → 42836**，门槛仍为 `≤45000`。不是用完整目录对照的 62967 字符冒充本轮修前值。证据见 [planning-size.json](planning-size.json)。

| 分段 | 修前 | 修后 |
| --- | ---: | ---: |
| context | 897 | 897 |
| lockedModels | 79 | 79 |
| models | 15675 | 15675 |
| modelContextLegend | 1115 | 1115 |
| tools | 1707 | 1707 |
| agents | 132 | 132 |
| skills | 653 | 653 |
| comfyTemplates | 11613 | 11613 |
| goal | 467 | 467 |
| hardConstraints | 513 | 513 |
| mode | 12 | 12 |
| limits | 124 | 124 |
| derivedTasks | 3978 | 3978 |
| taskSchema | 7877 | 5292 |
| _momoCapabilityView | 285 | 322 |
| sourceImageSizes | 32 | 32 |

生图规则保持 567 字符，creativePreset 完整上下文保持 1790 字符。schema 删除 12 份重复派生索引，索引位置说明增加 37 字符；其他分段不变。

## 根因与修复索引

- **R1**：agentCallLimitPending/estimate 等纯判断误作执行边界或未注入；接生产纯实现，写入边界仍拒绝。
- **R2**：共用 video-frame-batch-input 的 preview-host 缺 validateAgentImageTask；真实校验接显式静态模型端口，补虚拟模块解析路径。
- **R3**：增量预览误用规划白名单重验历史 imageOperation 等运行字段；保留历史参数，只对新 patch 严格验字段，新增输出参数与模型能力守卫不变。
- **R4**：次数用尽改为暂停等待决定；保留计数、旧上限、零新提交，并补待审候选/其他任务完整不变断言。
- **R5**：去除 schema 与派生目录重复能力索引；45384→42836 字符，45000 门槛不变。
- **R6**：抽取模型目录缺 agentImageFeatures，接生产纯模块。
- **R7**：Host 抽取缺次数守卫/预估；生产纯逻辑接入，模型/设置读取仅接受控端口，切断执行依赖。
- **R8**：审查后快照仅新增 caption 操作和表情包字段/模板；其余12种能力逐字节不变。
- **R9**：Feed 新导入的次数写入端口继续拒绝；React default/lazy/Suspense 补齐，原 hooks 与业务断言保持。
- **R10**：schema AST 缺 AGENT_IMAGE_OUTPUT_FIELDS 等只读选项依赖，接生产纯模块。
- **R11**：抽取返工缺 freezeAgentModel；用生产完整函数和显式受控选模端口，未读取用户配置。
- **R12**：缺 requiredAgentImageOutputChecks，被包装为 file-readable 而掩盖原解码检查；共享范围接真实纯函数，断言不变。
- **R13**：models 的 validateAgentImageTask 缺失；生产完整只读守卫接受控模型卡，保留零提交断言。
- **R14**：SYSTEM 抽取范围缺 AGENT_IMAGE_GENERATION_RULES，接生产常量。
- **R15**：抽取 Feed 缺真实 callLimits 纯函数；补依赖，保留全部业务断言；端口改合法性校验。
- **R16**：utils 缺 dataUrlToBytes；重导出实际纯函数并补虚拟模块 resolveDir。
- **R17**：新增界面/图片处理及 NodeEditMenu 按需加载；2036097→1967850 字节，2000000 门槛不变。

## 45 项逐项结果

| 测试文件 | 分类/根因 | 退出码 | 最终结果 |
| --- | --- | ---: | --- |
| `test-agent-append-landing-ready-entry.mjs` | 替身 / R1 | 1 | 缺历史夹具，待主仓补跑 |
| `test-agent-comfy-mapped-batch-store.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-comfy-mapped-batch.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-comfy-mapped-input.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-comfy-mapped-store.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-comfy-ordered-input.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-comfy-pair-batch.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-consumer-image-maps.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-conversation-asset-input.mjs` | 产品 / R3 | 0 | 通过 |
| `test-agent-conversation-read-revalidation.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-conversation-review-resume.mjs` | 合同 / R4 | 1 | 缺历史夹具，待主仓补跑 |
| `test-agent-ctx-replay.mjs` | 产品 / R5 | 0 | 通过 |
| `test-agent-derived-grid-context.mjs` | 替身 / R6 | 0 | 通过 |
| `test-agent-derived-manual-media.mjs` | 替身 / R7 | 0 | 通过 |
| `test-agent-derived-registry.mjs` | 合同 / R8 | 0 | 通过 |
| `test-agent-design-delivery-lifecycle.mjs` | 替身 / R9 | 1 | 缺历史夹具，待主仓补跑 |
| `test-agent-feed-codex-recovery.mjs` | 替身 / R9 | 0 | 通过 |
| `test-agent-feed-known-preflight.mjs` | 替身 / R9 | 1 | 缺历史夹具，待主仓补跑 |
| `test-agent-feed-stop-during-continue.mjs` | 替身 / R9 | 0 | 通过 |
| `test-agent-goal-append-scope.mjs` | 替身 / R1 | 1 | 缺历史夹具，待主仓补跑 |
| `test-agent-goal-decision-abandon.mjs` | 替身 / R1 | 1 | 缺历史夹具，待主仓补跑 |
| `test-agent-goal-evidence-facts.mjs` | 替身 / R10 | 1 | 缺历史夹具，待主仓补跑 |
| `test-agent-goal-read-receipt.mjs` | 替身 / R1 | 1 | 缺历史夹具，待主仓补跑 |
| `test-agent-image-edit-rework.mjs` | 替身 / R11 | 0 | 通过 |
| `test-agent-input-consumer-discovery.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-input-read-revalidation.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-manual-group-repeat.mjs` | 替身 / R11 | 0 | 通过 |
| `test-agent-middle-input-rebind.mjs` | 产品 / R3 | 0 | 通过 |
| `test-agent-nested-middle-input.mjs` | 产品 / R3 | 0 | 通过 |
| `test-agent-nested-static-keep.mjs` | 产品 / R3 | 0 | 通过 |
| `test-agent-ordered-image-input.mjs` | 产品 / R3 | 0 | 通过 |
| `test-agent-rework-cas.mjs` | 替身 / R11 | 0 | 通过 |
| `test-agent-runtime-conversation-guards.mjs` | 替身 / R12 | 0 | 通过 |
| `test-agent-selected-input-source.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-text-only-task-scope.mjs` | 替身 / R13 | 1 | 缺历史夹具，待主仓补跑 |
| `test-agent-user-image-local-import.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-user-image-replacement.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-user-image-source.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-video-frame-batch-input.mjs` | 替身 / R2 | 0 | 通过 |
| `test-agent-video-plan-options.mjs` | 替身 / R14 | 0 | 通过 |
| `test-board-agent-cold-storage-ui.mjs` | 替身 / R15 | 0 | 通过 |
| `test-codex-strict-adapter.mjs` | 替身 / R10 | 1 | 缺历史夹具，待主仓补跑 |
| `test-codex-structured-output.mjs` | 替身 / R10 | 0 | 通过 |
| `test-director-prompt-review.mjs` | 替身 / R16 | 0 | 通过 |
| `test-p18-w4-bundle.mjs` | 产品 / R17 | 0 | 通过 |

## 断言与快照审查

[assertion-audit.json](assertion-audit.json) 对修改脚本的原 assert 调用做 AST 比对。只有以下两处原断言被替换，其余没有删除；新增断言另行加强边界。

- `conversation-review-resume`：旧任务状态 needs_review 改为本轮次数合同的 pending，同时要求 run paused、待审正文标记和次数决定 pending；逐字核对原 attempt、审核记录、其他任务不变。原 120 次计数、120 上限、零新生成/审核提交全部保留。此完整历史流程仍因夹具缺失待主仓验收；可运行的次数调度测试已通过。
- `board-agent-cold-storage-ui`：旧固定端口排除段断言改为整数 1–65535 的合法性断言；实际端口沿用驱动 MOMO_QA_PORT，运行前用 netsh 核过 2960–2979 不在保留段。所有业务、恢复、冷存储与布局断言不变。
- 资产输入补 16 条原路径输出字段/模型守卫断言；上下文补 3 条索引信息完整性断言；manual-group-repeat 增加无上游事实断言，确保受控选模端口没有替代实际参考图判断。
- 派生快照：只新增 caption 的 8 个字段、免费本地操作/说明和一条 schema；creativePreset 只新增 4 个表情包字段、9/16 模板及说明。移除这些已审查新增后，与旧快照序列化逐字节相同；其余 12 种能力及旧 vectorize 快照不变，schema 总数 30→31。完整逐字节断言保留。

## 主仓需补跑的历史夹具测试

下表为此次实际阻断的首个缺失文件；都位于当前工作区未携带的历史目录，没有跨到主仓读取。

| 测试 | 退出码 | 缺失文件（相对项目根） |
| --- | ---: | --- |
| `test-agent-append-landing-ready-entry.mjs` | 1 | `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` |
| `test-agent-conversation-review-resume.mjs` | 1 | `work/agent-runs/20261017-t16-unattended/round-2/second-storyboard-rejection-before.json` |
| `test-agent-design-delivery-lifecycle.mjs` | 1 | `work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json` |
| `test-agent-feed-known-preflight.mjs` | 1 | `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json` |
| `test-agent-goal-append-scope.mjs` | 1 | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json` |
| `test-agent-goal-decision-abandon.mjs` | 1 | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json` |
| `test-agent-goal-evidence-facts.mjs` | 1 | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-final.json` |
| `test-agent-goal-read-receipt.mjs` | 1 | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-paused.json` |
| `test-agent-text-only-task-scope.mjs` | 1 | `work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt` |
| `test-codex-strict-adapter.mjs` | 1 | `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` |

`goal-append-scope` 还需同目录的 `operation-snapshot-duplicate-append-stopped.json`，源码引用且本工作区同样缺失。主仓按自己的缓存与端口设置补跑：

```powershell
$stkMissing = (Get-Content docs/qa/stk/stk-intfix/target-results.json -Raw | ConvertFrom-Json).tests | Where-Object missingFixture | ForEach-Object script
node scripts/run-p13-integ.mjs --outside-only @stkMissing
```

第一次未加 outside-only 的两项产品复现，驱动附带了默认冒烟：`test-p13-integration-runtime.mjs` 因缺 `work/build-cache/parts-fixtures/real-20261106/job.fixture.json` 退出 1；`test-vector-parts-vision-runtime.mjs` 因缺 `work/build-cache/parts-fixtures/autumn-poster-screenshot.png` 导致图片解码错误和 120 秒等待超时，退出 1。此后只用 outside-only 定向运行，没有伪造这些夹具。两项也需主仓补跑。

未运行整套回归、真实 OpenAI/其他付费模型、真实 OCR/Python/ComfyUI/GPU 或原生桌面验收；按既定分工由主仓继续。两个禁止修改的策略登记文件均未改，无新增登记需求。

## 界面证据

真实组件的离线浏览器验收：表情设置/模板/拆分/图片包、配字、画布任务恢复，以及次数卡/设置均有云白、深空蓝、深邃黑与窄窗口截图。没有界面异常、横向溢出或真实模型请求。已查看三主题表情设置、640px 配字和 360px 次数卡。截图清单见 [screenshots.json](screenshots.json) 和 [call-limits/ui-summary.json](call-limits/ui-summary.json)。call-limits 的 summary.json 中 screenshots 是旧固定说明，以实际 ui-summary.json 与截图为准。

## 修改文件

- `docs/使用说明/表情包.md`
- `scripts/fixtures/agent-paid-descriptors.json`
- `scripts/qa/agent-test-support.mjs`
- `scripts/test-agent-append-landing-ready-entry.mjs`
- `scripts/test-agent-conversation-asset-input.mjs`
- `scripts/test-agent-conversation-review-resume.mjs`
- `scripts/test-agent-ctx-replay.mjs`
- `scripts/test-agent-derived-grid-context.mjs`
- `scripts/test-agent-derived-manual-media.mjs`
- `scripts/test-agent-design-delivery-lifecycle.mjs`
- `scripts/test-agent-feed-codex-recovery.mjs`
- `scripts/test-agent-feed-known-preflight.mjs`
- `scripts/test-agent-feed-stop-during-continue.mjs`
- `scripts/test-agent-goal-append-scope.mjs`
- `scripts/test-agent-goal-decision-abandon.mjs`
- `scripts/test-agent-goal-evidence-facts.mjs`
- `scripts/test-agent-goal-read-receipt.mjs`
- `scripts/test-agent-image-edit-rework.mjs`
- `scripts/test-agent-manual-group-repeat.mjs`
- `scripts/test-agent-persistent-conversation-continue.mjs`
- `scripts/test-agent-rework-cas.mjs`
- `scripts/test-agent-text-only-task-scope.mjs`
- `scripts/test-agent-video-frame-batch-input.mjs`
- `scripts/test-agent-video-plan-options.mjs`
- `scripts/test-board-agent-cold-storage-ui.mjs`
- `scripts/test-codex-strict-adapter.mjs`
- `scripts/test-codex-structured-output.mjs`
- `scripts/test-director-prompt-review.mjs`
- `src/core/agentRuntime/capabilityDemand.ts`
- `src/core/agentRuntime/incrementalPlan.ts`
- `src/core/stickerWorkflow.ts`
- `src/modules/agent/AgentRunFeed.tsx`
- `src/modules/canvas/EditSurface.tsx`
- `src/modules/canvas/NodeEditMenu.tsx`
- `src/modules/canvas/NodeShell.tsx`
- `src/modules/canvas/nodes/GroupNode.tsx`

另新增本目录的 README、汇总 JSON 与本地截图。完整驱动/预检原报告移存 `work/build-cache/stk-intfix/driver-evidence/`；本目录保留精简结果、原报告路径与 SHA256，避免重复的大输入图超过 20MB。

未新增异步入口：仅在既有函数体和 lazy 工厂内加载模块，覆盖清单无新增登记项；实际覆盖检查已通过。

所有构建、缓存、浏览器资料与临时文件均在本工作区 G 盘。早期目录权限错误未计为测试运行，通过观察可写状态恢复后按原目录继续，未修改 ACL。全程未安装依赖、未启动或重启 MOMO、未写 AppData、未修改 Rust/AGENTS。
