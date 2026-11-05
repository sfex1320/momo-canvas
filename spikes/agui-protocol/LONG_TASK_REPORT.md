# V2 长任务契约只读投影报告（2026-10-18）

- 新增 `agentLongTaskRecords(run)`（`src/core/agentRuntime/longTaskRecords.ts`，121 行，纯函数、仅 import type、不落盘）；测试 `scripts/test-agent-long-records.mjs` **26/26 PASS**（`node scripts/test-agent-long-records.mjs`，Node strip types，0 模型、无新依赖）。
- 记录粒度：每个已提交（非 blocked）attempt 一条记录；无已提交 attempt 的任务出一条 task 占位记录。字段全按 §4 契约名输出。
- 真实来源：thread_id＝run.id 且 `thread_source:"momo-run"`（非 provider thread）；step_id＝task.id；node_ids＝[task.nodeId]；dependency_ids＝task.dependsOn 副本；checkpoint_ref＝`run.id@revision`（指回 agent-runtime.json，无第二持久化）；provider_task_id 仅 attempt.providerJob.id（现仅 Comfy）原值透出；cost_observed 仅 attempt.actualCost（estimatedCost 禁用）；output_asset_ids＝task.outputAssetIds 副本；error_code 仅派生值（attempt_failed/task_failed），错误原文不出投影。
- 缺失即 null 并列 `missing_fields`（固定顺序）：project_id（仅 directorBinding.projectId）、idempotency_key（无凭证恒 null）、input_asset_ids（无逐任务输入资产账本，不从文本猜）、retry_count（无计数账本，attempts.length-1 不冒充）、cost_observed、provider_task_id、tool_call_id（仅占位记录）。
- 状态：attempt submitted/done/failed→running/succeeded/failed；**unknown→"unknown"（Momo 扩展，不冒充成功/失败）**；占位记录用 task.status 原值。blocked 不产生 tool call。
- 边界：>32 任务或 >512 已提交调用抛中文错误；deepFreeze 验证输入不可变，输出数组与输入零共享（追加修改互不影响）；投毒验证错误文本/raw/request/正文/host/keys 不出投影。
- 未验证（如实）：原生 GUI、真实 provider 提交回读、与根端账本消费方的联调；tsc 全量未跑（快照预存 69 错误与本文件无关，投影仅类型 import，与上一轮 aguiAdapter 同构造）。
