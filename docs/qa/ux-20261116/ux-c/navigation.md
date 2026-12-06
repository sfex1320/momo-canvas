# 运行导航修复

## 根因与复现

实际调用链为 `RunChips` / 完成 toast「查看」→ `uiStore.navigateRun` → `SmartCanvas.runNavigation` → 选择节点、`fitView` → `task.reopen()`。`runner.ts` 的 `llmTextTransform` 给画布提示词工具登记了正确的 `nodeId/boardId`，却同时错误登记 `reopen:()=>setAgentOpen(true)`，因此聚焦动画后会打开助手；不是节点选择触发助手，也不是缺少画布归属。另一个独立副作用是 `navigateRun` 节点分支强制设置 `genPanelSuppressed:false`。

修复前真实 React/SmartCanvas/任务账本测试复现：点击节点任务后状态为 `{agent:true,reopens:1,suppressed:false}`，应为 `{agent:false,reopens:0,suppressed:true}`。红测退出 1。实际登记表达式的 AST 提取测试对 HEAD 运行也因存在 `reopen` 退出 1。

## 按文件改动

- `src/core/runner.ts`：只删除 `llmTextTransform` 登记的助手重开回调。这是白名单外的一行必要修复：错误回调来源正是该登记点，避免只在出口压制。
- `src/core/stores/uiStore.ts`：节点导航只写导航请求，保留已有的生成栏抑制状态和两个侧栏开合状态。
- `src/modules/canvas/SmartCanvas.tsx`：仅运行导航 effect 末尾不再执行任意全局回调；节点的显式二级编辑器映射保留，无节点全局任务仍通过 uiStore 执行回调。已遍历全仓回调：批量放大是无节点全局任务，原有聚焦回调不受影响；助手自身无节点全局任务仍正常打开助手。
- `scripts/test-workspace-state.mjs`：实际提示词登记表达式测试；带节点的全局/Agent 任务在助手关闭、助手打开、记录打开三种状态下均保留状态。
- `scripts/test-run-chips-runtime.mjs`：真实运行条、toast 查看、跨画布、已开助手/生成记录、遗留助手回调，以及无节点助手任务回归。

## 验证

所有进程 TEMP/TMP/TMPDIR 位于本工作区 `work/build-cache/ux-c/`。未调用真实模型或付费服务。

| 命令 | 结果 | 退出码 |
| --- | --- | --- |
| `node scripts/test-workspace-state.mjs`（修复前） | 侧栏状态红测，生成栏被改为显示 | 1 |
| `MOMO_QA_SOURCE_REF=HEAD node scripts/test-workspace-state.mjs` | 源头登记红测，发现错误助手回调 | 1 |
| `node scripts/test-workspace-state.mjs`（最终） | 9 项通过 | 0 |
| `node scripts/test-run-chips-runtime.mjs`（修复前） | 真实复现助手被错误打开 | 1 |
| `MOMO_QA_PORT=1741 node scripts/test-run-chips-runtime.mjs`（最终） | 导航、通知、进度、本地提取及布局回归通过；无页面错误 | 0 |
| `node scripts/test-onboarding-errors.mjs` | 4 项通过 | 0 |
| `git diff --check` | 通过 | 0 |

状态测试结果为 `navigation-state/summary.json`；真实浏览器完整结果与三主题运行条截图为 `navigation-runtime/runtime-results.json` 和同目录 PNG。修复前失败截图与文本为 `navigation-browser/run-chips-failure.png`、`run-chips-failure.txt`。布局主任务的完整三主题证据与 tsc/生产构建由主协调统一汇总。

本轮未改变旧画布/旧节点数据；旧的带节点助手回调也不会再执行。保留原有显式编辑器重开行为。没有引入新的生产异步入口或运行标记，覆盖清单计数不变。
