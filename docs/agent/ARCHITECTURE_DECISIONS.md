# V2 架构决策

## 2026-10-18：保全与一次兼容验证

V2原文为主规范，进度/矩阵继续复用原 `docs/implementation-progress.md` 与 `docs/testing/acceptance-report.md`。接管证据 `work/agent-runs/20261018-v2-open-source/takeover.json`，926份源码/配置快照和Git二进制差异，保留主分支与全部用户修改。历史Runtime不是因为自研就删除。

| 分类 | 当前路径/调用 | 处理 |
|---|---|---|
| KEEP | agentRuntime/runtime.ts → scheduler.ts → bridge.ts → canvasTask/runner.ts → runner.ts | 既有DAG、锁、预算、原图库/节点与受控恢复保留；当前仍为唯一生产Runtime |
| KEEP | agentRuntime/store.ts、persist.ts、boardStore、assetStore | 保留原持久化/备份/撤销/归属，不创建第二数据库或图库 |
| FIX | staticTextAdoption.ts 与 AgentStaticTextControls | 接续中断前功能，受控9项通过；类型问题已修正；真实Momo采用尚待执行 |
| REUSE | Deep Agents JS / LangGraph | Kimi隔离spike：browser导入、同一受控工具、检查点/interrupt与打包；候选不在生产运行，结果后锁定取舍 |
| REUSE | AG-UI | GLM隔离实现纯事件适配；官方schema核对后接入现有store/UI，不替换UI，不另起Runtime |
| BUILD | Momo受控Canvas Bridge/生成/资产映射 | 复用原执行API，补统一只读能力及事件契约，外部收费任务继续由原attempt/provider ID管理 |
| BLOCKED | 新的新能源汽车广告真实模型验收 | 原120次生成窗口已满，V2未授权提高上限；保留既有真实后端证据，继续无生成工程，不将旧作品当本次结果 |
| FIX/UNVERIFIED | T20/T22、Style/Prop/Scene、真实Codex provider恢复 | 原失败/缺原凭证/未验证保持，不能因框架接入改成PASS |

已核对的官方来源：[Deep Agents JS](https://github.com/langchain-ai/deepagentsjs)、[browser/checkpointer文档](https://github.com/langchain-ai/deepagentsjs/blob/main/libs/deepagents/README.md)、[AG-UI](https://github.com/ag-ui-protocol/ag-ui)。包的精确版本、依赖、许可和实际兼容结果由隔离锁文件/测试证据确定；spike前不强行迁移或叠加生产Harness。

开发协作使用现有CLI/ACP，不做第二个产品Harness。Kimi继承真实 `kimi-code/k3`，官方ACP将**本会话**设auto/thinking low；GLM使用现有ZCode账户、yolo及静音环境，不改全局账户/模型。两路各900秒观察上限，进程、工作树、session与结果独立；最终仍由Codex验收。

## 2026-10-18：单一生产Runtime锁定与实际薄适配

结论：继续保留现有生产Runtime；复用AG-UI作为薄观察协议。Deep Agents仅保留隔离spike，不叠加到生产，更不同时装Mastra或另写新循环。不是仅靠历史印象选择：锁定 `deepagents@1.15.1`、LangGraph1.5.1等官方依赖，Node/确定性模型+fake-indexeddb的interrupt/新实例原checkpoint/工具只执行一次测试通过；这不是真实LLM或Tauri磁盘恢复。Kimi900秒任务超时已保存原session与源码；Codex完成浏览器构建，原spike及仅导出createDeepAgent的最小入口均报8项Node内置模块无法解析（node:crypto、node:fs/promises、node:path、util、path）。证据 `work/agent-runs/20261018-v2-open-source/kimi/minimal-browser-result.json`、`root-build.log`。不以external或空shim掩盖问题。引入Node宿主/第二检查点库会扩大本轮迁移范围，当前已验证的节点、资产、费用、原任务恢复机制继续KEEP。此结论限于锁定版本/当前构建条件，后续版本变化可再做一次有界验证。

AG-UI适配使用官方 `@ag-ui/core@1.0.3` / Zod4.6.7独立锁文件做schema检查；生产不增加其运行期依赖。GLM候选经Codex修正跨revision只快照重置、任务/调用边界、目标/错误隐私，以及观察端异常不得传播至原持久store。`events.ts`只订阅原useAgentRuns，不生成、不另存运行状态。`AgentRunCheckpoint`复用原RunCard呈现检查点。实际Momo原静态scope恢复产生6条真实状态事件，并对全部41个真实run的快照做官方schema验证；0新模型、0新attempt、原资产与其他任务保持。证据 `agui-actual/result.json`；38条受控生命周期事件、5项事件宿主检查另列，不能替代生成E2E。

长任务只读投影保留原ID、依赖、输出版本和checkpoint引用；旧数据没有远端thread/幂等键/输入资产或真实费用时明确null与missing_fields，不补造凭证。Codex另修正“历史attempt借用task当前资产”的候选问题，每个attempt只返回其原assetIds。该投影并不代表缺失字段已通过迁移补齐，外部未知任务仍按原恢复规则核对。
