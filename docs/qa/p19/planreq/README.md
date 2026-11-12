# P19-planreq

目标：放大要求必须由同源、参数达标的 `enhanceLocal` 覆盖；裁剪成功不能充当放大交付。保留工作区已有 ctx / ctx2 / ctxfix 改动，本文只描述 planreq 增量。

## 修改

| 文件 | 本次职责 |
|---|---|
| `src/core/agentRuntime/enhanceRequirement.ts` | 唯一源图绑定、明确本地方式、否定要求解析 |
| `src/core/agentRuntime/enhanceRequirementEvidence.ts`（新增） | 整体规划覆盖、当前同源放大产物核对、逐交付项约束和补救示例 |
| `src/core/agentRuntime/plan.ts` | 缺少达标放大任务时拒绝；历史模式跳过新覆盖门 |
| `src/core/agentRuntime/runtime.ts` | 初次规划始终传用户约束；追加校验整体计划；补读已有倍率待办的真实源尺寸 |
| `src/core/agentRuntime/goalSupervisorHost.ts` | 决定采用前核对新增与已有放大任务覆盖，避免只追加记录绕过 |
| `src/core/agentRuntime/derivedTask.ts` | 整体追加校验不重新检查旧任务的输入资源 |
| `src/core/agentRuntime/goalDeliveryEvidence.ts` | 放大条目只采用符合目标的真实放大证据 |
| `src/core/agentRuntime/goalPlan.ts` | 旧 coverage 直达完成判定也必须具有真实达标的放大产物 |
| `src/core/agentRuntime/goalSupervisor.ts` | 被拒决定反馈给出 append / enhanceLocal / inputs / data 的修正方式 |
| `src/core/agentRuntime/derivedOutputHost.ts` | 新放大证明记录实际源图像素，供倍数要求核对；不新增节点输出字段 |
| `src/core/agentRuntime/derivedCapabilities/enhanceLocal.ts` | 能力读取说明明确 engine、target/factor 二选一、3840 与精确4096及任务示例 |
| `src/core/agentRuntime/capabilityDemand.ts` | 逐关键词排除否定语境；任务与工具共用同一规则 |
| `scripts/test-agent-planreq-{coverage,capability-negation,replay,entry}.mjs`（新增） | 单元、真实记录、完整规划/追加入口的离线验证 |
| `scripts/fixtures/p19-planreq-replay.json`（新增） | 脱敏精简真实 run4 |
| `scripts/test-agent-ctx-enhance-requirement.mjs`、`scripts/test-agent-derived-evidence.mjs`、`scripts/test-agent-planning-output-boundary.mjs`、`scripts/fixtures/agent-paid-descriptors.json` | 同步有意收紧的合同和真实测试初态，理由见下文 |
| `docs/使用说明/MOMO创作助手-能力清单.md` | 现有入口、详细记录提示、4K与4096的使用说明 |

裁剪仍可拥有有效的裁剪执行证明，原始事实候选也保留。排除发生在逐条放大要求的可用证据，以及最终完成校验处；不会把裁剪历史改成失败或删掉矢量等其他成果。完整目标可以引用多个种类的成果，但必须同时引用达标放大产物。

已有成功放大只有在来源、方式、当前执行证明和实际尺寸均符合要求时才豁免新增。旧待办倍率会补读源图尺寸，不重查旧技能或服务环境。图片序号沿用已采用规划请求中程序填写的 `sourceImageSizes`；没有这份目录的旧记录不猜第 N 张来源。历史读取和历史完成校验继续使用 `validationMode: historical`。

## 真实回放

原始文件为 `work/build-cache/p19-ctx/real-run4/run4-{record,board}.json`，只读；入库夹具 36,627 字节，原记录 849,425 字节、画布 82,642 字节。夹具保留原话、24 项要求、原计划、849×849 crop 与矢量证明、被拒静态修复，移除绝对路径、媒体/SVG正文、模型请求与无关历史。没有读取实际 AppData。

- 修复前：crop 计划通过、4K条目可采用 crop/矢量、旧 coverage 可用 crop 完成；8 项回放仅 4 项通过（退出 1）。
- 修复后：8/8（退出 0）；crop 仍为849×849，不能作为4K成果；缺任务错误明确给出 `kind:"enhanceLocal"`、原图 inputs、`engine:"local"`、`target:"4k"`。
- 用户原话的 4K 用节点既有预设长边3840；完整真实记录另包含补充执行要点与登记的4096要求。两种原文分别回放：纯用户原话接受 `target:'4k'`；完整4096要求拒绝3840、接受 `target:{longEdge:4096}`。未删改真实矛盾、未把3840说成4096。
- 被拒 prompt 修复实际位于保存记录的 round 5，并非描述中的 round 4；回放按真实决定内容及 receipt ID 选取，未硬编码轮次特判。

完整入口另测3项：第一次 crop 被拒、第二次有限规划得到提示后改为真实放大；旧 `factor:5` 待办用849源像素验证后允许追加记录；历史 crop 只追加记录仍被拒且原计划、版本、画布不变。3/3，退出0；模型请求只在本机HTTP边界提供离线响应，真实模型/GPU执行均为0。

## 断言与测试初态调整理由

1. `test-agent-derived-evidence`：失效放大的4K条目原来还允许1个矢量候选，现应为0；额外断言矢量条目仍有1个真实候选，既不允许冒充也不误删成果，强度提高。
2. `test-agent-ctx-enhance-requirement` 的“生成后的源尺寸”用例改为没有已有图片的上下文，保持未知像素/伪造请求尺寸拒绝、实际像素通过和显式target通过全部断言。原上下文含唯一已有原图，按新合同不应擅自换成新生成图；另有新用例严格检查唯一原图和多源绑定。
3. `test-agent-planning-output-boundary` 的 AST 宿主补充真实 run 必有的 `goal` / `questions`，使无派生任务时也能读取用户约束；全部原断言和调用上限不变。
4. `agent-paid-descriptors.json` 仅同步 enhanceLocal 新说明和示例；完整目录、参数、费用、schema仍逐字节比较，未改其他能力快照或原 vectorize 快照。

## 验收

所有过程、缓存、浏览器临时目录和构建产物均在本工作区 G 盘。QA端口2260–2279；驱动需要同时设置 `MOMO_QA_PORT=2260`（实际起点）及 `MOMO_QA_PORT_START` / `MOMO_QA_PORT_END`。新测试接受驱动指定端口，不固定专用区间。所有证据入口使用 `MOMO_QA_EVIDENCE`。

| 检查 | 当前结果 | 退出码 |
|---|---|---|
| 新覆盖单元 | 25/25 | 0 |
| 新否定词单元 | 66/66 | 0 |
| 真实 run4 回放 | 8/8 | 0 |
| 新生产规划/追加入口 | 3/3 | 0 |
| `test-capability-meta.mjs` | 55项 | 0 |
| 指定36个 ctx / planning / goalrun / derived 脚本 | 最终36/36；4个导航超时原设置独立复跑均通过 | 0 |
| `npx --no-install tsc --noEmit` | 通过 | 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-ctx/dist` | 通过，保留既有大包警告 | 0 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 554通过、0失败；90项部分覆盖、181项静态不可还原，耗时3640.070秒 | 0 |

首轮类型检查暴露 `.at()` 不兼容项目target；第二次检查暴露联合类型扩展推断，均已修正后独立重验退出0。初次回归另有5项业务/夹具失败，按上面理由修正；第二轮仅余4项 `page.goto` 30秒导航超时，原门槛不变。先复跑几何与本地链均通过；预检结束后最后两项原设置复跑通过，最终批次5/5（含tsc/build与plan-resources），退出0。完整失败批次仍保留在 `regression-attempts.json`，原日志另存 `logs/history/`，没有把超时当通过。

界面沿用创作助手入口和任务卡“详细记录”，没有新增控件或移动布局。三主题与窄窗口由既有 `test-agent-goalrun-ui` 检查，最终截图已归档在 `screenshots/{light,dark,black,narrow}.png`。

补查：`test-agent-goal-delivery`、`test-agent-goal-supervisor`、`test-agent-goal-decision-correction` 与 `test-agent-plan-resources` 均退出0。`test-agent-goal-delivery-finalization` 的26项新协议用例通过，第27项“原44关闭账本不被新版规则重解释”缺少 `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json`，整个脚本仍退出1。提供的只读副本内也未找到该夹具；未读外部主仓、未伪造替代、未改断言或登记，请Claude在主仓补跑。

汇总见 `summary.json`；逐脚本退出码、原始失败批次、脱敏回放与源文件SHA分别在 `regression.json`、`regression-attempts.json`、`replay.json`、`source-manifest.json`。证据总量不足2MiB，低于20MiB；静态预检不等于产品整套回归。

未做：真实付费/会员模型请求、GPU本地放大、ComfyUI、OCR/Python、MOMO原生实例或整套回归。请 Claude 合入主仓后按既有分工跑完整回归，并在新画布用真实原话验证本地4K、同源矢量、三分区排版及 complete。没有修改 Rust、依赖、预期失败/排除登记、AGENTS.md，也没有提交或推送。

## 清理限制

归档后尝试用 PowerShell 清理本次 `dist`、`planreq-dist`、`planreq-integ-cache` 等生成目录，进程创建被执行策略拦截，理由仅为 `blocked by policy`。未执行删除，未通过其他命令/工具绕过，释放空间为0；构建缓存仍在G盘。`cleanup.json` 记录了尝试与保留目录，需主仓环境后续处理。原始run4输入、只读原生夹具与基线副本始终保留。
