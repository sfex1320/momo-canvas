# ux-n：回归失败收尾

工作区：`G:/Project/momo-wt/ux-m`。日期：2026-11-16（日志 UTC 为 11-17）。沿用任务开始时的全部未提交改动；没有提交、推送、启动用户应用、运行整套回归或真实模型。仅使用内置子智能体。

本次修改 **31 个文件：29 个测试/辅助脚本、2 个产品展示模块**；完整清单、字节数及 SHA-256 见 [changed-files.json](changed-files.json)。产品修复仅为缺少输入正文的旧/未运行任务增加空值保护，防止详细步骤或技术记录使画布崩溃；未修改执行、生成、计费和持久化行为。

**不能宣称整套已全绿。** 可运行的原失败及额外发现的问题已修复并验证；历史夹具缺失的测试保留实际退出 1 和精确缺失路径。两个长套件已完整运行并自然退出，均只有真实拆件夹具缺失导致业务失败；原主仓 20 分钟挂起本次没有复现，未冒称已查明或已修复其原因。C 组真实优化质量/计时按要求未执行。

## 原失败逐项结论

表中 F 编号见后面的阻断表；“打包通过”不代表历史业务断言通过。

| 测试名 | 根因 | 分类 | 修改文件/方式 | 复跑结果 | 产品用户可见影响 |
| --- | --- | --- | --- | --- | --- |
| `test-agent-explanation-review-scope` | resolver 把 validators 目录当文件 | 测试缺陷 | 同名脚本候选加 `isFile()` | 原命令退出1，F2，业务未执行；原 mocks+build 独立打包退出0 | 无 |
| `test-agent-explanation-review-schema-integration` | 同上 | 测试缺陷 | 同名脚本 | 原命令退出1，F1，业务未执行；实际解析回调探针通过 | 无 |
| `test-agent-generic-text-body` | 同上 | 测试缺陷 | 同名脚本 | 原命令退出1，F3，业务未执行；原有 delta-v2/v3 共10例退出0 | 无 |
| `test-agent-text-review-upstream` | 同上 | 测试缺陷 | 同名脚本 | 原命令退出1，F7，业务未执行；实际解析回调探针通过 | 无 |
| `test-gpt-size-presets` | 裸 Node 不解析 modelMeta 新增无后缀依赖 grsaiHosts | 测试缺陷 | 同名脚本使用已有 `loadAgentTestModule` | 退出0；主 Agent 独立裸 Node 通过 | 无 |
| `test-agent-feed-codex-recovery` | Flow 替身缺三个数组变更导出 | 测试缺陷 | 同名脚本、`qa/agent-test-support.mjs` | 退出0；真实恢复入口/状态断言通过 | 无 |
| `test-agent-feed-known-preflight` | 同上 | 测试缺陷 | 同名脚本、共享辅助 | 打包已越过原错误；原命令退出1，F9，历史断言未执行 | 无 |
| `test-agent-design-delivery-lifecycle` | 同上 | 测试缺陷 | 同名脚本、共享辅助 | 原命令退出1，F10；原 Feed/RunMessage 打包探针退出0，历史断言未执行 | 无 |
| `test-director-time-map` | builtin 新增非时间映射工具突破原执行边界，误打入 bridge/PSD 等实现 | 测试缺陷 | 同名脚本仅隔离 workbenchTools 与 canvasPsdTool | 退出0；时间映射真实事务、回滚/并发守卫全部保留 | 无 |
| `test-vector-reference-projective-integration-ui` | 手写追加与自动补全重复导出资产/工具函数 | 测试缺陷 | 同名脚本统一用既有 AST 导出补全函数 | 用本工作区原合成夹具生成器先复现重复导出，修后完整界面退出0 | 无 |
| `test-agent-goal-w16f` | 双禁令矩阵遗漏后登记的 svgDraw/psdExport | 测试过期 | 同名脚本对齐既有 catalog 合同，增加种类存在/诊断断言 | 退出0，504检查；独立复验退出0 | 无；产品守卫未改 |
| `test-agent-multi-runtime` | 夹具漏必填 goal，下游显示名读取时失败；非确认后丢待办 | 测试缺陷 | 同名脚本补真实必填目标，加强两类确认恢复、顺序/零提交/账本断言 | 退出0，6场景；独立复验退出0 | 无；产品调度未改 |
| `test-canvas-drag-perf-runtime` | data 缺失时详细步骤和技术记录直接读 prompt/custom | **产品缺陷** | `src/modules/agent/agentRunDetailModel.ts`、`src/core/agentRuntime/qualityReportText.ts`；纯逻辑回归在 `test-agent-run-detail-integrity.mjs` | 先后两条红例均复现；修后9项纯逻辑退出0，真实拖动退出0，订阅/剪刀/P95/无页面异常均 true | 旧/未运行记录不再使任务卡与画布崩溃；不补造结果、参数或费用 |
| `test-group-toolbar-regressions` | 子项 canvas-drag 同上 | 产品缺陷的聚合表现 | 产品修复同上，聚合业务断言未改 | 首次全量除 drag 外全通过；仅复跑受影响 drag 后5个子项均0，聚合退出0 | 同上 |
| `test-canvas-subscription-regressions` | 原两个 Feed 子项同上；独立运行另发现配字入口扫描缺陷 | 测试缺陷及夹具阻断 | Flow 辅助；同名聚合为各子项隔离 CACHE/VITE_CACHE；配字见下表 | 92项已完整启动；相关失败复验后 **85 PASS / 4 FAIL / 3 NOT_RUN**，实际退出1；余4项均 F9/F11/F12；3项为原有原生快照分支，不算通过 | 无新增产品变化 |
| `scripts/qa/planar-ui.mjs`（p5b子项） | 测量移入 hook 后旧转译源码替换失效；旧图标压缩/缩放菜单合同已被11-16需求替代 | 测试过期 | 同脚本改真实 ResizeObserver/几何与 AST 接线校验；真实更多菜单行为 | 完整186/186，退出0；三主题、窄窗、平移拖动测量约束均保留 | 无 |
| `test-parts-p5b-suite` | planar 过期已修；本次 runtime 缺F13；原主仓挂起未复现 | 测试缺陷、环境阻断 | 同名脚本规范G盘缓存/入口扫描并记录每步耗时；planar同上 | 完整10阶段，**363.918秒**自然退出1；除缺夹具runtime外全0，BUILD后仅标准IO句柄 | 无 |
| `test-parts-p6c-suite` | 同一planar过期已修；runtime缺F13；原主仓挂起未复现 | 测试缺陷、环境阻断 | 同名脚本 runner/限定入口/G盘npm缓存；planar同上 | 完整11阶段，**375.560秒**自然退出1；仅runtime失败，末项poster-overlay退出0；无保活任务句柄 | 无 |
| `test-vector-rebuild-ui` | 正确分配的端口已被前置共享Vite占用，测试又监听同一端口 | 测试缺陷 | 同名脚本集成时复用已有服务，独立才自建；尊重证据目录 | 同端口二次监听红例；修后共享服务真实61项通过，子进程0，外层0 | 无 |
| `test-vector-structure-optimize-real` | 必须用原真实图片确定具体失败门；30%优化墙钟占比可能受并发扰动 | **尚未判定产品/测试** | 只读审计，无修改 | **未执行**：按任务要求留主仓真实夹具、空闲单跑与看图；全部门见 suites/report.md | 不改门槛/产品 |
| `test-vector-structure-optimize-ui` | 上项前置未获真实通过 | 尚未判定 | 无修改 | **未执行**：依赖真实优化结果；不能以本地合成界面替代 | 无 |

## 同类修复及额外发现

- 扫描 scripts 全部 onResolve，13份脚本的26处候选判定补 `isFile()`，没有只修最先报错的4份。14个解析回调实打包探针修前13失败/1通过，修后14通过；614个原业务 assert 的 AST 文本逐字保留。其余9份脚本、正式逐命令结果及精确缺失夹具见 [resolvers/report.md](resolvers/report.md)。
- 三个 Flow 导出直接调用安装包中真实 `applyNodeChanges/applyEdgeChanges/addEdge`，保留受控视口 hook；不是空函数。独立端口探针验证位置/选择/插入/删除/边去重和原数组不变，退出0。[日志](flow-ports-probe/run.log)
- `test-image-caption-ui.mjs`：独立聚合暴露504；新的干净缓存也复现，说明仅隔离缓存不足以修复。虚拟零字符入口被Vite扫描器排除，运行时补依赖后旧哈希失效；`hmr:false` 无恢复。让页面和依赖扫描共用G盘缓存中的真实TSX入口，并把Windows路径转成正斜杠。原15项业务/像素/字体/三主题窄窗断言全部保留；缺省环境15/15退出0（9.588秒），集成环境对照15/15退出0，聚合子项也退出0。[源码证据](resolvers/caption/report.md)、[最终日志](caption-ui-file-normalized/run.log)、[聚合结果](canvas-subscriptions/regressions.json)
- w16f依据：11-14新增svgDraw/psdExport登记为派生能力；`goalPlan.ts`双禁令本来排除非音频派生种类，既有catalog测试明确只留audioGen/prompt/note/llmText。不是放宽媒体禁止语义。multi夹具依据：types/计划schema/validateAgentPlan都要求goal字符串。详见 [runtime/report.md](runtime/report.md)。

## 剩余阻断：明确需要什么

下列缺失路径均指本工作区；未从主仓复制真实记录、未生成伪历史账本。需要恢复对应原始只读夹具后跑原命令，或由主仓按其已有夹具复跑。启动失败退出1如实保留，没有加skip或新预期失败。

| 编号 | 精确路径（相对工作区） | 阻断项 |
| --- | --- | --- |
| F1 | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json` | schema-integration及同类3份测试 |
| F2 | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v12-review-false.json` | explanation-review-scope |
| F3 | `work/agent-runs/20261028-backlog-completion/native/a1-progress-3.json` | generic-text-body历史全量 |
| F4 | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json` | goal-append-scope |
| F5 | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-default-review-false-failure.json` | script-default-review-resume |
| F6 | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-native-script-recheck-rejected.json` | script-narrative-review |
| F7 | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-two-reviews-failed.json` | text-review-upstream |
| F8 | `work/build-cache/agent-native-fixtures/agent-runtime.json` | negative-image-reconcile |
| F9 | `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json` | feed-known-preflight、canvas聚合 |
| F10 | `work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json` | design-delivery-lifecycle |
| F11 | `work/build-cache/stk-fixtures/real-runs-today.json` | 两个run-details真实记录测试、canvas聚合 |
| F12 | `work/agent-runs/20261019-assistant-convergence/parameter-group-chat-live-actual/returned.json` | input-group-policy-continuity的1场景，余5场景通过；canvas聚合 |
| F13 | `work/build-cache/parts-fixtures/real-sheet-fWN2EE.png` | 两个长套件的quick-elements-runtime嵌套recognition测试 |

两个套件收尾的当前证据：完整p5b和带deps-hook完整p6c均自然触发beforeExit/exit，只有标准IO；同环境真实多阶段Vite探针也自然退出0，2681个FSEventWrap/TCPServerWrap在关闭后约16ms排空。**没有复现原主仓20分钟挂起，不能给不存在的泄漏做假修复，也没有用process.exit强退。** 若原并发环境再现，需要该进程停留时的句柄/async创建栈；本轮诊断wrapper和日志已保留供原环境采集。

另有只读发现：`scripts/qa/p13-integ-policy.mjs:89` 的默认300000ms会用于两套件，本次实测已超过该值；这是独立调度风险，**不能直接认定是原20分钟挂起的原因**。按白名单未改驱动/策略。真实结构优化的全部门、30%占比公式、并发影响及需要主仓保留的图像/指标见 [suites/report.md](suites/report.md)；空闲仍失败时必须按实际失败门判断，不预设为计时抖动。

canvas聚合原有3个NOT_RUN：design-delivery-lifecycle、goal-decision-abandon、agent-run-feed-delivery-view。它们依赖原生快照的已有判断未改，本次不算通过；前一项另有独立原命令退出1和打包探针。没有将新失败登记为预期失败。

## 验收证据与独立审查

所有命令在启动时显式设置 `TEMP/TMP/TMPDIR=G:/Project/momo-wt/ux-m/work/build-cache/ux-n/tmp`；测试自身的缓存子目录均在本任务G盘目录。端口均由MOMO_QA_PORT传入，主控制器缺省从OS空闲端口选择，未新增固定端口段，避开1761–1860。`node_modules`只读junction未修改。

| 命令/验收 | 退出码及结果 | 证据 |
| --- | --- | --- |
| `npx --no-install tsc --noEmit` | 0，44.518秒 | [命令结果](typecheck-final.json)、[日志](typecheck-final.log) |
| Vite生产构建，`--configLoader runner`、本任务outDir | 0，31.474秒 | [命令结果](bundle-build-final/command-result.json)、[日志](bundle-build-final/run.log) |
| `test-p18-w4-bundle` | 0；主包1,924,678字节，门槛2,000,000，余量75,322 | [日志](bundle-gate-final/run.log)、[报告](bundle/production-bundle.json) |
| `test-run-task-coverage` | 0 | [日志](task-coverage/run.log) |
| `test-capability-meta` | 0 | [日志](capability-meta/run.log) |
| `test-agent-run-detail-integrity` | 修前两次退出1，最终9项通过/退出0 | [最终结果](technical-record-green/summary.json)、[第二条红例](technical-record-red/run.log) |
| `test-agent-task-display-title` | 0 | [日志](technical-record-title/run.log) |
| `test-agent-runtime-conversation-guards` | 0 | [日志](technical-record-conversation/run.log) |
| `test-agent-canvas-clean` | 0 | [日志](technical-record-canvas/run.log) |
| `test-agent-goal-integration` | 0 | [日志](goal-integration/run.log) |
| 主Agent独立scope原打包、w16f、multi、GPT、Flow端口验证 | 均0 | `parser-independent/`、`goal-w16f-independent/`、`multi-runtime-independent/`、`gpt-size-independent/`、`flow-ports-probe/` |
| 原投影合成集成生成器及原投影界面 | 均0，7.161/9.263秒 | `projective-fixture/`、`projective-ui-after2/` |
| 两套件/布局/共享端口的逐命令退出码和实际总耗时 | 按上表和分组报告如实记录；未把夹具失败算通过 | [suites/report.md](suites/report.md) |
| 改动空白检查 | 0 | [diff-check.log](diff-check.log) |

[主控制器逐命令记录](root-command-results.json)、[解析组全部正式命令](resolvers/after-results.json)、[运行时组红绿与相关用例](runtime/report.md)。主Agent已查看实际diff和产物，独立复现并验收两条产品空值缺陷、原拖动及相关展示测试；不只采信worker摘要。未改变测试质量/计时门，未删用例。

旧画布/节点：仅展示时容忍缺失data，不迁移、不改写原记录；回归明确核对源run不变、无结果时不补造费用/参数。界面外观无新增变化，相关布局截图在 `suites/planar-ui/` 和 `caption-ui-file-normalized/`，均含云白、深空蓝、深邃黑及窄窗。

## 依赖体积与清理

Agent文字审核到H3的实际路径包含 `directorEngine -> dynamic import(studio/h3Validation)`；不存在从contentReview到H3的纯静态路径。产品分块探针中H3校验及validators贡献15,666字节，都在延迟块；原scope测试的最终产物中两者贡献0字节（解析先遍历，后被tree-shaking删除）。因此本轮不改产品加载方式；最终Vite主包门已独立通过。两种探针和准确调用链见 [resolvers/report.md](resolvers/report.md)，不把esbuild全依赖枚举当首屏体积。

清理本轮自建缓存/编译物的计划已逐目录限定在本任务根下，并要求零链接；29个精确目标见 [cleanup-plan.json](cleanup-plan.json)。**删除命令在创建进程前被自动策略拒绝（`blocked by policy`），没有提供更具体原因；没有改用其他工具或权限绕过。实际删除0项、释放0字节，全部缓存仍保留。** 详见 [cleanup-result.json](cleanup-result.json)。没有清理原有/共享依赖缓存、用户数据或真实夹具。
