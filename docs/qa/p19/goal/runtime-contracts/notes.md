# P19-goal：Runtime 契约收尾

基线为 `948e1d76`。只修改三份指定测试及 `src/core/agentRuntime/runtime.ts`，未提交。family、bundle、类型和构建检查由主协调统一执行。全程没有模型、网络、AppData、真实桌面或付费调用；界面无变化，修复位于既有返工入口的首写前保护。

所有进程的 `TEMP/TMP/TMPDIR` 显式指向 `G:/Project/momo-wt/p19-goal/work/build-cache/p19-goal/runtime-contracts`；`MOMO_QA_EVIDENCE` 为本目录绝对路径。三份指定测试分别分配端口 1921、1922、1923（均为离线测试，未启动应用）。未安装依赖、未改其他项目、Rust、UI、回归策略或其他 worker 所属源码。

## 契约判断与历史证据

通过 `git log -1 -p -S <文字> -- <文件>` 和当前调用点核对，以下三项协议均可追溯到检查点 `3292f9e8`（2026-11-01）；该检查点一次性纳入大量代码，不据此推断测试与实现的精确先后。

| 测试 | 基线失败 | 判断及本轮调整 |
| --- | --- | --- |
| `test-agent-creative-scope.mjs` | 要求整个 prompt 等于原目标，拒绝原文之后的模型规划段 | `plan.ts:composeAgentGoalPrompt` 明确要求保留原目标，并以独立段保留模型已有正文。只修测试：按原文长度逐字核验完整原文段（包括首尾空格和内部换行），再核验唯一后缀为明确分隔符及完整规划正文；实际落图亦核验。补答在原目标后独立成段。12000 字同稿/合并边界可用，合并超限整体拒绝且不落图、不改原回包。没有把断言改成 includes。 |
| `test-agent-content-persistence.mjs` | 普通返工试图清掉已经明确冻结的 repair 范围，被原安全合同拒绝 | `runtime.ts:reworkAgentTask` 的原注释、`textRepairSources.ts` 和既有 `test-agent-rework-scope-preservation.mjs` 都要求显式范围不能被普通返工清空。保留该强保护，改为零回调/零节点写入/账本不变的拒绝断言；另建无 repair 的正常任务验证两次连续返工可以改自产物并保留历史。新增用户手改、用户清空当前正文、手改下游稿的零写拒绝，发现并修复一处产品问题。 |
| `test-agent-nested-group-inputs.mjs` | 把任意内部 layerGroup=true 都视为非法 | `canvasTask/groupTraversal.ts:isAgentMemberGroup` 与 `agentGroupMemberMode` 明确支持普通容器和版本化图层成员传值。只修测试：合法图层组必须冻结 layer-members-v1，模式变化必须重采用；未知模式、伪造模式、非布尔标记、未知节点、重复 ID、循环、运行/画板/海报组、跨 run 生成和消费者自环仍拒绝。验证 4 层、16 组、64 成员各自边界及越界。 |

历史检索分别使用 `本节点模型规划内容`（plan.ts）、`已有字段保护合同`（runtime.ts）、`layer-members-v1`（groupTraversal.ts），三个 -S 查询均返回 3292f9e8；-p 输出确认了相应注释与保护/模式实现。

## 产品修复

`runtime.ts:reworkAgentTask` 在所有节点写入及回调之前，对将重新排队的、拥有正文合同的 llmText 任务核对当前 result：须与本任务最近一个真实完成的 textOutput 逐字一致，再经已有 assertAgentTextRepairSource 检查请求归属、原始回包及可重建性。尚无产物的任务继续可返工；用户手改或删除的目标/下游正文保持原样并报错。

显式字段 repair 仍使用原有来源选择和当前稿保护；未放宽历史来源、范围扩张、未知结果、并发或用户编辑检查。新增保护只涉及原已有正文合同路径，没有增加协议字段或依赖。

## 命令和退出码

命令均为 `node scripts/<下表脚本>`，附加参数另列。日志及独立结果文件保存在本目录。

| 脚本 | 基线 | 补新断言、修产品前 | 修后 |
| --- | ---: | ---: | ---: |
| test-agent-creative-scope.mjs | 1 | — | 0 |
| test-agent-content-persistence.mjs | 1 | 1 | 0 |
| test-agent-nested-group-inputs.mjs（基线参数 baseline.json） | 1 | — | 0（8/0） |

新增 persistence 红测在原产品上实际失败于 `Missing expected rejection: 普通返工须拒绝把用户手改字段当作本任务产物`，对应 red-persistence-user-edit.log。修复之后同一断言通过，并补验清空正文及手改下游稿。

| 关联检查 | 退出码 | 结果 |
| --- | ---: | --- |
| test-agent-rework-scope-preservation.mjs | 0 | 15/0，现有字段范围及当前稿保护保持 |
| test-agent-rework-cas.mjs | 0 | 5/0，首写/CAS/保存竞态保护保持 |
| test-agent-group-inputs.mjs | 0 | 8/0，原组映射及循环守卫保持 |
| test-agent-rework.mjs | 0 | 原 Comfy 参数/分支返工通过 |
| test-agent-field-length-repair-source.mjs | 1 | 加载夹具即失败，未执行到规则。缺少本工作区 work/agent-runs/20261026-ollama-recovery/scene-length-final/actual-completed.json；未跨项目补夹具，不计为通过。 |

`git diff --check -- <四个修改文件>` 退出码 0。四文件均保持 CRLF。creative 的隔离 CJS 打包仍输出原有 import.meta 警告；业务断言和退出码均通过，不将此当作真实浏览器或桌面验证。

## 产物与限制

results.json 记录命令、退出码、最终修改文件 SHA-256 与清理信息。保留日志、汇总 JSON 和受控持久化证据；清理本轮测试生成的五份 JS bundle 共 5,005,632 字节，未删既有缓存、夹具或依赖。任务缓存目录为空。

本轮不声明真实生成、GUI、原生进程重启或整套回归完成。字段长度历史夹具缺失为已知未执行项；主协调仍需完成统一 family/bundle/tsc/build 与独立审查。
