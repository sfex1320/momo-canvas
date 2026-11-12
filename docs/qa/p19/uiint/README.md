# P19-uiint：助手界面收尾

本次仅在 `G:/Project/momo-wt/p19-uiint` 修改，不提交或推送；缓存、临时目录和构建产物使用本工作区 `work/build-cache/p19-uiint`，浏览器只监听 2120–2139。未修改 Rust、排版核心、回执结构、共享预期失败登记或依赖。

## 行为与实现

- 画布监听本会话出现的 `canvas.arrange` 应用意图及其成功结果；回执中的分区组在 ReactFlow 同步、测量完成且连续两帧稳定后，调用一次 `fitView`（`padding: .15`、`maxZoom: 1`、`duration: 250`）。未应用、预览、空分区、错误画布或历史完成记录不触发。切换画布、等待中移动视图或分区被删除时不抢占用户视图；ReactFlow 报告的程序性视图变化不会误判为手动操作。
- 测量尚未完成时监听画布与 ReactFlow 的变化，不逐帧空转，也没有固定等待帧数上限。画布始终监听，与助手面板是否打开无关；任务存储通过轻量更新桥发布快照，避免为此将完整 Agent Runtime 提前并入主包。
- 成果区说明自动对准和保留当前位置的条件；旧上下文超限消息及旧气泡改成指定的继续说明。整理后仍超限的新原因完整保留。

## 真实浏览器组件验证

离线夹具使用真实分区排版事务、`GroupNode`、节点壳、画布和任务 Store、ReactFlow 及任务卡，不加载用户工程或模型。桌面画布 1080×900：初始视口 `(0, 0, 0.4)`，排版后为 `(116, 84, 1)`，三个分区全部落在可视范围；重复发布同一记录前后动画次数均为 1。启用仅渲染可见元素、把视口先移到 `(-10000, -10000, 0.4)` 后仍能自动对准。非当前画布时动画次数为 0；真实滚轮缩放后的视口在排版前后保持一致；程序设置视图后仍会按预期对准。390px 窄窗无横向溢出。汇总和坐标见 [浏览器结果](final-browser/summary.json)。

截图：[云白](final-browser/auto-fit-light.png)、[深空蓝](final-browser/auto-fit-dark.png)、[深邃黑](final-browser/auto-fit-black.png)、[390px 窄窗口](final-browser/auto-fit-narrow.png)。这些 PNG 和 JSON 按项目 `.gitignore` 默认忽略；主仓如需纳入 Git，需显式带入。

截图审阅发现初版提示占据成果网格半列；新增宽度和字号断言先失败，调整后提示横跨 273px 成果区、11px，并核对使用主题 `--text-3`。不移动既有按钮。

## 检查结果

| 检查 | 退出码 | 范围 |
| --- | ---: | --- |
| `node scripts/test-agent-p19-uiint.mjs` | 0 | 10 组：单次、历史不重放、当前画布、切走后切回、移动视图、无效结果、等待测量、轻量更新桥 |
| `node scripts/test-agent-p19-uiint-browser.mjs` | 0 | 真实 ReactFlow、真实滚轮、屏外分区、三主题与窄窗口；无浏览器异常或外部请求 |
| `node scripts/test-agent-user-status.mjs` | 0 | 68 项，含旧文案、旧气泡和整理后仍超限的新原因 |
| `node scripts/test-agent-p19-design-ui.mjs` | 0 | 10 组助手界面行为及三主题/窄窗 |
| `node scripts/test-agent-p19-layout-ui.mjs` | 0 | 分区组件、标题和工具条间距及三主题/窄窗 |
| `node scripts/test-agent-p18-g2-ui.mjs` | 0 | 旧版定位、三主题/窄窗及一次撤销 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 495 通过、0 失败、181 未覆盖、82 部分覆盖，约 444.6 秒；见 [汇总](final-bundle/bundle-check/summary.json) |
| `npx --no-install tsc --noEmit` | 0 | 最终产品源码类型检查 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-uiint/dist` | 0 | 最终构建；既有大 chunk 提示保留 |
| `git diff --check` | 0 | 已跟踪文件空白检查 |

直接在画布静态引用完整任务 Store 的初版主包为 2341.60 kB；改为轻量桥后最终主包为 1818.14 kB（Vite 构建输出，非启动耗时）。这是本次实现方案的对照，不声称与其他工作区的基线构建完全可比。

唯一修改的既有断言原先禁止承诺“先整理”，因为旧 Runtime 当时没有该能力；本轮 Runtime 已支持分级整理，替换为旧原因和旧气泡的精确目标文案，并新增新原因原文完整保留断言，未降低原有其他检查。针对新规则、半列提示、测量等待，以及程序性视图移动被误判的红测均先失败再修复。

初次新浏览器夹具等待节点超时，原因是任务加载会初始化画布并覆盖过早注入的夹具；把夹具注入移到初始化之后，真实组件测试通过。首次 bundle 命令因驱动把 `MOMO_QA_PORT`（不是 `MOMO_QA_PORT_START`）当作起点而在监听前退出 1；补设 2120 后预检可运行。实现仍在调整期间的旧预检退出 0（495 链接通过、181 未覆盖、82 部分覆盖）；为控制证据总量，旧的 8.45 MB 详细汇总已移除，最终详细汇总保留。最终预检针对最终代码执行；预检不是业务回归。

## 改动文件

- 产品：`src/core/agentRuntime/agentUserStatus.ts`、`src/core/agentRuntime/store.ts`、`src/core/agentRuntime/agentRunUpdates.ts`、`src/modules/canvas/agentArrangeAutoFit.ts`、`src/modules/canvas/useAgentArrangeAutoFit.ts`、`src/modules/canvas/SmartCanvas.tsx`、`src/modules/agent/AgentRunFeed.tsx`、`src/modules/agent/autonomous.css`。
- 测试：`scripts/test-agent-user-status.mjs`、`scripts/test-agent-p19-uiint.mjs`、`scripts/test-agent-p19-uiint-browser.mjs`、`scripts/qa/agent-p19-uiint.html`、`scripts/qa/agent-p19-uiint.tsx`。
- 使用说明：`docs/使用说明/MOMO创作助手-使用说明.md`、`docs/使用说明/MOMO自主创作-分区与版本.md`；验收证据在本目录。

没有运行整套回归、真实显卡、ComfyUI、OCR/Python、真实网络、付费模型或原生 MOMO，也没有启动或重启 MOMO。需 Claude 在主仓按本轮统一安排补跑整套回归，并在桌面版使用真实任务检查自动对准、手动拖动/缩放后的保留视图以及旧任务继续行为。无需新增或修改预期失败登记。



## 缓存清理

预检确认本轮缓存根目录为工作区内的 work/build-cache/p19-uiint，拟清理的 25 个项目合计 143,960,583 字节，解析路径均在该目录内，未发现链接点；被测试脚本引用的 rowser 目录不列入清理。PowerShell 原生删除在创建进程前被自动审批拒绝，给出的原因是 locked by policy。没有换命令或工具绕过；本轮缓存仍保留，释放空间为 0。早先为控制 20MB 证据上限，已成功删除本轮旧版预检明细 8,447,548 字节；最终预检明细、截图和测试证据均保留。
