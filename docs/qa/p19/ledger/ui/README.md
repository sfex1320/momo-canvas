# 画布任务记录界面与生命周期接线

修改 `src/core/stores/boardStore.ts`、`src/modules/shell/Titlebar.tsx`、`src/modules/shell/shell.css`、`src/modules/agent/AgentRunFeed.tsx`，新增 `docs/使用说明/MOMO画布管理-使用说明.md`。

- 所有关闭入口共用未结束任务确认门。未确认返回 `false`，不修改画布、不保存、不整理任务记录。
- 关闭、恢复和彻底删除串行执行，先严格保存画布归属，再调用任务记录迁移端口；保护模式拒绝操作。
- 保存或整理失败会显示错误，并提供原操作重试。已经关闭、恢复或删除的画布可以补做未完成的记录整理。
- 关闭提示说明任务记录会一起收起，恢复画布即可找回。历史卡片用灰字显示记录数；窄窗口按可用宽度收缩历史列数。
- 恢复和删除的异步操作完成前保持忙碌状态，避免界面提前宣称完成。
- 对话引用冷存储中的任务时，仅查询轻量身份索引并显示「该任务所在画布已关闭，恢复画布后可查看」；恢复后原任务卡继续显示。

## 验证

`node scripts/test-board-agent-cold-storage-ui.mjs`：退出码 **0**，10/10 项通过。运行目录与临时目录均位于本工作区 `work/build-cache/p19-ledger/ui/`，端口 1960，真实外部请求和模型调用为 0。

测试抽取真实画布生命周期方法，验证未确认零修改、保存先于迁移、最后一张画布关闭、两种失败重试、恢复重试、删除保护、保护模式和并发串行。浏览器测试使用真实 `BoardTabs`、`BoardHistoryPop`、`AgentRunFeed`、`RunMessage` 组件以及真实任务展示推导，隔离任务迁移、保存介质和运行端口，验证取消/确认/恢复、灰字统计、失败重试，以及冷任务提示恢复为原标题和摘要的任务卡；索引变化和恢复未额外触发 Feed 的加载端口。不是原生 Tauri GUI 验收，也不代替实际冷存储内容测试；完整 Store 联合测试见相邻 `board-integration/`。

界面截图为云白、深空蓝、深邃黑各一份关闭提示和历史面板，另有 390×760 窄窗口各一份，以及恢复后的原任务卡，共 9 张。1280px 和 390px 历史弹层横向溢出均为 0；浏览器错误为 0。人工查看了云白关闭提示、云白历史、黑色窄窗口关闭、历史冷任务提示和恢复任务卡图，文字完整、按钮未超出视口。详细结果见 `results.json`。

初次测试夹具的虚拟模块未进行 TSX 转译，Vite 报解析错误；修正为显式转译后重跑通过，未调整产品断言。

## 既有测试适配

`scripts/qa/ui-fixes.tsx` 先完成画布初始化，再种入原有样本；恢复与删除回调等待新的 Promise 接口。`scripts/qa/ui-fixes.mjs` 在原有每次确认删除后等待确认框关闭，才检查数量；打开画布保护调用也等待结束。原来的数量、打开画布保护、恢复期间排除项和页码断言均未删除或放宽。这些调整的原因是画布操作现在必须真实等待严格保存与任务记录整理。

新增冷索引 hook 后，两项采用手写 React hook 的既有测试意外进入了真实 zustand hook。它们的隔离目标是原任务卡路由，因此在原虚拟模块表里增加轻量 `boardLedger` 边界：模块级稳定的空 `counts` / `runBoards`，使用既有 `q` 状态模式实现 selector 和 `getState`。不修改 React、生产接口或业务断言。

- `scripts/test-agent-persistent-conversation-continue.mjs`：定向复跑退出码 **0**，20/20 项通过；原继续、预算、时限、取消和来源守卫断言全部保留。结果在 `persistent-conversation-continue/green.json`。
- `scripts/test-agent-conversation-ui.mjs`：增加相同冷索引边界及解析别名。该脚本的完整组件图还链接了真实画布模块的声明，因此补充两项无操作注册端口，以及一旦被调用就报错的关闭/迁移端口；本专项不能启动画布迁移。定向复跑退出码 **1**，7 项通过，1 项为基线已有失败：「持久任务关键问题仅首题选项partial作答，唯一主输入与原stop保留」仍断言不应有「继续任务」按钮，实际存在该按钮。保留原错误与原断言，没有把预期失败改为通过。原 `useCallback` / hook 边界错误已消失。结果在 `conversation-ui/result.json`。

两项都以 `MOMO_QA_EVIDENCE` 对应本轮目录，兼容脚本的既有输出环境变量指向同一路径；零真实网络、模型和原生应用调用。未修改预期失败或排除登记。

另外两份直接执行真实 Feed 的手写 React 端口测试，也按相同边界补充了 `boardLedger.useAgentRunArchives`：稳定空 `counts` / `runBoards`、selector、`getState`，沿用原 `q` 宿主；每份只增加一个虚拟模块条目，未修改任何原断言。

- `scripts/test-agent-feed-codex-recovery.mjs`：退出码 **0**，保留原未知调用阻止继续、成功任务隐藏恢复入口及状态刷新检查。
- `scripts/test-agent-feed-stop-during-continue.mjs`：退出码 **0**，保留原继续期间允许停止、停止期间重复点击只调用一次及完成后解除禁用检查。

这两项的简短结果在 `feed-regressions/results.json`，不额外保存打包中间文件；真实冷任务提示仍由前述联合 UI 专项验证。
