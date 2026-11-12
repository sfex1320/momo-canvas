# P19 actparse：动作回复尾括号与一次纠错

工作区：`G:/Project/momo-wt/p19-actparse`；基线：`cffff687`（snap14）。本次不提交、不推送，不改 Rust、不启动或重启 MOMO、不读取 AppData，不调用真实模型或外部编码服务。测试浏览器使用独立临时会话和隔离来源，QA 端口为 2640–2659；新增测试只读取 `MOMO_QA_PORT` 并验证合法性。

## 修复范围

- `src/core/agentEngine.ts`：动作入口先调用原 `parseJsonLoose(raw)`，成功即直接返回，保留修复前全部可解析行为；只有原规则失败后，才用字符串感知的首对象扫描补救，正确跳过转义引号及字符串内括号，检查嵌套对象/数组。补救只接受完整对象后仅剩空白和多余 `}`、`]` 的情况；两个连续对象、含 `}` 的普通尾文、未闭合或错配对象仍拒绝。function-calling 兜底共用这一解析顺序。
- `parseJsonLoose` 及其其他调用方完全未改。审查确认原实现本就接受“完整对象后跟不含 `}` 的普通说明文字”；按本次修正恢复该兼容行为，避免把原本能直接执行的回复变成额外纠错请求。新增测试逐字段比较原解析结果，解析优先级不再额外收紧。
- `agentLoop` 在 function-calling 兜底之后、历史图片动作审计之前处理格式错误。剥去思考块和围栏后，以 `{` 开始且有 `"action"` 键样式的失败输出，仅向原 `scratch` 追加一次纠错提示，再由原循环请求。成功后仍沿原任务入口执行；纠错后普通文字也属于未能返回动作。后续再次出现非法动作不再纠错。
- 纠错共用同一模型、原 `chatStream`、取消信号和十二轮上限；最后一轮没有剩余次数时直接给可读说明。未建立任务的失败不虚报已建立，已执行的先前步骤不宣称撤回。
- `src/core/types.ts` 的 `AgentMsg.details` 是可选的消息技术记录；`conversationJournal.ts` 校验并保存该字段，沿用凭据保护，旧记录仍可读取。原始错误回复独立保存，不进入正文、历史摘要或模型上下文。
- `src/modules/agent/AgentPanel.tsx` 复用现有正文气泡、`详细记录` 折叠和主题样式；没有新设置或新样式。失败正文为“助手这次的回复格式有误，未能执行这一步。请重新发送或换个说法。”；过程行显示自动整理、重新整理或停止原因。
- 使用说明同步更新 `docs/使用说明/MOMO创作助手-使用说明.md`。

## 其他入口检查

| 路径 | 结论 |
| --- | --- |
| `agentEngine.ts` 的 `parseAction` → `agentLoop` → `sendAgentMessage` | 唯一消费原始动作文本并曾直接回显的入口，本次修复。 |
| `voiceChat.ts` 的 `sendAgentMessage` 调用及其后 TTS | 共用上述入口，只朗读最终 `message.text`，不会朗读 `details`，无需另改。 |
| `agentRuntime/conversation.ts` 的动作归一化 | 消费已解析的动作，不消费原始回复，没有失败原文回显。 |
| `agentEngine.ts` 的 `sendSideChat` | 自由文字对话协议，没有动作解析失败分支；保持普通对话和 JSON 讨论的原有行为。 |
| `services/llm.ts` 的结构化响应恢复 | 保留非法输出给调用方处理，不直接写消息正文。 |

## 新增验收与实测

`scripts/test-agent-action-parse-trailing.mjs` 直接提取生产解析函数，并加载真实归一化器及 `utils`。浏览器部分使用真实助手、原规划/任务保存、消息恢复及 UI，仅替换模型传输，不替换任务建立函数。

夹具 `scripts/fixtures/agent-action-run9-trailing.txt` 只保留真实回复文本，画布和节点 ID 已脱敏。原始 `work/build-cache/p19-actparse/real/run9-raw-reply.json` 只读回放，不入库、不覆盖；入库夹具可独立运行，不依赖本机原记录。

| 行为 | 修复前 | 修复后 |
| --- | --- | --- |
| 真实回复末尾多 `}` | `parseAction=null`，未建立 workflow，正文出现 JSON | 解析为 `workflow/create`，goal 与去掉多余 `}` 后逐字一致；一次助手请求、一次规划、建立一个原 workflow |
| 非法动作 → 合法动作 | 第一条非法回复直接显示，未建立任务 | 助手请求两次，纠错提示经 scratch 进入第二次请求；建立一个原 workflow |
| 连续两次非法，且历史中有图片 | 动作审计后仍直接显示 JSON | 仅两次请求，零规划、零新任务；普通说明＋默认折叠原文，重载后记录保持 |
| 普通文字 | 一次请求，显示文字 | 不变，不触发格式纠错 |
| 多余 `}}`、`]`、空白，以及字符串括号/转义、嵌套结构 | 部分拒绝 | 全部按指定边界通过 |
| 完整对象后跟不含 `}` 的普通说明文字 | 原 `parseJsonLoose` 可解析执行 | 保留旧结果，逐字段相等；agentLoop 一次助手请求直接执行，不触发纠错 |
| 两个动作、含 `}` 的普通尾文、不完整或错配对象 | 原规则解析失败 | 仍为 null，不截取执行 |
| 停止、迟到合法结果、十二轮上限、较晚的第二个非法动作 | — | 保留原停止/上限，最多一次格式纠错 |

初次红测退出码 1（5 通过、14 失败），明确复现原始缺陷；首轮验收增加“纠错后仍返回普通文字”的用例后，20 项通过、退出码 0。本次审查后又新增尾随说明的旧结果逐字段比较和 agentLoop 一次执行两项回归：修改解析顺序前为 20 项通过、2 项失败，准确复现兼容性回退；修改后 22 项全部通过。解析测试、`test-agent-conversation-ui.mjs`、`test-agent-runtime-conversation-guards.mjs`、`test-agent-user-status.mjs`、`npx tsc --noEmit` 均退出 0，详见 [审查后复跑记录](followup-summary.json)。原拒绝用例保留，尾随普通文字改按旧行为验收，避免降低原有可执行回复的兼容性。下文的 `summary.json`、构建和全量打包预检记录为首轮证据，本次按审查范围仅复跑上述五项。

测试替身的初版计划曾把 `4k` 当成 3840，原有尺寸校验正确拒绝真实目标的长边 4096；替身改为 `target:{longEdge:4096}` 后通过，未降低尺寸要求或修改生产尺寸逻辑。

浅色主题截图：[正文与折叠详细记录](format-error-light.png)。已人工查看；折叠前无原 JSON 正文，点击可看两次原回复，关闭并重载仍默认折叠。本任务无新样式，按任务要求仅附浅色截图。

## 测试宿主修复及断言说明

初轮相关回归暴露三项基线宿主问题，均保留原业务断言：

1. `test-agent-conversation-ui.mjs`：虚拟引擎无法解析 `sendAgentMessage` 既有的延迟 `planningPolicy` 导入；补指向真实纯模块的映射，同时给新出现的 `retryAgentGoalPlanning` 导出提供显式拒绝桩。普通挂载如意外调用它仍抛错，重新规划行为由原专门测试验证。
2. `test-agent-runtime-conversation-guards.mjs`：真实 `proposeAgentGoal` 已使用 `agentPlanningRetrySource` 等纯函数，AST 宿主未提供，导致未到原预期写点就失败。补加载真实 `planningPolicy`，原 17 项行为断言全部保留。
3. `test-agent-user-status.mjs`：原检查只识别静态 import，漏掉引擎既有延迟 import。改为 AST 同时收集静态/动态来源，仍严格要求唯一模块且路径精确相同；原 68 项普通文案与严格完成状态检查保留。

没有放宽业务断言、阈值或产品门禁。没有修改 `scripts/qa/p18-integ-outside.json` 或 `scripts/qa/p13-integ-policy.mjs`。

## 验证结果

最终退出码、逐项结果及日志索引见 [summary.json](summary.json)。相关家族只跑对话入口范围，不跑整套业务回归。

| 测试/检查 | 退出码 | 结果 |
| --- | --- | --- |
| `test-agent-action-parse-trailing.mjs` | 0 | 通过 |
| `test-agent-conversation-adopt-current.mjs` | 1 | 缺少历史夹具，未通过 |
| `test-agent-conversation-asset-input.mjs` | 0 | 通过 |
| `test-agent-conversation-attachments.mjs` | 0 | 通过 |
| `test-agent-conversation-decision-scope.mjs` | 0 | 通过 |
| `test-agent-conversation-design.mjs` | 0 | 通过 |
| `test-agent-conversation-diagnostics.mjs` | 0 | 通过 |
| `test-agent-conversation-film-post.mjs` | 0 | 通过 |
| `test-agent-conversation-group-recovery.mjs` | 0 | 通过 |
| `test-agent-conversation-group-tools.mjs` | 0 | 通过 |
| `test-agent-conversation-image-count.mjs` | 0 | 通过 |
| `test-agent-conversation-journal.mjs` | 0 | 通过 |
| `test-agent-conversation-manual-media.mjs` | 0 | 通过 |
| `test-agent-conversation-media-recovery.mjs` | 1 | 缺少历史夹具，未通过 |
| `test-agent-conversation-media-tools.mjs` | 0 | 通过 |
| `test-agent-conversation-mutation-receipts.mjs` | 0 | 通过 |
| `test-agent-conversation-parameter-tools.mjs` | 0 | 通过 |
| `test-agent-conversation-policy-context.mjs` | 0 | 通过 |
| `test-agent-conversation-read-revalidation.mjs` | 0 | 通过 |
| `test-agent-conversation-review-resume.mjs` | 1 | 缺少历史夹具，未通过 |
| `test-agent-conversation-runtime.mjs` | 0 | 通过 |
| `test-agent-conversation-ui.mjs` | 0 | 通过 |
| `test-agent-goal-supervisor.mjs` | 0 | 通过 |
| `test-agent-local-execution-scope.mjs` | 1 | 缺少历史夹具，未通过 |
| `test-agent-persistent-conversation-continue.mjs` | 0 | 通过 |
| `test-agent-planning-timeout-browser.mjs` | 0 | 通过 |
| `test-agent-planning-timeout.mjs` | 0 | 通过 |
| `test-agent-routing.mjs` | 0 | 通过 |
| `test-agent-runtime-conversation-guards.mjs` | 0 | 通过 |
| `test-agent-user-status.mjs` | 0 | 通过 |
| `npx --no-install tsc --noEmit` | 0 | 通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-actparse/dist` | 0 | 通过 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 通过 |

相关业务测试共 30 项，26 项通过、4 项因缺夹具失败。全量打包预检 562 项通过、0 项失败、182 项不支持静态还原，其中 90 项仅部分覆盖；静态预检不代表未执行的业务测试通过。构建只有已有的大 chunk 提醒，未调整警告阈值。

### 本工作区缺失的历史夹具

以下四项已实际运行，退出码均为 1（ENOENT），未标通过。已搜索本工作区，没有对应文件，不从工作区外补读或伪造夹具：

| 测试 | 缺失文件（相对工作区） |
| --- | --- |
| `test-agent-conversation-adopt-current.mjs` | `work/agent-runs/20261018-v2-open-source/transitive-output-worker/test-transitive-output.mjs` |
| `test-agent-conversation-review-resume.mjs` | `work/agent-runs/20261017-t16-unattended/round-2/second-storyboard-rejection-before.json` |
| `test-agent-local-execution-scope.mjs` | `work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs` |
| `test-agent-conversation-media-recovery.mjs` | `work/agent-runs/20261018-v2-open-source/video-duration-fixture.mjs` |

请 Claude 在主仓有原夹具时补跑上述四项，以及合并后的整套回归。无需为这些缺失文件新增排除或预期失败登记。真实会员/付费模型、GPU、OCR/Python、ComfyUI、原生桌面与语音设备验收按本任务约束未执行；本次不宣称真实媒体处理或真实平台请求已通过。

## 复现命令

在 PowerShell 中将 `TEMP/TMP/TMPDIR` 和 `npm_config_cache` 指到本工作区 `work/build-cache/p19-actparse` 下；为单项测试设置 `MOMO_QA_PORT=2640`，证据用 `MOMO_QA_EVIDENCE`。回归驱动同时设置 `MOMO_QA_PORT_START=2640`、`MOMO_QA_PORT=2640`、`MOMO_QA_PORT_END=2659`、`MOMO_QA_BASELINE_REF=cffff687`。

```text
node scripts/test-agent-action-parse-trailing.mjs
node scripts/run-p13-integ.mjs --family=agent --no-cache <summary.json 中的相关测试名>
node scripts/run-p13-integ.mjs --bundle-check
npx tsc --noEmit
npm run build -- --configLoader runner --outDir work/build-cache/p19-actparse/dist
```

清理临时目录的 PowerShell 命令在执行前被执行策略拒绝，工具只返回 `blocked by policy`。没有执行删除，也没有改换命令、工具或权限模式绕过。`work/build-cache/p19-actparse` 暂保留约 221.43 MiB（含只读 real 记录）；待清目录清单见 `summary.json` 的 `cleanup`。原始记录 SHA-256 核对一致，`node_modules` 未修改（当前 27 个顶层条目）。证据目录约 0.79 MiB，小于 20 MiB。
