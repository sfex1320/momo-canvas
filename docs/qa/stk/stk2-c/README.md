# stk2-c 画布与侧栏两卡片布局

基线：`3249df4e`。只修改本任务的布局、画布控件、落点、关联测试和使用说明。不改助手内部设计、Rust 或全局配置，不调用真实模型，不提交、不推送。

## 实施与验收计划

- [x] 共享 Workspace 形成两张卡片，助手加载占位同宽，画布不足约 560px 时恢复覆盖。
- [x] 删除旧侧栏避让、偏移与通知；控件以画布卡片定位。
- [x] 添加坞保持原底距，依次使用完整、图标、紧凑视图条、横向滚动；小地图相交时上移。
- [x] 统一手动、粘贴和助手落点，创作助手与生成记录互斥。
- [x] 同步使用说明及测试，串行验证、类型检查、构建，最后一次 bundle-check。
- [x] 审查实际 diff 和三主题、窄窗截图，记录断言变化、退出码及未验证范围。

## 合并时替换 AGENTS.md 的建议规则

画布始终以留边、圆角卡片显示；创作助手或生成记录与画布并排显示，二者互斥。底部添加坞固定原底距，优先在画布卡片内居中；空间不足时依次隐藏名称、压缩左下视图条，再贴其右侧横向滚动，始终保持同一行。小地图与添加坞水平冲突时向上让位，生成栏及运行状态均以画布卡片为边界。侧栏挤压后画布可用宽度不足约 560px 时，侧栏恢复覆盖显示。

本任务未修改 AGENTS.md。

## 验收记录

实施前实测：生成记录已打开时调用 `setAgentOpen(true)`，`galleryOpen` 仍为 true；互斥回归断言按预期失败（退出码 1）。原有节点落点算法在传入正确边界时可计算中心，本轮需修正调用方重复扣侧栏及固定窗口落点。


## 实际改动

- 外壳和卡片：`src/App.tsx`、新增 `src/ui/Workspace.tsx`、`src/modules/canvas/canvas.css`、`src/modules/agent/agent.css`、`src/modules/shell/shell.css`。画布始终保留 8px 外侧留边、16px 圆角和 1px 边框，双卡间隙 8px。Workspace 只观察直属卡片替换及尺寸，判断并排后的宽度，不监听画布内容。
- 画布控件：`src/modules/canvas/SmartCanvas.tsx`、`RunChips.tsx`、`SysMonitor.tsx`。删除旧侧栏宽度避让、dockShift、上抬一行、30 帧面板重查和通知依赖。添加坞密度为 full/icons/compact/scroll，底距固定 18px；缩放收进向上弹出的按钮，保持撤销、重做与运行入口。小地图按实际水平相交上移，监控及运行栏以画布为边界。
- 侧栏装卸：`src/modules/agent/AgentPanel.tsx`、`src/modules/shell/GalleryDock.tsx`；删除无其他用途的 `src/ui/panelLayout.ts`。首次加载助手的占位在 agent.css 尚未加载时也有同宽基础样式，实际面板挂载不再缩一次画布。
- 互斥：`src/core/stores/uiStore.ts` 的两种公开打开操作，以及从运行状态打开助手的路径，都会关闭另一种侧栏；关闭操作不会偷偷重开另一栏。
- 落点：`src/core/nodePlacement.ts`、`src/core/agentEngine.ts`、`src/core/capability/builtin.ts`。手动添加、粘贴、助手按钮和能力入口都使用实际画布矩形；助手入口读取当前显示的缩放和平移，去掉重复扣侧栏及固定左缘/标题高度的计算。builtin 只引入纯位置工具，未引入 agentEngine 或修改 capability/index.ts。
- 测试/夹具：`scripts/qa/planar-ui.mjs`、`scripts/test-p19-narrow.mjs`、`scripts/test-run-chips-runtime.mjs`、`scripts/qa/node-placement.mjs`、`scripts/qa/ux-audit.tsx`、`scripts/qa/run-chips.tsx`、`scripts/test-node-placement.mjs`、新增 `scripts/test-workspace-state.mjs`。
- 使用说明：`docs/使用说明/MOMO启动与面板加载.md`，说明卡片、互斥、紧凑、横向滚动及窄窗覆盖。

原有文件保持工作树原有 CRLF。未修改 AGENTS.md、Rust、依赖、设置结构、两个禁止修改的回归策略文件；未新增源码异步入口，`test-run-task-coverage.mjs` 通过，无需增加异步登记。

## 断言调整与理由

1. planar-ui 原来的“发生水平交叠就抬高底距”公式改为底距恒等 18px、所有入口只有一行、视图条不相交；完整/图标态要求中心偏差 ≤1px，贴边态要求先紧凑视图条，再位于其右侧。保留逐项滚入、真实命中及名称/悬停提示检查，没有用可见数量变少代替入口可用。
2. 小地图原来仅要求“不比 U2 基线更差”，现在直接要求零交叠、水平相交时在添加坞上方，并对小地图、监控、生成栏做完整卡片包含断言。卡片禁止 transform/filter/backdrop-filter/contain/container-type/z-index/isolation 的计算样式也逐项核对。
3. 原双面板同时覆盖改为通过真实 setter 按顺序打开两种侧栏，必须只剩后打开的一张。1920/1440/1100 必须并排，800 时显式验证覆盖回退；只有该明确回退允许覆盖右侧入口，卡片内部的边界、固定行、无控件交叠等检查仍保留。
4. 视图条原来相对窗口 left=14、bottom=16，改为相对卡片内边框计算；外接矩形多出的 1px 是真实边框，没有放宽几何标准。SysMonitor 同理改为 canvas.right − borderRight − 16。
5. P19 原延迟挂载避让改为挂起首次助手模块 40 帧，要求有非零宽占位、实际面板同宽、画布前后矩形完全相等；仍保留窄窗标题栏、输入高度和三主题检查。
6. node-placement 原窗口/扣面板中心改为实际 React Flow 矩形中心；保留实测间距、自动接线、撤销重做及切板后的视图检查。新增真实剪贴板事件，检查粘贴落点的当前视图换算。纯单测还直接提取真实 canvasCenterPos/agentCanvasPos，覆盖并排/覆盖及非零原点、当前缩放，执行边界不参与测试。
7. 共享夹具加入 Workspace；ux-audit 已手动装载隔离画布，因此把它的 init 固定为已完成，与同夹具已有 Director/RunLog 初始化处理一致。首轮 185/186 的唯一失败已追到 AgentRunFeed.loadAgentRuns → readAgentLedgerBoards → boardStore.init：首次开助手从空存储重新初始化，抹去刚放的小地图节点。修正夹具后仍要求真实小地图存在；完整矩阵 186/186。
8. 保留原来的下拉层级/选项/关闭、编辑入口与性能断言；新增紧凑缩放弹层的放大、缩小、百分比同步、Esc 与适应关闭，以及侧栏打开后的 fitView 完整包含节点。平移和节点拖动时测量计数 531→531，新增次数为 0。

## 前后实测

实施前已用真实 uiStore 复现：打开生成记录再打开助手，两者仍同时为 true；“打开助手必须收起生成记录”断言退出 1。实施后真实状态单测 5/5，浏览器矩阵按两种顺序打开均只剩后一栏。

布局问题的实施前坐标采用本任务 Claude 已核对值：1920 宽开助手后，小地图 x1702–1904，超过可见右缘 1520。实施后本轮浏览器实测：画布 x8–1504，小地图 x1285–1487，监控右缘 1487；全部位于卡片内。未把任务提供的“前”值冒充本轮重新实测。

| 窗口/助手 | 画布宽 | 节点栏 | 视图条 | 节点栏宽 | 卡片内底距 |
| --- | ---: | --- | --- | ---: | ---: |
| 1920 / 关 | 1904 | 完整 | 完整 | 1125 | 18 |
| 1920 / 开 | 1496 | 图标居中 | 完整 | 677 | 18 |
| 1440 / 关 | 1424 | 图标贴边 | 紧凑 | 677 | 18 |
| 1440 / 开 | 1016 | 图标贴边 | 紧凑 | 677 | 18 |
| 1100 / 关 | 1084 | 图标贴边 | 紧凑 | 677 | 18 |
| 1100 / 开 | 676 | 横向滚动 | 紧凑 | 453 | 18 |
| 800 / 开 | 784（覆盖回退） | 横向滚动 | 紧凑 | 561 | 18 |

三主题×1920/1440/1100×助手开关 18 张，加 800 覆盖 1 张；另保留 P19 的 4 张和运行栏的 4 张，共 27 张，见 screenshots/。本轮已逐张检查三种主题的代表性并排截图及窄窗截图。

## 测试命令与退出码

所有驱动使用 --normal，端口为 3100–3119；同一时间只有一个测试/预检驱动。功能测试显式限制为 jobs=1、browserJobs=1；最后静态预检 jobs=4、browserJobs=1，不执行这些测试本身。每个浏览器脚本均等待 browser.close/server.close，前一进程退出后再开下一项；首批 11 个驱动子进程 PID 已逐一核验不存活。构建、缓存、浏览器配置及临时文件全部在当前工作区的 G 盘。

| 项目 | 结果/退出码 |
| --- | --- |
| node scripts/run-p13-integ.mjs --normal --skip-build --no-cache test-workspace-state.mjs test-node-placement.mjs test-run-task-coverage.mjs test-p19-narrow.mjs | 自动带出的 7 项冒烟合计 11 项：9 通过、2 缺历史夹具失败；驱动退出 1。各叶子退出码见 summary.json。 |
| 同一驱动 createPlan/runPlan API，限定 test-node-placement / test-workspace-state / test-capability-meta，--normal --skip-build --no-cache | 3/3，均退出 0；最终节点落点单测 14/14、侧栏状态 5/5。 |
| MOMO_QA_SELF_SERVE=1 node scripts/qa/planar-ui.mjs | 最终 186/186，退出 0，页面错误 0。 |
| node scripts/qa/node-placement.mjs | 12/12，退出 0，页面错误 0。 |
| test-p19-narrow.mjs（首批驱动内） | 17/17，退出 0。 |
| test-run-chips-runtime.mjs（首批驱动自动冒烟） | 退出 0，原有导航、通知、更新隔离及本轮卡片边界断言均通过。 |
| node node_modules/typescript/bin/tsc --noEmit | 退出 0。 |
| npm run build -- --configLoader runner --outDir work/build-cache/stk2-c/dist | 退出 0，包含最终新一次 tsc；Vite 仅保留大 chunk 提示。 |
| node scripts/run-p13-integ.mjs --normal --bundle-check | 本轮仅调用一次：596 可链接（其中 97 部分覆盖）、3 失败、193 无法静态还原；退出 1，耗时 854334ms。 |

## 主仓补跑与合并注意

- test-p13-integration-runtime.mjs 缺 work/build-cache/parts-fixtures/real-20261106/job.fixture.json，实际 ENOENT、退出 1。
- test-vector-parts-vision-runtime.mjs 缺 work/build-cache/parts-fixtures/autumn-poster-screenshot.png，源图无法解码，界面等待超时、退出 1。没有伪造、下载或用其他图片替代。
- 请 Claude 在主仓补跑这两项及本批合并后的统一回归；本工作区没有运行整套功能回归、显卡/ComfyUI/OCR/真实网络或付费模型，也没有启动/强杀/重启 MOMO。
- B 合并时保留卡片外壳的 position:relative、flex:none、四边圆角和无覆盖大阴影；--agent-w 应放在 Workspace 或其祖先可继承的范围，让首次加载占位与实际面板共同读取。未改 B 负责的助手内部布局和宽度手柄。
- 没有做可选的视口 x 平移；React Flow 的真实容器尺寸已驱动 fitView，相关断言通过。画布宽度没有过渡动画。
- 当前缓存保留在 work/build-cache/stk2-c 供 Claude 核对；没有额外项目副本、依赖安装或 worktree。证据复制到本目录，不把浏览器缓存或构建产物放入证据目录。合并验收后可统一清理本 worker 缓存。


## 最后静态预检的三个未解决项

预检完整结束，退出码 1；不是整套功能回归，也未将未覆盖入口计作通过。完整精简报告在 bundle-check-results.json，原始报告仍在 work/build-cache/stk2-c/final-precheck/evidence/bundle-check/summary.json。

- test-agent-derived-runner.mjs：测试的 port:../utils 只导出 isTauri，src/core/services/assetFiles.ts:8 实际还需要 dataUrlToBytes，链接失败。
- test-agent-paid-edits-chain.mjs：测试的 browser-port:settings 缺 useSettings，src/core/proxyCore.ts:2 链接失败。
- test-agent-paid-edits.mjs：测试的 offline:settings 缺 useSettings，同样在 src/core/proxyCore.ts:2 链接失败。

这些测试、assetFiles.ts、proxyCore.ts 和相关图片读取/付费编辑模块在本任务中均无 diff；本轮没有修改不相关的执行边界桩，也没有放宽断言。请 Claude 在主仓按真实只读函数/执行边界的分工补齐这三个桩后定向重验。未另起第二轮 --bundle-check。
