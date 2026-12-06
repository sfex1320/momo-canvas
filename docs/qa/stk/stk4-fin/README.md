# stk4-fin 合并收尾验收

基线：5155a504。仅当前工作区；内置Codex子代理负责互不重叠的资产/文档/说明子任务，主代理审查实际diff并串行执行验收。无外部编码服务、真实模型请求、Rust改动、提交或推送。TEMP/TMP/TMPDIR及编译/测试输出均在本任务G盘目录；QA端口3500–3519，netsh核对该段未排除。

## 结果

- 指定相关集合26项：22通过、4项因历史夹具缺失退出1。
- 驱动附带7项链路冒烟：5通过、2项因历史夹具缺失退出1。
- tsc和生产构建各退出0；驱动合计29通过、6失败、0未运行、0缓存命中，实际退出1，maxParallel=1。缺夹具不算通过，未改策略文件、未伪造夹具。
- 全仓静态预检与失败入口定点复核最终汇总：630 passed / 0 failed / 201 unsupported / 100 partial，退出0。仅静态打包，不代表未执行的产品回归。
- 系统词（含空原任务与提案上下文）3993→3911字符，仍按2765+1200=3965的原门槛，余量54字符；旧能力ID与描述散列保持原基线。

## 实施

1. 三方coverage按当前AST合并，补22个键/23个异步实体：PSD21（20键，savePsdExport=2，含后补sameImageSource）、UX复制1、本地去噪适配器1；SVG原已完整。保留scheduler/runner当前计数，不采用旧theirs的回退计数；追加reviewed历史后缀并逐模块注明归属/取消/排除依据。最终274个运行标记/账本、2147个异步实体与AST完全一致。
2. SVG参数纠错与run_preset共享directToolCorrection/directToolProblem，沿同轮模型/信号/会话最多一次；工具ID锁定，模板同时锁定已有preset。禁止转去另一工具、image或workflow；连续失败用一句普通话说明，消息与用户可见校验原因去掉内部错误标题。SVG步骤名称改为“绘制矢量图”。
3. 新纯模块svgDrawInput.ts统一助手、派生规划和绘制执行的brief：400字预算；先检查完整原文的控制字符、编码和SVG代码，再按原序去重句段，必要时按Unicode字符收束，不因超长直接报错。保留其余输入、来源、安全、结构、像素和请求预算门。
4. 精简run_preset/draw_svg/export_psd说明及工具索引重复措辞；已调用工具展示完整schema，不再重复列字段名。保留API一次确认、会员/测试原直接执行规则、PSD免费本地/无需拆件确认、单张图片如实一层、照片与SVG适用边界。PSD短规则按需展开，单纯导出不额外注入四比例排版规则。
5. 表情主体与画风已有句末标点时不再补句号，修复“爪不作手。。”；保留内部标点和用户文字。四份使用说明区分对话模型绘SVG、绘画模型输出SVG、图片矢量化，以及直接PSD导出和先拆件框选的边界。
6. tsc初次发现合并基线nodeEdit.ts两个未使用导入updateTask/denoiseLocal（退出2），仅移除死导入后最终tsc退出0；保留真实denoiseLocal入口登记。

## 派生快照逐项来源

按test-agent-derived-registry.mjs同一真实导出算法生成字段/context/schema/描述符，仅排除函数并按原规则序列化RegExp。保持JSON两空格、CRLF、尾换行和非ASCII文字；未手改生成值。每条差异的完整原值/新值见[初次合并差异](descriptor-diff.json)和[最终SVG差异](descriptor-diff-final.json)。

| 合同路径 | 变化 | 来源 |
|---|---|---|
| `$.fields.psdExport` | 新增 → 完整合同（详JSON） | psd：src/core/agentRuntime/derivedCapabilities/psdExport.ts |
| `$.context.creativePreset.purpose` | 描述按源码更新（详JSON） → 描述按源码更新（详JSON） | w：src/core/agentRuntime/derivedCapabilities/creativePreset.ts及表情包要求常量 |
| `$.context.creativePreset.stickers` | 描述按源码更新（详JSON） → 描述按源码更新（详JSON） | w：src/core/agentRuntime/derivedCapabilities/creativePreset.ts及表情包要求常量 |
| `$.context.psdExport` | 新增 → 完整合同（详JSON） | psd：src/core/agentRuntime/derivedCapabilities/psdExport.ts |
| `$.schemas.creativePreset.properties.data.properties.subject.maxLength` | 40 → 160 | w：src/core/agentRuntime/derivedCapabilities/creativePreset.ts及表情包要求常量 |
| `$.schemas.creativePreset.properties.data.properties.subject.description` | 新增 → 角色外观与改动要求，如保留脸型、去除配饰、不拟人化 | w：src/core/agentRuntime/derivedCapabilities/creativePreset.ts及表情包要求常量 |
| `$.schemas.psdExport` | 新增 → 完整合同（详JSON） | psd：src/core/agentRuntime/derivedCapabilities/psdExport.ts |
| `$.descriptors.creativePreset.plannerContext.stickers` | 描述按源码更新（详JSON） → 描述按源码更新（详JSON） | w：src/core/agentRuntime/derivedCapabilities/creativePreset.ts及表情包要求常量 |
| `$.descriptors.creativePreset.purpose` | 描述按源码更新（详JSON） → 描述按源码更新（详JSON） | w：src/core/agentRuntime/derivedCapabilities/creativePreset.ts及表情包要求常量 |
| `$.descriptors.psdExport` | 新增 → 完整合同（详JSON） | psd：src/core/agentRuntime/derivedCapabilities/psdExport.ts |
| `$.schemas.svgDraw.properties.data.properties.brief.maxLength` | 200 → 400 | fin：src/core/agentRuntime/derivedCapabilities/svgDraw.ts / svgDrawInput.ts |
| `$.schemas.svgDraw.properties.data.properties.brief.description` | 要绘制或修改的矢量图，保留用户要求，200字以内 → 要绘制或修改的矢量图，建议400字以内，超长按原序自动整理 | fin：src/core/agentRuntime/derivedCapabilities/svgDraw.ts / svgDrawInput.ts |

主快照与SVG theirs已含svgDraw全部合同；PSD theirs缺SVG，其新增fields/context/schema/descriptors来自真实svgDraw.ts。PSD完整新增来自psdExport.ts。w的6条路径是用途/规划配字说明（用户原字或按风格自拟每格≤6字）与subject40→160/自动整理说明，不能让旧theirs覆盖。n2分镜用途、时段和适用范围在主快照/双方theirs/源码一致，本轮不改；legacy vectorize逐字节断言保持并已通过。

## 修改断言及理由

- capability-meta：允许新增ID明确取run_preset/draw_svg/export_psd三项；旧目录/旧描述哈希仍精确相等。真实白名单补PSD、SVG输入、纯计价与mock识别，避免把能力对象桩成函数造成undefined id；执行/网络边界仍拒绝。两个新工具逐项核risk/meta/validate，SVG核API/Codex/测试三确认分支、PSD核助手/MCP无确认分支。1200门槛与旧基线均未改。直达描述的精确断言仅同步等义压缩文字，w的subject160/style60/配字合同保留。
- derived-registry及agent-svg-draw：SVG brief精确上限200→400是本任务明确合同；旧201字拒绝改为400边界保留、401及重复长句确定性压缩、Unicode不截断、压缩前危险后缀仍拒绝。其他字段/来源/安全断言保留。
- agent-svg-draw纯依赖检查：原来误对“完整规划器+登记表”总图断言纯登记；规划器经goalPlan/localExecutionScope/assetStore/boardStore/directorStore/runner会合法含执行边界。现单独构建真实登记表，仍严格禁止拉入SVG执行模块，并额外单独构建SVG描述核不读Store或runner；完整规划行为测试继续跑。
- agent-routing新增实际调用次数、相同模型/信号/会话、同工具锁定、拒绝改路、格式/参数共用一次机会、输出/执行失败不重投、无内部错误标题与结束状态断言；未删除旧模板纠错断言。
- sticker-requirements新增主体/画风句尾。！？.!?…及无句末标点8种行为覆盖，保留内部标点；原1200字提示词与160/60/40字段门不变。

## 验收命令与逐项结果

使用node scripts/run-p13-integ.mjs --normal后跟selected-tests.json内26项，MOMO_QA_JOBS/MOMO_QA_BROWSER_JOBS均1；驱动自动附带7项冒烟，并执行tsc --noEmit及基于同一vite.config的生产构建（configLoader runner，输出本任务qa/dist并产出bundle报告）。全部退出码保留如下；原驱动[完整输出](logs/related-tests.log)。

| 项目 | 实际状态 | 退出码 | 日志 |
|---|---|---:|---|
| `tsc` | passed | 0 | [日志](logs/tsc.log) |
| `build` | passed | 0 | [日志](logs/build.log) |
| `test-agent-capability-prompt-demand.mjs` | passed | 0 | [日志](logs/test-agent-capability-prompt-demand.log) |
| `test-agent-derived-registry.mjs` | passed | 0 | [日志](logs/test-agent-derived-registry.log) |
| `test-agent-psd-design-delivery.mjs` | passed | 0 | [日志](logs/test-agent-psd-design-delivery.log) |
| `test-agent-psd-planning.mjs` | passed | 0 | [日志](logs/test-agent-psd-planning.log) |
| `test-agent-routing.mjs` | passed | 0 | [日志](logs/test-agent-routing.log) |
| `test-agent-run-detail-integrity.mjs` | passed | 0 | [日志](logs/test-agent-run-detail-integrity.log) |
| `test-agent-run-details-browser.mjs` | failed | 1 | [日志](logs/test-agent-run-details-browser.log) |
| `test-agent-run-details-ux.mjs` | failed | 1 | [日志](logs/test-agent-run-details-ux.log) |
| `test-agent-run-feed-delivery-view.mjs` | failed | 1 | [日志](logs/test-agent-run-feed-delivery-view.log) |
| `test-agent-run-preset.mjs` | passed | 0 | [日志](logs/test-agent-run-preset.log) |
| `test-agent-schema-regex-support.mjs` | passed | 0 | [日志](logs/test-agent-schema-regex-support.log) |
| `test-agent-svg-draw.mjs` | passed | 0 | [日志](logs/test-agent-svg-draw.log) |
| `test-canvas-psd-layers.mjs` | passed | 0 | [日志](logs/test-canvas-psd-layers.log) |
| `test-capability-meta.mjs` | passed | 0 | [日志](logs/test-capability-meta.log) |
| `test-p18-w4-bundle.mjs` | passed | 0 | [日志](logs/test-p18-w4-bundle.log) |
| `test-psd-asset-reference.mjs` | passed | 0 | [日志](logs/test-psd-asset-reference.log) |
| `test-psd-export-capability.mjs` | passed | 0 | [日志](logs/test-psd-export-capability.log) |
| `test-psd-export-codec.mjs` | passed | 0 | [日志](logs/test-psd-export-codec.log) |
| `test-psd-export-host.mjs` | passed | 0 | [日志](logs/test-psd-export-host.log) |
| `test-psd-export-ui.mjs` | passed | 0 | [日志](logs/test-psd-export-ui.log) |
| `test-psd-layer-info.mjs` | failed | 1 | [日志](logs/test-psd-layer-info.log) |
| `test-run-task-coverage.mjs` | passed | 0 | [日志](logs/test-run-task-coverage.log) |
| `test-sticker-requirements.mjs` | passed | 0 | [日志](logs/test-sticker-requirements.log) |
| `test-svg-draw-budget.mjs` | passed | 0 | [日志](logs/test-svg-draw-budget.log) |
| `test-svg-draw-ui.mjs` | passed | 0 | [日志](logs/test-svg-draw-ui.log) |
| `test-svg-draw.mjs` | passed | 0 | [日志](logs/test-svg-draw.log) |
| `test-p13-integ-driver.mjs` | passed | 0 | [日志](logs/test-p13-integ-driver.log) |
| `test-p13-integration-runtime.mjs` | failed | 1 | [日志](logs/test-p13-integration-runtime.log) |
| `test-parts-vector-runner-runtime.mjs` | passed | 0 | [日志](logs/test-parts-vector-runner-runtime.log) |
| `test-run-chips-runtime.mjs` | passed | 0 | [日志](logs/test-run-chips-runtime.log) |
| `test-run-flow-outcome.mjs` | passed | 0 | [日志](logs/test-run-flow-outcome.log) |
| `test-vector-parts-vision-runtime.mjs` | failed | 1 | [日志](logs/test-vector-parts-vision-runtime.log) |
| `test-vector-structure-optimize.mjs` | passed | 0 | [日志](logs/test-vector-structure-optimize.log) |
| 全仓预检＋原失败入口定点复核汇总 | passed | 0 | [日志](logs/bundle-check.log) |

红测分别复现：旧metadata注册PSD时undefined id；三方测试资产合并后预算3993超3965；SVG400字被旧200门拒绝、同工具补正被写死模板守卫阻断；表情主体双句号。日志均保留在logs/red-*。

## 全仓预检修补与定点复核

首次完整CLI --normal --bundle-check实际退出1：611 passed / 19 failed / 201 unsupported / 98 partial，原始报告保留为[bundle-initial-summary.json](bundle-initial-summary.json)，没有篡改初次结果。失败均为PSD/SVG新惰性分支进入旧测试替身：flushAssets/flushBoards/defaultData/collectUpstreamParts漏导出、AST片段相对路径错位或无关执行图引入md加载。18份测试文件仅补精确“未开放PSD/SVG执行”拒绝边界，未改业务断言/阈值/策略、未接真Store、未用noop装成功。image-output-options自身未修改，其嵌套checks已补齐。详细记录展示保留真实PSD组件，仅拒绝点击后的保存接口。

先用同一runPlan --normal --skip-build定点跑首次失败的19项：10通过、9因历史夹具缺失退出1（两项UX与主测试重复）。随后用同一checkBundleProbes只复核这19个入口，19/19真实passed，退出0；未重复全仓扫描，也未将unsupported变成通过。最终合并结果630 passed / 0 failed / 201 unsupported / 100 partial；额外2个partial来自这次已修复但仍有动态入口限制的用例。产品src在补桩期间没有改动，已通过的tsc/build及其他业务测试继续有效。

| 补桩定点用例 | 实际状态 | 退出码 | 日志 |
|---|---|---:|---|
| `test-agent-comfy-availability-guard.mjs` | passed | 0 | [日志](logs/stubs-test-agent-comfy-availability-guard.log) |
| `test-agent-goal-board-criteria.mjs` | failed | 1 | [日志](logs/stubs-test-agent-goal-board-criteria.log) |
| `test-agent-goal-complete-race.mjs` | failed | 1 | [日志](logs/stubs-test-agent-goal-complete-race.log) |
| `test-agent-goal-known-stop-resume.mjs` | passed | 0 | [日志](logs/stubs-test-agent-goal-known-stop-resume.log) |
| `test-agent-goal-layout-coverage.mjs` | passed | 0 | [日志](logs/stubs-test-agent-goal-layout-coverage.log) |
| `test-agent-goal-layout-source-scope.mjs` | failed | 1 | [日志](logs/stubs-test-agent-goal-layout-source-scope.log) |
| `test-agent-goal-media-evidence.mjs` | failed | 1 | [日志](logs/stubs-test-agent-goal-media-evidence.log) |
| `test-agent-goal-multistep-delivery.mjs` | passed | 0 | [日志](logs/stubs-test-agent-goal-multistep-delivery.log) |
| `test-agent-goal-review-facts.mjs` | failed | 1 | [日志](logs/stubs-test-agent-goal-review-facts.log) |
| `test-agent-goal-review-scope.mjs` | failed | 1 | [日志](logs/stubs-test-agent-goal-review-scope.log) |
| `test-agent-image-output-checks.mjs` | passed | 0 | [日志](logs/stubs-test-agent-image-output-checks.log) |
| `test-agent-image-output-options.mjs` | passed | 0 | [日志](logs/stubs-test-agent-image-output-options.log) |
| `test-agent-local-execution-scope.mjs` | failed | 1 | [日志](logs/stubs-test-agent-local-execution-scope.log) |
| `test-agent-media-integration.mjs` | passed | 0 | [日志](logs/stubs-test-agent-media-integration.log) |
| `test-agent-media-offline-chain.mjs` | passed | 0 | [日志](logs/stubs-test-agent-media-offline-chain.log) |
| `test-agent-multi-chain.mjs` | passed | 0 | [日志](logs/stubs-test-agent-multi-chain.log) |
| `test-agent-run-details-browser.mjs` | failed | 1 | [日志](logs/stubs-test-agent-run-details-browser.log) |
| `test-agent-run-details-ux.mjs` | failed | 1 | [日志](logs/stubs-test-agent-run-details-ux.log) |
| `test-negative-image-reconcile.mjs` | passed | 0 | [日志](logs/stubs-test-negative-image-reconcile.log) |

[补桩用例驱动日志](logs/stub-tests.log) · [19入口静态复核日志](logs/bundle-recheck.log)。去重后含类型/构建共52项：39通过、13缺历史夹具，后者均保留非零退出。

## 缺夹具与主仓补跑

- `test-agent-run-details-browser.mjs`、`test-agent-run-details-ux.mjs`：读取历史任务记录时ENOENT，未进入历史任务卡验证；缺少 `work/build-cache/stk-fixtures/real-runs-today.json`。
- `test-agent-run-feed-delivery-view.mjs`：读取历史bounded-layout运行快照时ENOENT；缺少 `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json`。
- `test-psd-layer-info.mjs`：本地4层PSD截取/非法输入/子视图/全局蒙版已执行通过；历史TIFF与参考PSD部分未完成；缺少 `docs/qa/parts-workflow-20261104/p3/sample-assembled.tif`、`docs/qa/parts-workflow-20261104/p3/sample-reference.psd`。
- `test-p13-integration-runtime.mjs`：附带链路冒烟，读取真实拆件job时ENOENT；缺少 `work/build-cache/parts-fixtures/real-20261106/job.fixture.json`。
- `test-vector-parts-vision-runtime.mjs`：附带链路冒烟，缺图使fetch无法解码，页面初始化失败后等候[data-vr-run]超时；实际退出1；缺少 `work/build-cache/parts-fixtures/autumn-poster-screenshot.png`。

- `test-agent-goal-board-criteria.mjs`：补桩后定点执行仍因历史夹具ENOENT退出1；缺少 `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-board-criterion.json`。
- `test-agent-goal-complete-race.mjs`：补桩后定点执行仍因历史夹具ENOENT退出1；缺少 `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-complete-race.json`。
- `test-agent-goal-layout-source-scope.mjs`：补桩后定点执行仍因历史夹具ENOENT退出1；缺少 `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json`。
- `test-agent-goal-media-evidence.mjs`：补桩后定点执行仍因历史夹具ENOENT退出1；缺少 `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-evidence.json`。
- `test-agent-goal-review-facts.mjs`：补桩后定点执行仍因历史夹具ENOENT退出1；缺少 `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run7-review.json`。
- `test-agent-goal-review-scope.mjs`：补桩后定点执行仍因历史夹具ENOENT退出1；缺少 `work/agent-runs/20261102-m1-resume/fixtures/m1-stopped-20261103.json`。
- `test-agent-local-execution-scope.mjs`：补桩后定点执行仍因历史夹具ENOENT退出1；缺少 `work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs`。

请Claude在主仓用原历史夹具补跑上述13个唯一测试；工作区未运行完整产品回归、真实GPU/ComfyUI/OCR/网络/付费模型或桌面宿主。没有新增p18-integ-outside.json登记，也没有把缺夹具改成预期通过。

## bundle-check unsupported（逐项）

- `test-agent-agui.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-board-subscription.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-comfy-ordered-input.mjs`：`scripts/test-agent-comfy-ordered-input.mjs:6` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：host
- `test-agent-comfy-pair-batch.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-comfy-recovery.mjs`：`scripts/test-agent-comfy-recovery.mjs:49` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-consistency-prompts.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-content-persistence.mjs`：`scripts/test-agent-content-persistence.mjs:46` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-conversation-asset-input.mjs`：`scripts/test-agent-conversation-asset-input.mjs:10` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：prefix
- `test-agent-conversation-attachments.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-conversation-film-post.mjs`：`scripts/test-agent-conversation-film-post.mjs:17` 动态参数没有可用实参：options；`scripts/test-agent-conversation-film-post.mjs:17` 生成入口不能静态还原：动态参数没有可用实参：name；`scripts/test-agent-conversation-film-post.mjs:17` 构建参数没有初始化值 workflow；`scripts/test-agent-conversation-film-post.mjs:17` 生成入口不能静态还原：构建参数没有初始化值 workflow；`scripts/test-agent-conversation-film-post.mjs:17` 构建参数还原失败：The "paths[0]" argument must be of type string. Received undefined；`scripts/test-agent-conversation-film-post.mjs:17` 构建参数还原失败：The "paths[0]" argument must be of type string. Received undefined；`scripts/test-agent-conversation-film-post.mjs:17` 生成入口参数还原失败：The "paths[0]" argument must be of type string. Received undefined；`scripts/test-agent-conversation-film-post.mjs:17` 生成入口参数还原失败：The "paths[0]" argument must be of type string. Received undefined
- `test-agent-conversation-journal.mjs`：`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-conversation-journal.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-conversation-mutation-receipts.mjs`：`scripts/test-agent-conversation-mutation-receipts.mjs:25` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：prefix
- `test-agent-conversation-ui.mjs`：`scripts/test-agent-conversation-ui.mjs:61` 构建参数在初始化后有无法静态还原的写入：modules；`scripts/test-agent-conversation-ui.mjs:62` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：modules
- `test-agent-creative-scope.mjs`：`scripts/test-agent-creative-scope.mjs:42` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-design-delivery-lifecycle.mjs`：`scripts/test-agent-design-delivery-lifecycle.mjs:30` 构建参数在初始化后有无法静态还原的写入：ports；`scripts/test-agent-design-delivery-lifecycle.mjs:30` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：ports
- `test-agent-dev-checkpoint.mjs`：`scripts/test-agent-dev-checkpoint.mjs:14` 生成入口不能静态还原：构建参数没有初始化值 race
- `test-agent-director-bridge.mjs`：`scripts/test-agent-director-bridge.mjs:33` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-director-review-quality.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-feed-codex-recovery.mjs`：`scripts/test-agent-feed-codex-recovery.mjs:35` 构建参数在初始化后有无法静态还原的写入：ports
- `test-agent-feed-cost-consent.mjs`：`scripts/test-agent-feed-cost-consent.mjs:29` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-feed-cost-consent.mjs:30` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-agent-feed-cost-consent.mjs:50` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-agent-feed-known-preflight.mjs`：`scripts/test-agent-feed-known-preflight.mjs:47` 构建参数在初始化后有无法静态还原的写入：ports
- `test-agent-feed-stop-during-continue.mjs`：`scripts/test-agent-feed-stop-during-continue.mjs:39` 构建参数在初始化后有无法静态还原的写入：ports
- `test-agent-film-post-audio-confirmation.mjs`：`scripts/test-agent-film-post-audio-confirmation.mjs:18` 动态参数没有可用实参：options；`scripts/test-agent-film-post-audio-confirmation.mjs:18` 生成入口不能静态还原：动态参数没有可用实参：name；`scripts/test-agent-film-post-audio-confirmation.mjs:18` 构建参数在初始化后有无法静态还原的写入：sources；`scripts/test-agent-film-post-audio-confirmation.mjs:18` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：sources；`scripts/test-agent-film-post-audio-confirmation.mjs:18` 构建参数在初始化后有无法静态还原的写入：sources；`scripts/test-agent-film-post-audio-confirmation.mjs:18` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：sources；`scripts/test-agent-film-post-audio-confirmation.mjs:18` 构建参数在初始化后有无法静态还原的写入：sources；`scripts/test-agent-film-post-audio-confirmation.mjs:18` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：sources
- `test-agent-fingerprint-cache.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-foreign-media-owner.mjs`：`scripts/test-agent-foreign-media-owner.mjs:35` 构建参数还原失败：Cannot read properties of undefined (reading 'slice')；`scripts/test-agent-foreign-media-owner.mjs:37` 生成入口参数还原失败：Cannot read properties of undefined (reading 'slice')
- `test-agent-goal-delivery.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-goal-evidence-guard-diag.mjs`：`scripts/test-agent-goal-evidence-guard-diag.mjs:17` 构建参数没有初始化值 declaration
- `test-agent-goal-known-decision-recovery.mjs`：`scripts/test-agent-goal-known-decision-recovery.mjs:39` 构建参数在初始化后有无法静态还原的写入：modules
- `test-agent-goal-production-loop.mjs`：`scripts/test-agent-goal-production-loop.mjs:45` 构建参数在初始化后有无法静态还原的写入：modules；`scripts/test-agent-goal-production-loop.mjs:49` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：modules
- `test-agent-goal-quality-upstream.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-goal-quality.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-goal-recovery.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-group-reference-ordered.mjs`：`scripts/test-agent-group-reference-ordered.mjs:5` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：source
- `test-agent-group-reference-video-frames.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-image-tier-context.mjs`：`scripts/test-agent-image-tier-context.mjs:5` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：host
- `test-agent-initial-manual-video.mjs`：`scripts/test-agent-initial-manual-video.mjs:12` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-initial-manual-video.mjs:20` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-input-consumer-discovery.mjs`：`scripts/test-agent-input-consumer-discovery.mjs:8` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：host
- `test-agent-input-group-policy-continuity.mjs`：`scripts/test-agent-input-group-policy-continuity.mjs:7` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：helper
- `test-agent-input-read-revalidation.mjs`：`scripts/test-agent-input-read-revalidation.mjs:5` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：host
- `test-agent-legacy-middle-input-migration.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-legacy-native-input-migration.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-long-records.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-manual-group-bindings.mjs`：`scripts/test-agent-manual-group-bindings.mjs:19` 生成入口参数还原失败：缺少夹具：G:\Project\momo-wt\stk4-fin\work\agent-runs\20261018-v2-open-source\group-cascade-worker\test-group-cascade.mjs
- `test-agent-manual-group-repeat.mjs`：`scripts/test-agent-manual-group-repeat.mjs:27` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：host
- `test-agent-media-turn-cancel.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-multi-submit-guard.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-native-text-group-input.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-native-video-frame-input.mjs`：`scripts/test-agent-native-video-frame-input.mjs:5` 构建参数还原失败：The "paths[0]" argument must be of type string. Received undefined；`scripts/test-agent-native-video-frame-input.mjs:5` 生成入口参数还原失败：The "paths[0]" argument must be of type string. Received undefined
- `test-agent-native-video-frame-text-group.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-native-video-text-group-input.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-nested-middle-input.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-nested-static-keep.mjs`：`scripts/test-agent-nested-static-keep.mjs:6` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：prefix
- `test-agent-ordered-image-batch.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-ordered-image-input.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-ordered-image-text-group.mjs`：`scripts/test-agent-ordered-image-text-group.mjs:6` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：original；`scripts/test-agent-ordered-image-text-group.mjs:7` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：original；`scripts/test-agent-ordered-image-text-group.mjs:30` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：batchHost
- `test-agent-output-host-scope.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-output-recovery-controller.mjs`：`scripts/test-agent-output-recovery-controller.mjs:47` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：prefix；`scripts/test-agent-output-recovery-controller.mjs:22` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-output-recovery-controller.mjs:22` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-output-recovery-controller.mjs:22` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-output-recovery-controller.mjs:22` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-output-recovery-controller.mjs:22` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-output-recovery-controller.mjs:22` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-output-recovery-controller.mjs:22` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-output-recovery-controller.mjs:22` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-output-recovery-controller.mjs:22` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-output-recovery-controller.mjs:22` 生成入口参数还原失败：Assignment to constant variable.
- `test-agent-planning-model-context.mjs`：`scripts/test-agent-planning-model-context.mjs:5` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：host
- `test-agent-psd-design-delivery.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-ready-run-continuation.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-review-stability.mjs`：`scripts/test-agent-review-stability.mjs:44` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-rework-cas.mjs`：`scripts/test-agent-rework-cas.mjs:8` 构建参数在测试执行中改变：parts；`scripts/test-agent-rework-cas.mjs:8` 生成入口不能静态还原：构建参数在测试执行中改变：parts
- `test-agent-run-main-thread.mjs`：`scripts/test-agent-run-main-thread.mjs:26` 构建参数没有初始化值 updateData
- `test-agent-run-preset.mjs`：`scripts/test-agent-run-preset.mjs:85` Vite 入口动态生成，不能静态还原
- `test-agent-runtime-conversation-guards.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-script-default-review-resume.mjs`：`scripts/test-agent-script-default-review-resume.mjs:18` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-shared-output-acquire.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-shared-output-stop.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-shared-output.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-text-only-task-scope.mjs`：`scripts/test-agent-text-only-task-scope.mjs:37` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-text-scope-local-format.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-video-context-group-batch.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-agent-video-duration-update.mjs`：`scripts/test-agent-video-duration-update.mjs:9` 生成入口参数还原失败：The "paths[0]" argument must be of type string. Received an instance of URL
- `test-agent-video-frame-batch-input.mjs`：`scripts/test-agent-video-frame-batch-input.mjs:28` 构建参数还原失败：The "paths[0]" argument must be of type string. Received undefined；`scripts/test-agent-video-frame-batch-input.mjs:28` 生成入口参数还原失败：The "paths[0]" argument must be of type string. Received undefined
- `test-agent-video-plan-options.mjs`：`scripts/test-agent-video-plan-options.mjs:7` 构建参数还原失败：The "paths[0]" argument must be of type string. Received undefined；`scripts/test-agent-video-plan-options.mjs:7` 生成入口参数还原失败：The "paths[0]" argument must be of type string. Received undefined
- `test-apimart-frame-upload-lifecycle.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-assistant-preset-models.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-b3-ui.mjs`：`scripts/test-b3-ui.mjs:24` 构建参数还原失败：Cannot use 'import.meta' outside a module
- `test-background-stage.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-blob-lru.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-board-agent-cold-storage-ui.mjs`：`scripts/test-board-agent-cold-storage-ui.mjs:150` Vite 入口动态生成，不能静态还原
- `test-board-empty-video-slot.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-board-explicit-revision.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-board-passive-measurement-persistence.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-board-running-save.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-board-save-perf.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-board-save-snapshot.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-board-selectors.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-build-app-dist.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-canvas-drag-perf-runtime.mjs`：`scripts/test-canvas-drag-perf-runtime.mjs:69` Vite 入口动态生成，不能静态还原
- `test-canvas-job-recovery.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-canvas-selected-text-context.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-canvas-subscription-regressions.mjs`：`scripts/test-canvas-subscription-regressions.mjs:27` Vite 入口动态生成，不能静态还原
- `test-codex-recovery-cancel.mjs`：`scripts/test-codex-recovery-cancel.mjs:18` 动态参数没有可用实参：contents；`scripts/test-codex-recovery-cancel.mjs:18` 生成入口不能静态还原：动态参数没有可用实参：name；`scripts/test-codex-recovery-cancel.mjs:18` 动态参数没有可用实参：plugin；`scripts/test-codex-recovery-cancel.mjs:18` 生成入口不能静态还原：动态参数没有可用实参：plugin；`scripts/test-codex-recovery-cancel.mjs:18` 构建参数还原失败：The "paths[0]" argument must be of type string. Received undefined；`scripts/test-codex-recovery-cancel.mjs:18` 生成入口参数还原失败：The "paths[0]" argument must be of type string. Received undefined
- `test-comfy-model-browser.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-comfy-model-folders.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-comfy-qwen-manual.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-comfy-validation.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-cursor-theme.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-dev-agent-health.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-director-apimart-frame-lifecycle.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-director-audio-title-render.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-director-budget-freeze.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-director-capability-project-scope.mjs`：`scripts/test-director-capability-project-scope.mjs:35` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-director-capability-project-scope.mjs:36` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-director-prompt-review.mjs`：`scripts/test-director-prompt-review.mjs:71` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-director-prompt-review.mjs:72` 生成入口不能静态还原：构建参数依赖运行时资源：directory
- `test-director-time-map.mjs`：`scripts/test-director-time-map.mjs:35` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-director-visual-context.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-editing-audio-source-metadata.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-editing-export-title-gate.mjs`：`scripts/test-editing-export-title-gate.mjs:6` 生成入口参数还原失败：The "paths[0]" argument must be of type string. Received undefined
- `test-enhance-hybrid-real-cli.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-enhance-worker.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-flow-edge-drag-runtime.mjs`：`scripts/test-flow-edge-drag-runtime.mjs:24` Vite 入口动态生成，不能静态还原
- `test-g26-gen-ui.mjs`：`scripts/test-g26-gen-ui.mjs:23` Vite 入口动态生成，不能静态还原
- `test-gpt-size-presets.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-image-caption-ui.mjs`：`scripts/test-image-caption-ui.mjs:108` Vite 入口尚未生成：caption-ui-entry.tsx
- `test-image-continuity.mjs`：`scripts/test-image-continuity.mjs:28` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-image-continuity.mjs:29` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-image-upload.mjs`：`scripts/test-image-upload.mjs:12` Vite 入口动态生成，不能静态还原
- `test-integ-compiled-access.mjs`：`scripts/test-integ-compiled-access.mjs:24` 生成入口不能静态还原：构建参数依赖运行时资源：project；`scripts/test-integ-compiled-access.mjs:26` 生成入口不能静态还原：构建参数依赖运行时资源：project
- `test-integ-compiled-fingerprint.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-local-mcp-http.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-local-mcp-processing.mjs`：`scripts/test-local-mcp-processing.mjs:53` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-local-mcp-processing.mjs:55` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-local-mcp.mjs`：`scripts/test-local-mcp.mjs:45` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-local-mcp.mjs:46` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-manual-alpha.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-media-process.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-name-pattern.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-no-native-select.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-p10d3-regressions.mjs`：`scripts/test-p10d3-regressions.mjs:27` Vite 入口动态生成，不能静态还原
- `test-p13-integ-driver.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-p13-perf-suite.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-p16-bundle-check.mjs`：`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:216` 构建参数没有初始化值 options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-vite.mjs:45` 构建参数依赖运行时资源：root；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:216` 构建参数没有初始化值 options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-vite.mjs:45` 构建参数依赖运行时资源：root；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:216` 构建参数没有初始化值 options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-vite.mjs:45` 构建参数依赖运行时资源：root；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:216` 构建参数没有初始化值 options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-vite.mjs:45` 构建参数依赖运行时资源：root；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:216` 构建参数没有初始化值 options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-vite.mjs:45` 构建参数依赖运行时资源：root；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:216` 构建参数没有初始化值 options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-check.mjs:209` 动态参数没有可用实参：options；`scripts/qa/bundle-vite.mjs:45` 构建参数依赖运行时资源：root；`scripts/qa/generated.html` Vite 静态入口不可读：ENOENT: no such file or directory, open 'G:\Project\momo-wt\stk4-fin\scripts\qa\generated.html'
- `test-p16-integ-output.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-p18-w3-picker-ui.mjs`：`scripts/test-p18-w3-picker-ui.mjs:18` Vite 入口动态生成，不能静态还原
- `test-p18-w4-bundle.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-p18-w4-panels.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-p18-w4-startup.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-p19-integ-list-size.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-p19-narrow.mjs`：`scripts/test-p19-narrow.mjs:21` Vite 入口动态生成，不能静态还原
- `test-parts-core-perf-runtime.mjs`：`scripts/test-parts-core-perf-runtime.mjs:35` Vite 入口动态生成，不能静态还原
- `test-parts-cross-origin.mjs`：`scripts/test-parts-cross-origin.mjs:55` 构建参数依赖运行时资源：assets
- `test-parts-description-stale.mjs`：`scripts/test-parts-description-stale.mjs:7` 构建参数依赖运行时资源：baselineRules；`scripts/qa/p13-recognition-harness.mjs:16` 生成入口参数还原失败：ENOENT: no such file or directory, open 'G:\Project\momo-wt\stk4-fin\work\build-cache\parts-fixtures\real-20261106\job.fixture.json'；`scripts/qa/p13-recognition-harness.mjs:25` Vite 入口尚未生成：work/build-cache/stk4-fin/qa/description-stale/harness.tsx
- `test-parts-nomask-fill.mjs`：`scripts/test-parts-nomask-fill.mjs:11` Vite 入口动态生成，不能静态还原
- `test-parts-p5b-suite.mjs`：`scripts/test-parts-p5b-suite.mjs:15` Vite 入口动态生成，不能静态还原
- `test-parts-p6b-suite.mjs`：`scripts/test-parts-p6b-suite.mjs:14` Vite 入口动态生成，不能静态还原；`scripts/test-parts-p6b-suite.mjs:14` Vite 入口动态生成，不能静态还原
- `test-parts-p6c-suite.mjs`：`scripts/test-parts-p6c-suite.mjs:28` Vite 入口动态生成，不能静态还原；`scripts/test-parts-p6c-suite.mjs:28` Vite 入口动态生成，不能静态还原
- `test-parts-pixel-worker.mjs`：`scripts/test-parts-pixel-worker.mjs:13` Vite 入口动态生成，不能静态还原
- `test-parts-recognition-model-runtime.mjs`：`scripts/qa/p13-recognition-harness.mjs:16` 生成入口参数还原失败：ENOENT: no such file or directory, open 'G:\Project\momo-wt\stk4-fin\work\build-cache\parts-fixtures\real-20261106\job.fixture.json'；`scripts/qa/p13-recognition-harness.mjs:25` Vite 入口尚未生成：work/build-cache/stk4-fin/qa/recognition-model/harness.tsx
- `test-parts-undo-steps-runtime.mjs`：`scripts/test-parts-undo-steps-runtime.mjs:35` Vite 配置还原失败：ENOENT: no such file or directory, open 'G:\Project\momo-wt\stk4-fin\work\build-cache\parts-fixtures\real-20261106\job.fixture.json'
- `test-persist-idb.mjs`：`scripts/test-persist-idb.mjs:16` Vite 入口动态生成，不能静态还原
- `test-persist-preview-runtime.mjs`：`scripts/test-persist-preview-runtime.mjs:15` Vite 入口动态生成，不能静态还原
- `test-poster-complex-limits.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-poster-contract.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-poster-font-refresh.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-poster-initialization.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-poster-isolation.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-poster-manual-plan.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-poster-photoshop-pixels.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-poster-planner.mjs`：`scripts/test-poster-planner.mjs:18` 构建参数在初始化后有无法静态还原的写入：stubs
- `test-poster-products.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-poster-recognition.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-poster-reliability.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-poster-repair-versions.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-psd-asset-reference.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-psd-export-host.mjs`：`scripts/test-psd-export-host.mjs:83` 构建参数还原失败：Cannot use 'import.meta' outside a module
- `test-run-flow-outcome.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-run-task-coverage.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-runner-nested-groups.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-calibration.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-continuity.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-editing.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-fusion-prompt.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-geometry.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-jobs.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-reconcile.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-region-edit.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-render.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-resources.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-runner.mjs`：`scripts/test-scene-runner.mjs:36` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-scene-runner.mjs:37` 构建参数依赖运行时资源：dir；`scripts/test-scene-runner.mjs:52` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-scene-surfaces.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-transform.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-viewport-input.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-scene-viewport.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-skill-filter.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-svg-draw-ui.mjs`：`scripts/test-svg-draw-ui.mjs:132` Vite 入口尚未生成：__svg-draw-fixture.tsx
- `test-svg-draw.mjs`：`scripts/test-svg-draw.mjs:18` Vite 入口动态生成，不能静态还原
- `test-thumb-main-eager.mjs`：`scripts/test-thumb-main-eager.mjs:72` 构建参数还原失败：The "paths[0]" argument must be of type string. Received undefined
- `test-thumb-main-intrinsic.mjs`：`scripts/test-thumb-main-intrinsic.mjs:26` 构建参数还原失败：The "paths[0]" argument must be of type string. Received undefined
- `test-vector-color-merge.mjs`：`scripts/test-vector-color-merge.mjs:13` 构建参数没有初始化值 name；`scripts/test-vector-color-merge.mjs:13` 生成入口不能静态还原：构建参数没有初始化值 name
- `test-vector-rebuild-export-choice.mjs`：`scripts/test-vector-rebuild-export-choice.mjs:40` 构建参数还原失败：Cannot read properties of undefined (reading 'getText')
- `test-vector-reference-projective-integration-ui.mjs`：`scripts/test-vector-reference-projective-integration-ui.mjs:36` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：protocol；`scripts/test-vector-reference-projective-integration-ui.mjs:44` 动态参数没有可用实参：delay；`scripts/test-vector-reference-projective-integration-ui.mjs:44` 构建参数还原失败：Cannot find module 'G:\Project\momo-wt\stk4-fin\work\build-cache\stk4-fin\qa\protocol-ui.mjs' imported from G:\Project\momo-wt\stk4-fin\scripts\qa\bundle-check.mjs；`scripts/test-vector-reference-projective-integration-ui.mjs:44` 构建参数还原失败：Cannot find module 'G:\Project\momo-wt\stk4-fin\work\build-cache\stk4-fin\qa\protocol-ui.mjs' imported from G:\Project\momo-wt\stk4-fin\scripts\qa\bundle-check.mjs
- `test-vector-reference-projective-integration.mjs`：`scripts/test-vector-reference-projective-integration.mjs:10` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：prelude；`scripts/test-vector-reference-projective-integration.mjs:13` 构建参数还原失败：Cannot find module 'G:\Project\momo-wt\stk4-fin\work\build-cache\stk4-fin\qa\protocol.mjs' imported from G:\Project\momo-wt\stk4-fin\scripts\qa\bundle-check.mjs
- `test-vector-reference-redraw-budget.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-vector-reference-redraw-lifecycle.mjs`：`scripts/test-vector-reference-redraw-lifecycle.mjs:12` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：prelude；`scripts/test-vector-reference-redraw-lifecycle.mjs:14` 构建参数还原失败：Cannot find module 'G:\Project\momo-wt\stk4-fin\work\build-cache\stk4-fin\qa\protocol.mjs' imported from G:\Project\momo-wt\stk4-fin\scripts\qa\bundle-check.mjs
- `test-vector-reference-redraw.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-vector-stacked-source.mjs`：`scripts/p16-v-utils.mjs:18` 动态参数没有可用实参：tree；`scripts/p16-v-utils.mjs:19` 生成入口不能静态还原：动态参数没有可用实参：tree
- `test-vector-stage-ui.mjs`：`scripts/test-vector-stage-ui.mjs:89` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：prefix
- `test-vector-stage-view.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-vector-structure-plan.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-vector-structured-stage-cache-baseline.mjs`：`scripts/test-vector-structured-stage-cache-baseline.mjs:10` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：source
- `test-vector-structured-text-browser.mjs`：`scripts/qa/p18-vector-text-harness.mjs:50` 生成入口不能静态还原：构建参数没有初始化值 pdfRequest；`scripts/qa/p18-vector-text-harness.mjs:50` 生成入口不能静态还原：构建参数没有初始化值 pdfRequest；`scripts/qa/p18-vector-text-harness.mjs:52` Vite 配置不能静态还原：构建参数没有初始化值 pdfRequest
- `test-vector-vspeed-suite.mjs`：没有可静态还原的打包入口；请以该测试的实际运行结果为准
- `test-video-audio-request.mjs`：`scripts/test-video-audio-request.mjs:23` 构建参数还原失败：The "paths[0]" argument must be of type string. Received undefined；`scripts/test-video-audio-request.mjs:24` 生成入口参数还原失败：The "paths[0]" argument must be of type string. Received undefined

## bundle-check partial（逐项）

- `test-agent-action-validation-feedback.mjs`：`scripts/test-agent-action-validation-feedback.mjs:33` 构建参数依赖运行时资源：legacyProtocolSource；`scripts/test-agent-action-validation-feedback.mjs:34` 生成入口不能静态还原：构建参数依赖运行时资源：legacyProtocolSource
- `test-agent-codex-receipts.mjs`：`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource
- `test-agent-cold-storage-orphans.mjs`：`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource
- `test-agent-cold-storage.mjs`：`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource
- `test-agent-comfy-mapped-batch-store.mjs`：`scripts/test-agent-comfy-mapped-batch-store.mjs:13` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：host
- `test-agent-comfy-mapped-batch.mjs`：`scripts/test-agent-comfy-mapped-batch.mjs:7` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：prefix
- `test-agent-comfy-mapped-input.mjs`：`scripts/test-agent-comfy-mapped-input.mjs:9` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：host
- `test-agent-comfy-mapped-store.mjs`：`scripts/test-agent-comfy-mapped-store.mjs:8` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：original
- `test-agent-comfy-policy-confirm.mjs`：`scripts/test-agent-comfy-policy-confirm.mjs:20` 构建参数还原失败：Cannot find module 'G:\Project\momo-wt\stk4-fin\scripts\qa\qa\actual-agent-fingerprint.mjs' imported from G:\Project\momo-wt\stk4-fin\scripts\qa\bundle-check.mjs
- `test-agent-conversation-decision-scope.mjs`：`scripts/test-agent-conversation-decision-scope.mjs:27` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-agent-conversation-diagnostics.mjs`：`scripts/test-agent-conversation-diagnostics.mjs:25` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-agent-conversation-group-recovery.mjs`：`scripts/test-agent-conversation-group-recovery.mjs:5` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：original
- `test-agent-conversation-image-count.mjs`：`scripts/test-agent-conversation-image-count.mjs:22` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：host
- `test-agent-conversation-manual-media.mjs`：`scripts/test-agent-conversation-manual-media.mjs:22` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：prefix
- `test-agent-conversation-media-recovery.mjs`：`scripts/test-agent-conversation-media-recovery.mjs:70` 生成入口不能静态还原：构建参数没有初始化值 kind；`scripts/test-agent-conversation-media-recovery.mjs:121` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：prefix；`scripts/test-agent-conversation-media-recovery.mjs:64` 生成入口参数还原失败：缺少夹具：G:\Project\momo-wt\stk4-fin\work\agent-runs\20261018-v2-open-source\video-duration-fixture.mjs
- `test-agent-conversation-policy-context.mjs`：`scripts/test-agent-conversation-policy-context.mjs:25` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-agent-conversation-read-revalidation.mjs`：`scripts/test-agent-conversation-read-revalidation.mjs:5` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：core
- `test-agent-conversation-runtime.mjs`：`scripts/test-agent-conversation-runtime.mjs:27` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-agent-conversation-runtime.mjs:62` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-agent-conversation-runtime.mjs:104` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-agent-conversation-runtime.mjs:110` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-agent-ctx-replay.mjs`：`scripts/test-agent-ctx-replay.mjs:20` 构建参数依赖运行时资源：baselineContextSource
- `test-agent-derived-manual-media.mjs`：`scripts/test-agent-derived-manual-media.mjs:106` 构建参数在初始化后有无法静态还原的写入：boundaries
- `test-agent-design-validation-rules.mjs`：`scripts/test-agent-design-validation-rules.mjs:15` 构建参数依赖运行时资源：legacySource
- `test-agent-explanation-review-schema-integration.mjs`：`scripts/test-agent-explanation-review-schema-integration.mjs:29` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-explanation-review-scope.mjs`：`scripts/test-agent-explanation-review-scope.mjs:11` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-generic-text-body.mjs`：`scripts/test-agent-generic-text-body.mjs:57` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-goal-context-budget.mjs`：`scripts/test-agent-goal-context-budget.mjs:90` 构建参数还原失败：Cannot find module 'G:\Project\momo-wt\stk4-fin\scripts\qa\qa\agent-test-support.mjs' imported from G:\Project\momo-wt\stk4-fin\scripts\qa\bundle-check.mjs
- `test-agent-goal-decision-correction.mjs`：`scripts/test-agent-goal-decision-correction.mjs:27` 构建参数在初始化后有无法静态还原的写入：probeRun；`scripts/test-agent-goal-decision-correction.mjs:27` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：probeRun
- `test-agent-goal-model-context.mjs`：`scripts/test-agent-goal-model-context.mjs:32` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-goal-preflight.mjs`：`scripts/test-agent-goal-preflight.mjs:29` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-goalrun-history.mjs`：`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource
- `test-agent-goalrun-replay.mjs`：`scripts/test-agent-goalrun-replay.mjs:39` 构建参数没有初始化值 statements；`scripts/test-agent-goalrun-replay.mjs:48` 构建参数没有初始化值 executeToolNode
- `test-agent-group-reference-replacement.mjs`：`scripts/test-agent-group-reference-replacement.mjs:5` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：source
- `test-agent-group-reference-turn-guard.mjs`：`scripts/test-agent-group-reference-turn-guard.mjs:29` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：source；`scripts/test-agent-group-reference-turn-guard.mjs:29` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：source
- `test-agent-group-reference-video.mjs`：`scripts/test-agent-group-reference-video.mjs:5` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：source
- `test-agent-image-request-ledger.mjs`：`scripts/test-agent-image-request-ledger.mjs:8` 生成入口不能静态还原：构建参数依赖运行时资源：temp
- `test-agent-local-execution-scope.mjs`：`scripts/test-agent-local-execution-scope.mjs:24` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-local-execution-scope.mjs:65` 构建参数没有初始化值 loopNodes；`scripts/test-agent-local-execution-scope.mjs:86` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-local-execution-scope.mjs:86` 构建参数在初始化后有无法静态还原的写入：mocks；`scripts/test-agent-local-execution-scope.mjs:86` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-multi-chain.mjs`：`scripts/test-agent-multi-chain.mjs:53` Vite 入口动态生成，不能静态还原
- `test-agent-multi-preset.mjs`：`scripts/test-agent-multi-preset.mjs:55` Vite 入口动态生成，不能静态还原
- `test-agent-ollama-schema.mjs`：`scripts/test-agent-ollama-schema.mjs:11` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-agent-output-source-identity.mjs`：`scripts/test-agent-output-source-identity.mjs:56` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-output-source-identity.mjs:56` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-output-source-identity.mjs:56` 生成入口参数还原失败：Assignment to constant variable.
- `test-agent-panel-layout.mjs`：`scripts/test-agent-panel-layout.mjs:66` Vite 配置不能静态还原：构建参数没有初始化值 videoBytes
- `test-agent-panel-media.mjs`：`scripts/test-agent-panel-media.mjs:27` 构建参数没有初始化值 expression
- `test-agent-plan-resources.mjs`：`scripts/test-agent-plan-resources.mjs:10` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-agent-planning-output-boundary.mjs`：`scripts/test-agent-planning-output-boundary.mjs:23` 构建参数没有初始化值 statements；`scripts/test-agent-planning-output-boundary.mjs:24` 生成入口不能静态还原：构建参数没有初始化值 statements
- `test-agent-prompt-hygiene.mjs`：`scripts/test-agent-prompt-hygiene.mjs:135` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-routing.mjs`：`scripts/test-agent-routing.mjs:52` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-agent-run-presentation-ui.mjs`：`scripts/test-agent-run-presentation-ui.mjs:204` 构建参数没有初始化值 before
- `test-agent-run-store-performance.mjs`：`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource
- `test-agent-runtime.mjs`：`scripts/test-agent-runtime.mjs:15` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-agent-script-narrative-review.mjs`：`scripts/test-agent-script-narrative-review.mjs:22` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-static-registration-durable.mjs`：`scripts/test-agent-static-registration-durable.mjs:11` 生成入口不能静态还原：构建参数没有初始化值 mode；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口不能静态还原：构建参数没有初始化值 mode；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.；`scripts/test-agent-static-registration-durable.mjs:11` 生成入口参数还原失败：Assignment to constant variable.
- `test-agent-static-text-chat.mjs`：`scripts/test-agent-static-text-chat.mjs:61` 生成入口不能静态还原：构建参数在初始化后有无法静态还原的写入：prefix
- `test-agent-sticker-preset.mjs`：`scripts/test-agent-sticker-preset.mjs:87` Vite 入口动态生成，不能静态还原
- `test-agent-text-review-upstream.mjs`：`scripts/test-agent-text-review-upstream.mjs:12` 构建参数在初始化后有无法静态还原的写入：mocks
- `test-agent-user-image-replacement.mjs`：`scripts/test-agent-user-image-replacement.mjs:39` 生成入口参数还原失败：Cannot find module 'G:\Project\momo-wt\stk4-fin\work\build-cache\stk4-fin\qa\user-image-replacement-4jfH7T\original-user-image-host.mjs' imported from G:\Project\momo-wt\stk4-fin\scripts\qa\bundle-check.mjs
- `test-agent-user-image-source.mjs`：`scripts/test-agent-user-image-source.mjs:52` 生成入口参数还原失败：Cannot find module 'G:\Project\momo-wt\stk4-fin\work\build-cache\stk4-fin\qa\user-image-source-GI3P44\original-selected-capability-host.mjs' imported from G:\Project\momo-wt\stk4-fin\scripts\qa\bundle-check.mjs
- `test-angle-light.mjs`：`scripts/test-angle-light.mjs:40` 构建参数没有初始化值 v；`scripts/test-angle-light.mjs:42` 构建参数没有初始化值 v
- `test-board-agent-cold-storage-integration.mjs`：`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource；`scripts/test-agent-cold-storage.mjs:89` 构建参数依赖运行时资源：baselineSource
- `test-canvas-task-execution.mjs`：`scripts/test-canvas-task-execution.mjs:92` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-canvas-task-runner.mjs`：`scripts/test-canvas-task-runner.mjs:72` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-canvas-task-runtime.mjs`：`scripts/test-canvas-task-runtime.mjs:45` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-canvas-task.mjs`：`scripts/test-canvas-task.mjs:12` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-canvas-wire-apply.mjs`：`scripts/test-canvas-wire-apply.mjs:21` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-chat-continuity.mjs`：`scripts/test-chat-continuity.mjs:24` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-codex-console.mjs`：`scripts/test-codex-console.mjs:23` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-codex-credits-precheck.mjs`：`scripts/test-codex-credits-precheck.mjs:14` 构建参数没有初始化值 branch
- `test-codex-strict-adapter.mjs`：`scripts/test-codex-strict-adapter.mjs:13` 构建参数还原失败：Cannot read properties of undefined (reading 'statements')
- `test-codex-structured-output.mjs`：`scripts/test-codex-structured-output.mjs:13` 构建参数没有初始化值 schema
- `test-comfy-catalog-sync.mjs`：`scripts/test-comfy-catalog-sync.mjs:40` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-director-delivery.mjs`：`scripts/test-director-delivery.mjs:65` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-director-prompt-persistence.mjs`：`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-director-prompt-persistence.mjs:20` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-enhance-engines.mjs`：`scripts/test-enhance-engines.mjs:88` Vite 配置不能静态还原：构建参数没有初始化值 blankBytes；`scripts/test-enhance-model.mjs:88` Vite 入口动态生成，不能静态还原
- `test-gpt-image-26-markup.mjs`：`scripts/test-gpt-image-26-markup.mjs:115` 构建参数还原失败：ENOENT: no such file or directory, open 'G:\Project\momo-wt\stk4-fin\work\build-cache\g26-fixtures\g26-transparent.png'
- `test-gpt-image-26.mjs`：`scripts/test-gpt-image-26.mjs:43` 构建参数依赖运行时资源：baselineSource
- `test-local-mcp-runtime.mjs`：`scripts/test-local-mcp-runtime.mjs:30` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-node-controls.mjs`：`scripts/test-node-controls.mjs:63` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-p13-integration-runtime.mjs`：`scripts/qa/p13-recognition-harness.mjs:16` 生成入口参数还原失败：ENOENT: no such file or directory, open 'G:\Project\momo-wt\stk4-fin\work\build-cache\parts-fixtures\real-20261106\job.fixture.json'；`scripts/qa/p13-recognition-harness.mjs:25` Vite 入口尚未生成：work/build-cache/stk4-fin/qa/integ-undo-model-link/harness.tsx
- `test-p19-integ-cache-size.mjs`：`scripts/test-p19-integ-cache-size.mjs:14` 生成入口不能静态还原：构建参数依赖运行时资源：root；`scripts/test-p19-integ-cache-size.mjs:63` 生成入口不能静态还原：构建参数依赖运行时资源：root
- `test-parts-clean.mjs`：`scripts/test-parts-clean.mjs:19` 动态参数没有可用实参：source；`scripts/test-parts-clean.mjs:19` 构建参数还原失败：ENOENT: no such file or directory, open 'G:\Project\momo-wt\stk4-fin\docs\qa\parts-workflow-20261104\p9b\r2\before\source\src\core\partsClean.ts'；`scripts/test-parts-clean.mjs:19` 构建参数还原失败：ENOENT: no such file or directory, open 'G:\Project\momo-wt\stk4-fin\docs\qa\parts-workflow-20261104\p9b\candidate\partsClean.ts'
- `test-parts-font-match-runtime.mjs`：`scripts/test-parts-font-match-runtime.mjs:17` 构建参数依赖运行时资源：baseline
- `test-parts-merge-text.mjs`：`scripts/test-parts-merge-text.mjs:48` Vite 配置不能静态还原：构建参数在初始化后有无法静态还原的写入：css；`scripts/test-parts-merge-text.mjs:141` 构建参数依赖运行时资源：baselineSource
- `test-parts-ocr-auto-runtime.mjs`：`scripts/test-parts-ocr-auto-runtime.mjs:47` Vite 配置不能静态还原：构建参数在初始化后有无法静态还原的写入：css
- `test-parts-ready-compat.mjs`：`scripts/test-parts-ready-compat.mjs:10` 生成入口不能静态还原：构建参数依赖运行时资源：baseline；`scripts/test-parts-ready-compat.mjs:11` 动态参数没有可用实参：contents；`scripts/test-parts-ready-compat.mjs:11` 构建参数依赖运行时资源：baseline
- `test-parts-text-color-real.mjs`：`scripts/qa/p13-text-harness.mjs:13` 构建参数依赖运行时资源：p12
- `test-parts-text-quality-runtime.mjs`：`scripts/qa/p13-text-harness.mjs:13` 构建参数依赖运行时资源：baseline
- `test-photoshop-exchange-png.mjs`：`scripts/test-photoshop-exchange-png.mjs:5` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-photoshop-model-plan.mjs`：`scripts/test-photoshop-model-plan.mjs:14` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-photoshop-model-request.mjs`：`scripts/test-photoshop-model-request.mjs:12` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-photoshop-model-worker.mjs`：`scripts/test-photoshop-model-worker.mjs:7` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-prompt-history-limit.mjs`：`scripts/test-prompt-history-limit.mjs:21` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-prompt-output.mjs`：`scripts/test-prompt-output.mjs:13` 生成入口不能静态还原：构建参数依赖运行时资源：dir；`scripts/test-prompt-output.mjs:56` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-psd-export-ui.mjs`：`scripts/test-psd-export-ui.mjs:37` Vite 入口动态生成，不能静态还原
- `test-scene-background.mjs`：`scripts/test-scene-background.mjs:11` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-scene-drop.mjs`：`scripts/test-scene-drop.mjs:12` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-scene-integration.mjs`：`scripts/test-scene-integration.mjs:12` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-scene-runtime.mjs`：`scripts/test-scene-runtime.mjs:40` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-scene-state.mjs`：`scripts/test-scene-state.mjs:13` 生成入口不能静态还原：构建参数依赖运行时资源：dir
- `test-sticker-split.mjs`：`scripts/test-sticker-split.mjs:220` Vite 入口动态生成，不能静态还原；`scripts/test-sticker-split.mjs:303` Vite 入口动态生成，不能静态还原
- `test-vector-hotspots.mjs`：`scripts/test-vector-hotspots.mjs:10` 动态参数没有可用实参：ref；`scripts/test-vector-hotspots.mjs:11` 生成入口不能静态还原：动态参数没有可用实参：ref
- `test-vector-stacked-source-ui.mjs`：`scripts/p16-v-utils.mjs:18` 动态参数没有可用实参：tree；`scripts/p16-v-utils.mjs:19` 生成入口不能静态还原：动态参数没有可用实参：tree
- `test-voice-input.mjs`：`scripts/test-voice-input.mjs:39` 生成入口不能静态还原：构建参数依赖运行时资源：dir

完整静态计数、每项checked及所有限制见[bundle-summary.json](bundle-summary.json)，汇总及所有修改路径见[summary.json](summary.json)。

## 界面与资源

保留SVG、PSD及模板直达的三主题/窄窗口截图于screenshots/；主代理抽看SVG深色宽窗/浅色窄窗、PSD浅色宽窗/黑色窄窗，未见新文案裁切或新增布局问题。窄画布助手覆盖行为沿项目既定规则。页面/服务退出由测试finally完成，原驱动已退出；下一步预检前QA端口监听数为0。额外读取Windows全局进程列表被Get-CimInstance权限拒绝，未重试或更换工具，不将空返回当作“残留进程0”的独立证据。

## 修改文件

- `docs/使用说明/Agent 导出分层 PSD.md`
- `docs/使用说明/MOMO创作助手-使用说明.md`
- `docs/使用说明/MOMO创作助手-能力清单.md`
- `docs/使用说明/直接绘制矢量.md`
- `scripts/fixtures/agent-paid-descriptors.json`
- `scripts/run-task-coverage.json`
- `scripts/test-agent-comfy-availability-guard.mjs`
- `scripts/test-agent-derived-registry.mjs`
- `scripts/test-agent-goal-board-criteria.mjs`
- `scripts/test-agent-goal-complete-race.mjs`
- `scripts/test-agent-goal-known-stop-resume.mjs`
- `scripts/test-agent-goal-layout-coverage.mjs`
- `scripts/test-agent-goal-layout-source-scope.mjs`
- `scripts/test-agent-goal-media-evidence.mjs`
- `scripts/test-agent-goal-multistep-delivery.mjs`
- `scripts/test-agent-goal-review-facts.mjs`
- `scripts/test-agent-goal-review-scope.mjs`
- `scripts/test-agent-image-output-checks.mjs`
- `scripts/test-agent-local-execution-scope.mjs`
- `scripts/test-agent-media-integration.mjs`
- `scripts/test-agent-media-offline-chain.mjs`
- `scripts/test-agent-multi-chain.mjs`
- `scripts/test-agent-routing.mjs`
- `scripts/test-agent-run-details-browser.mjs`
- `scripts/test-agent-run-details-ux.mjs`
- `scripts/test-agent-svg-draw.mjs`
- `scripts/test-capability-meta.mjs`
- `scripts/test-negative-image-reconcile.mjs`
- `scripts/test-sticker-requirements.mjs`
- `scripts/test-svg-draw.mjs`
- `src/core/agentEngine.ts`
- `src/core/agentRuntime/derivedCapabilities/svgDraw.ts`
- `src/core/assistantPreset.ts`
- `src/core/assistantSvgDraw.ts`
- `src/core/canvasPsdTool.ts`
- `src/core/capability/index.ts`
- `src/core/nodeEdit.ts`
- `src/core/stickerPresets.ts`
- `src/core/svgDraw.ts`
- `src/core/svgDrawInput.ts`

本目录的README、summary、快照/coverage差异、日志和截图为附加验收证据。补桩审查依据另见下列文件。清理记录见summary.json的cleanup字段。

## 缓存清理未执行

已尝试在本任务G盘目录核对绝对路径/链接点后清理本轮dist、Vite与浏览器缓存，但exec_command在创建PowerShell进程之前被自动执行策略拒绝，返回“blocked by policy”，没有更具体理由。整条命令未执行，未删除目录，释放空间0；没有换工具或命令绕过。缓存保留在work/build-cache/stk4-fin/，原theirs备份和所有夹具同样保留。工作区源码/测试/证据已经完成，不因清理被拒而省略交付。
