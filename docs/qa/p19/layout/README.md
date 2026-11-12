# P19-layout 验收记录

任务范围：仅本工作区，基线 `948e1d76`；不提交、不推送、不改 Rust，不启动 MOMO 或真实模型。

实施与验收计划（按用户已给定的方案直接执行）：

- [x] 先复现旧分区套层、过程记录空壳与二次排版漂移；补充普通组、图层组、固定节点的保护断言。
- [x] 为排版事务增加仅针对自动分区的安全复用、尺寸更新和解散；归一化旧自动外壳，保持成员绝对坐标；保持分区与交付证据的数据形状。
- [x] 按成员连线计算分区依赖深度，同层按原文顺序排列；验证分叉、链、菱形及 TB 的直线避挡。
- [x] 实测组头和外置节点标题尺寸后确定上内边距；普通组操作提示按悬停/选中显示。检查可用 fitView 通道。
- [x] 运行指定 Agent 测试、board/canvas 家族、bundle-check、类型检查与构建；保存三主题和窄窗前后截图，并更新使用说明。通过、失败、超时与未执行范围分别记录。

所有临时文件使用 `work/build-cache/p19-layout/`；证据仅写本目录（或由 `MOMO_QA_EVIDENCE` 指定的本目录子目录）。不修改共享预期失败登记。最终结果见下文和 [summary.json](summary.json)。

## 实现

自动分区仅认普通 `group` 的 `layout_*` ID，排除图层、分镜、画板和海报组。旧同名套层先去外层、保留内层；同类别复用旧组并吸收其他单元；仅装过程记录的旧自动组解散。解组坐标转换有独立测试证明成员绝对位置不变。用户组保留为整体，内部相对位置与数据不改；固定、在途节点及祖先继续受保护。有自身端口连线的组可直接复用，但不能删除；无法安全合并时返回原因并零提交。

事务新增 `parentId:null`、仅自动组可用的 `size` 和 `removeGroupIds`。删除须同步安置全部成员、禁止悬空原边；重挂须检查新旧两条父链。Store 仍一次提交、一次撤销；位置回执只收实际保留节点，不包含已解散的外壳。真实 Store 的撤销、重做和同句柄重放已验证。

分区依赖来自成员及组端口的原边，按最长依赖深度分列，同列保持原文顺序。初排采用紧凑间距；用线段与矩形内部相交检查同时核对分区中心连线和成员端口连线。多分支必要时增大列距，跨列捷径必要时错开中间列；只移动分区，不重接边。不能找到安全位置则拒绝提交。保留障碍使整套分区沿副轴平移，保持列和顺序。LR/TB、分叉/链/菱形、跨列捷径、异尺寸及同一障碍碰多行均有测试。

`SemanticSection`、`SemanticSectionSource`、排版回执字段与 `schemaVersion:1` 均未改变。来源计算把可识别的自动外壳视作透明层：`originalNodeIds`、结构来源戳和数据摘要不计这些外壳，成员父链跳过它们；用户组与特殊组仍计入。实际提交前的完整画布 CAS 继续包含所有原节点。旧版本含自动外壳的来源戳不保证继续有效，应重新排版取得新回执，不能冒认旧成功。

组头实际 46px，外置成员标题上伸 30px、工具条上伸 46px，因此分区上内边距取 104px。修复后标题间隔 27px（旧为 -21px）、悬停工具条间隔 11px；不是按视觉猜数。普通组 Ctrl 提示默认隐藏，在悬停、选中和键盘聚焦时显示。运行卡片增加“分区按连线排列，重复排版沿用分区”，使用说明同步更新。

## fitView 交接

核心工厂只有画布读写端口，没有 ReactFlow 视口；`useUi.runNavigation` 只支持单节点，且会选中并打开编辑器，不能用来硬接多分区。按任务约定本次未改 `SmartCanvas`、`uiStore` 或回执结构。请界面任务在排版成功、节点完成测量后，在既有 ReactFlow 上下文调用：

```ts
const sectionNodes = receipt.sections?.map(section => ({id: section.groupId}));
if (sectionNodes?.length) void fitView({
  nodes: sectionNodes, padding: .15, maxZoom: 1, duration: 250,
});
```

已有多成果定位通道为 `AgentRunFeed.tsx` 的 `locateResults`。本次组件截图通过真实 ReactFlow `fitView` 展示分区，但不代表产品已自动适配视图；自动接入留给界面任务。

## 测试与证据

新增 `test-agent-p19-layout.mjs`：20 项、退出 0，详细结果在 [unit/summary.json](unit/summary.json)。初版测试先复现过程记录旧组拒绝、二次套层和横排穿框，证据 [red/summary.json](red/summary.json)。独立审查的三个反例（带边旧组、目标固定祖先、单障碍碰多行）先红后绿，见 [review-red/summary.json](review-red/summary.json)，对应生产修复后已复验退出 0。原有断言未修改、标准未放宽。

浏览器组件：三主题与 390px 窄窗、Ctrl 提示、标题和工具条间距，最终退出 0，见 [UI 记录](ui/README.md) 和 [最终 UI 复跑](final-ui/summary.json)。组件宿主隔离组挂载自动 fit，验证真实排版产出的快照；未把它当作原生桌面验收。并行打包探测期间的冷启动 UI 重跑曾在 30 秒入口加载处超时，日志保留于 `final-focused/` 和 `final-ui/`；P19 UI 后续复跑退出 0，旧 P18 UI 在打包探测结束后独立复跑也退出 0，见 [quiet-p18-ui/result.json](quiet-p18-ui/result.json)。未改启动超时、业务断言或产品逻辑来使测试通过。

首轮指定测试驱动退出 1：12 通过、7 失败（含驱动自动附加冒烟），生产文件与旧证据保持不变，见 `regression/summary.json`。其中四项指定测试缺少本工作区的历史夹具：

- `test-agent-semantic-canvas-sections.mjs`：`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json`。
- `test-agent-semantic-work-sections.mjs`：`work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json`（测试要求固定 SHA，不可替代）。
- `test-agent-arrange-precondition.mjs`：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run6-arrange.json`。
- `test-agent-goal-layout-source-scope.mjs`：`work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json`。

本工作区搜索无这些文件；复制的 `agent-native-fixtures/` 只有 `agent-runtime.json` 和 `comfy-templates.json`。未从外部项目或 AppData 补取，未篡造夹具或修改固定哈希。需 Claude 在主仓补跑这四项。

附加冒烟中：`test-p13-integration-runtime.mjs` 缺 `parts-fixtures/real-20261106/job.fixture.json`；`test-vector-parts-vision-runtime.mjs` 在图片解码失败后等入口超时；两者未修改。`test-p13-integ-driver.mjs` 首跑受嵌套驱动继承端口上限影响，已在 1900–1919 范围独立执行原脚本退出 0，无需改共享策略。最终退出码和家族结果见下表。

## 最终检查结果

指定的十项测试：

| 测试 | 退出码 | 结果 |
| --- | ---: | --- |
| `test-agent-semantic-canvas-sections.mjs` | 1 | 缺历史夹具，未完成 |
| `test-agent-semantic-work-sections.mjs` | 1 | 缺历史夹具，未完成 |
| `test-agent-semantic-section-requirements.mjs` | 0 | 通过 |
| `test-agent-derived-sections.mjs` | 0 | 通过 |
| `test-agent-p18-g2.mjs` | 0 | 通过 |
| `test-agent-p18-g2-ui.mjs` | 0 | 最终独立复跑通过；保留中途导航超时记录 |
| `test-agent-canvas-layout.mjs` | 0 | 通过 |
| `test-agent-arrange-precondition.mjs` | 1 | 缺历史夹具，未完成 |
| `test-agent-goal-layout-coverage.mjs` | 0 | 通过 |
| `test-agent-goal-layout-source-scope.mjs` | 1 | 缺历史夹具，未完成 |

其他要求及独立验收：

| 命令/项目 | 退出码 | 结果 |
| --- | ---: | --- |
| 新增 `test-agent-p19-layout.mjs` | 0 | 20 项通过 |
| 新增 `test-agent-p19-layout-ui.mjs` | 0 | 三主题/390px 窄窗、前后布局、标题和工具条尺寸、提示显隐、零外部请求 |
| `node scripts/run-p13-integ.mjs --family=board --skip-build` | 0 | 6 项通过，含保存性能 |
| `node scripts/run-p13-integ.mjs --family=canvas --skip-build` | 1 | 9 项通过，聚合入口失败；拖动性能通过 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 482 入口完成链接、0 失败；182 无法静态还原，79 个已链接入口仍有部分未覆盖；实际耗时 2,594,368ms |
| `npx --no-install tsc --noEmit` | 0 | 通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-layout/dist` | 0 | 通过，实际耗时 92,079ms |
| 原驱动自测独立复跑 | 0 | 未改共享驱动/策略 |

build/board/canvas 的构建与日志、静态链接结果分别在对应子目录。打包报告保留精简 JSON 和经解压 SHA256 校验的完整 `bundle/bundle-check/full-report.json.gz`；静态链接不等同完整产品回归。回归驱动的汇总去除了重复输入集合，保留真实退出码、日志指针和是否改动旧文件的检查。

### canvas 聚合入口的实际失败边界

`test-canvas-subscription-regressions.mjs` 继续展开了 79 个子项，最终 72 PASS、4 FAIL、3 BLOCKED。原 1,200,000ms 门限已触发，驱动终止请求返回非零后按原实现等待自然退出；最终子进程退出 1、驱动记录 **124 / timedOut:true**，实际耗时 1,738,948ms。没有改时限，没有通过其他工具或权限模式终止，也没有把超时/阻塞记为通过。详见 `canvas/aggregate-results.json`、`canvas/logs/test-canvas-subscription-regressions.mjs.log` 和 [诊断](canvas-diagnosis.json)。

- `test-agent-conversation-ui.mjs`：旧断言要求 ready + autonomous 不显示“继续任务”，基线 `AgentRunFeed.tsx` 已允许 ready/paused 继续；对应生产代码与 `948e1d76` 相同。
- `test-agent-nested-group-inputs.mjs`：旧断言要求 `layerGroup:true` 抛错，基线 `groupTraversal.ts` 已接受该形式；相关输入/遍历/计划代码与基线相同。
- `test-agent-feed-known-preflight.mjs`：缺 `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json`。
- `test-agent-input-group-policy-continuity.mjs`：缺 `work/agent-runs/20261019-assistant-convergence/parameter-group-chat-live-actual/returned.json`。
- `test-agent-design-delivery-lifecycle.mjs`、`test-agent-goal-decision-abandon.mjs`、`test-agent-run-feed-delivery-view.mjs`：原聚合驱动因缺原生快照明确跳过，未执行。

没有证据表明这些失败由本次排版改动造成；未改它们的断言或预期失败登记。需 Claude 在主仓补齐历史夹具、核对两项基线契约并定向补跑。另需主仓补跑前述四项指定历史夹具测试，以及缺图/解码失败的两项附加冒烟。本次不建议为布局修复新增预期失败登记，既有契约冲突由总端确认后处理。

本 worker 未跑未筛选的整套回归，未跑真实显卡、ComfyUI、OCR/Python、真实网络、付费模型或原生 MOMO 验收。三主题截图已逐张查看；原生桌面手感和真实生成后最终交付仍需主仓/沙箱外验证。

## 改动文件

- 核心：`canvasLayout.ts`、`semanticCanvasLayout.ts`、`semanticSectionPlacement.ts`、`semanticCanvasSections.ts`、`workbenchTools.ts`。
- 原子提交与界面：`boardStore.ts`、`agentRunPresentation.ts`、`canvas.css`、`GroupNode.tsx`。
- 新测试：`scripts/test-agent-p19-layout{,-ui}.mjs`、`scripts/qa/agent-p19-layout.{html,tsx}`。
- 文档：`docs/使用说明/MOMO自主创作-分区与版本.md` 和本目录证据。

未改 Rust、设置数据结构、共享测试政策、预期失败登记或项目指令文件；未安装依赖、启动 MOMO、调用真实模型、操作外部服务、提交或推送。

## 缓存清理状态

递归清理本轮 `work/build-cache/p19-layout/` 的命令在启动前被自动审批审查拒绝，仅返回 `blocked by policy`，没有更具体原因。按约束未换命令、工具或权限模式绕过。

随后仅做只读检查：该目录仍有 4,331 个文件、275,350,227 字节（约 263 MiB），无链接点；未释放这些缓存空间。`node_modules` 仍是原只读链接，入口数量前后均为 27；历史夹具与共享 `integ-cache` 未清理。明细见 [cleanup.json](cleanup.json)。必要证据约 3.3MB，低于 20MB；完整静态报告已压缩并验证解压 SHA256。

## 审查修正：分区成环

本次 `layoutfix` 沿用上述 P19 改动继续修复，没有回退上一轮代码。临时文件与构建输出使用 `work/build-cache/p19-layoutfix/`，端口限定 1900–1919；未提交、推送、安装依赖、改 Rust、改共享测试政策或访问 AppData。汇总见 [cycle-summary.json](cycle-summary.json)。

### 原因与修正

原实现把全部分区原边直接送入拓扑排序，真实历史画布的跨分区回连导致 `visited !== rows.length`，在预览阶段抛出“分区之间的连线成环”。修复先用强连通分量缩合依赖图，按组间最长依赖深度分列；同一分量内按要求原文次序连续排列。优先同列，环内向前跨区连线无法避挡时再使用相邻列，环外的下游排在整个环之后。

实际成员端口和分区中心两种直线仍逐条检查。环内逆原文顺序的回边作为软约束，穿过第三分区也不阻止应用；每条实际原边只计一次，中心/端口同时穿过、穿过多个分区均不重复计数。原边保留，不重连或改写路径。预览和应用结果的 `edgePolicy` 记录“有 N 条回连线无法避开”，真实运行卡片同步展示。计数是直线检查结果，不冒称已经找到全局最优绕线。固定或运行中的成员、原组安全校验、原子提交、撤销及来源复核维持原门槛。

本次续改文件：

- `src/core/agentRuntime/semanticSectionPlacement.ts`：强连通缩合、稳定分列、环内相邻列后备与回连计数。
- `src/core/agentRuntime/semanticCanvasLayout.ts`：采用布局与诊断，生成完整说明。
- `src/modules/agent/agentRunPresentation.ts`：运行卡片展示成环处理及实际回连数量。
- `scripts/test-agent-p19-layout.mjs`：新增成环回归。
- `scripts/qa/agent-p19-layout.tsx`、`scripts/test-agent-p19-layout-ui.mjs`：增加 `--cycle` 模式及真实运行卡片检查。
- `docs/使用说明/MOMO自主创作-分区与版本.md`、本 README 及 `cycle-*` 证据。

原有文件换行符保持不变：核心与使用说明为 CRLF，P19 新测试及验收文件为 LF。没有改回执字段或 `schemaVersion:1`。唯一调整的旧断言调用为保留障碍测试：布局函数现在返回 `{boxes, hasCycles, unavoidableBackLinks}`，因此从 `.boxes` 读取原坐标数组；原先不碰障碍、同列、原文顺序的三项断言全部原样保留，没有放宽标准。新增测试夹具初稿使用“图片”分区名时与各交付行共同的“对应图片”产生语义歧义，已改用明确的“插画”；未改生产归属判断。

### 测试结果

新增四种拓扑（两区互连、三区环、环外下游、审阅回连上游）分别验证 LR/TB、连续两次一致、零套层、内容与边不变；另验证向前跨区线仍避挡、真实回连数量、预览/应用/运行卡片一致和固定成员零写入。修复前 P19 测试为 21 PASS / 10 FAIL，十项全部因成环拒绝；修复后 31 PASS / 0 FAIL，退出 0。原有二十项全部保留。见 [失败复现](cycle-red/summary.json) 与 [通过记录](cycle-unit/summary.json)。三分区环包含两条独立回边时，实际计数为 2，未按中心/端口或穿过的分区数重复计数。

| 测试/命令 | 退出码 | 本次结果 |
| --- | ---: | --- |
| `test-agent-p19-layout.mjs` | 0 | 31 项通过 |
| `test-agent-p19-layout-ui.mjs` | 0 | 原 DAG 前后布局、标题/工具条间距、提示显隐、三主题及 390px 窄窗 |
| `test-agent-p19-layout-ui.mjs --cycle` | 0 | 成环布局及真实运行卡片显示“有 1 条回连线无法避开”；三主题及 390px 窄窗 |
| `test-agent-p18-g2-ui.mjs` | 0 | 原运行卡片、旧版定位、单次撤销、三主题及 360px 窄窗 |
| `test-agent-semantic-canvas-sections.mjs` | 1 | 原成环异常已消失；进行到第 43 行，仍缺下述图片副本，整项未通过 |
| `test-agent-semantic-work-sections.mjs` | 0 | 34/34，原夹具 SHA 与内存内容不变 |
| `test-agent-arrange-precondition.mjs` | 0 | 33/33，网络请求 0 |
| `test-agent-goal-layout-source-scope.mjs` | 0 | 39 项，无额外缺失夹具 |
| `test-agent-semantic-section-requirements.mjs` | 0 | 84 项 |
| `test-agent-derived-sections.mjs` | 0 | 139 项 |
| `test-agent-p18-g2.mjs` | 0 | 40 项 |
| `test-agent-canvas-layout.mjs` | 0 | 原尺寸、固定节点、事务等检查通过 |
| `test-agent-goal-layout-coverage.mjs` | 0 | 20 项 |
| board 家族 | 0 | 6/6，无缓存复用 |
| canvas 相关叶子 | 0 | 9/9，无缓存复用；未运行 79 项聚合 |
| `npx --no-install tsc --noEmit` | 0 | 通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-layoutfix/dist` | 0 | 通过；Vite 阶段 17.35s，保留原分包体积提示 |
| `git diff --check` | 0 | 通过 |

相关回归的逐条命令、实际日志、源码 SHA 和退出码在 [cycle-regression/summary.json](cycle-regression/summary.json)。独立只读复核穷举四分区全部 4096 种有向拓扑并各测 LR/TB，再测 3000 次异尺寸拓扑及 1000 次障碍场景，退出码均为 0；核对非重叠、组间依赖方向、前向中心/端口避挡、实际回连计数、边存储顺序稳定及输入不变，见 [cycle-review/summary.json](cycle-review/summary.json)。这不是对最优紧凑程度的证明。

### 历史图片夹具仍缺失

四项历史测试的 JSON 已齐。`semantic-canvas` 的最后一段还从 `semantic-layout-native-source-before-tools.json` 读取 `fixtureAsset.path`，原值指向 AppData 的 `1793074197095_BirRZJ.png`（资产 `h_vDcWV1eY`，256×192、3865 字节）。本工作区的 8 个复制 JSON 以及 995 张 PNG 均无同源完整图片；未制造替代图片、未改夹具/断言，未读取 AppData。基线与最终日志分别在 [cycle-baseline](cycle-baseline/summary.json) 和 [cycle-history](cycle-history/summary.json)。

复跑使用只读路径映射，将该历史路径转向本工作区 `work/build-cache/agent-native-fixtures/1793074197095_BirRZJ.png`，其它 AppData 读取一律拒绝；当前该本地文件缺失，实际 ENOENT 的 `cause.path` 是 G 盘工作区路径。映射脚本已保存为 [local-fixtures.mjs](cycle-history/local-fixtures.mjs)。需 Claude 将同源图片复制到上述只读夹具目录后，设本任务 G 盘 TEMP/TMP/TMPDIR 与 `MOMO_QA_EVIDENCE`，执行：

```powershell
node --import ./docs/qa/p19/layout/cycle-history/local-fixtures.mjs scripts/test-agent-semantic-canvas-sections.mjs
```

图片缺失前已完成的真实事务、单次撤销/重做、来源校验等断言不能代替整项通过；此项必须补跑。`source-scope` 本次已全项通过，不再缺夹具。

### 界面与范围

已逐张查看 [云白](cycle-ui/light-before-after.png)、[深空蓝](cycle-ui/dark-before-after.png)、[深邃黑](cycle-ui/black-before-after.png) 和 [390px 窄窗口](cycle-ui/light-narrow-before-after.png)。警告在实际 `AgentRunFeed` 的状态说明中显示，窄窗可换行且不横向溢出；三个 UI 入口均为零外部请求、零页面异常，详见各 `cycle-ui*` 汇总。本次不挪动产品控件。

按本次明确约定未跑 `--bundle-check`、未筛选的整套回归或 canvas 的 79 项聚合；聚合包含本任务以外的历史契约与夹具检查，本次已定向覆盖其直接相关叶子。未跑真实显卡、ComfyUI、OCR/Python、网络、付费模型、原生 MOMO，也未启动或重启 MOMO。无新增预期失败登记建议；主仓/沙箱外需补齐图片后完成上述历史测试，原生交互及真实任务仍由主仓按本轮统一安排验收。

### 本次缓存清理

清理前已把必要证据、增量差异 [layoutfix.patch](cycle-checks/layoutfix.patch) 和复核脚本保存到本目录。只读预检确认本轮 `work/build-cache/p19-layoutfix/` 的解析绝对路径在本工作区内，含 1097 个文件、66,711,251 字节（约 63.6 MiB），零链接点，源码/测试/工具无该目录的固定引用，`node_modules` 入口为 27。

随后原生 PowerShell `Remove-Item -LiteralPath ... -Recurse -Force` 在创建进程前被自动审批审查拒绝，理由仅为 `blocked by policy`；没有更具体原因。未换命令、工具或权限绕过，目录和缓存仍保留，释放空间为 0。历史夹具、共享依赖缓存和上一轮缓存均未清理，见 [清理记录](cycle-checks/cleanup.json)。本目录全部新旧必要证据约 5.7 MiB，低于 20MB。
