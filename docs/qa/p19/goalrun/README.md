# P19 goalrun：放大与只读工具失败恢复

工作区 `G:/Project/momo-wt/p19-goalrun`；实际起点 `f2b1ece4ed0099e04610452a140feede9246b766`，初始工作树干净。任务中的 `948e1d76` 是更早公共基线，本次没有把第一波改动算成本轮新增。未提交或推送。

## 改动与运行结果

- `src/core/agentRuntime/derivedCapabilities/enhanceLocal.ts`：规划拒绝 `factor≤1`，错误明确给出 `target:"4k"` 写法；`validateSource` 复用原尺寸换算，目标长边必须超过源图。新增必需检查 `derived-upscale`，输出未增大即不通过；等尺寸说明为“未放大：输出与原图同尺寸”。免费与付费方式均须经过新门，原尺寸、质量、回退和付费来源检查全部保留。`legacy.ts` 未改，实验分区放大未被顺带改变。
- `src/core/agentRuntime/goalReadOutput.ts`、`goalSupervisorHost.ts`：实际 Host 调用纯读取入口，非法参数、旧 attempt、越界和原稿不符返回明确失败；图片、矢量、视频、音频无正文时说明应查看尺寸、文件和检查结果，或返工。
- `src/core/agentRuntime/goalSupervisor.ts`：可信只读工具的 error/blocked 保存为明确 blocked，并通过 `decisionFeedback.source=persisted-tool-failure`、`failedReadTool` 反馈下一轮。已采用决定保持 accepted 终态，历史记录不改写。重复无进展、取消、存储/来源守卫异常、写入未知及关联资产写事务仍按原规则停止；不会把写入失败变成可安全重投。补齐无工具历史时的空值保护。
- `src/modules/agent/agentRunPresentation.ts`：沿现有“详细记录 → 最近未通过原因”显示读取失败说明，不移动控件。原有派生结果说明直接展示未放大的原因；入口、状态和简短说明同步更新至 `docs/使用说明/MOMO创作助手-能力清单.md`。
- `codexOutputSchema.ts` 无改动：真实计划 schema → 严格适配 → 还原 → 规划校验及真实 `chatStream` 离线边界均证明 `target:'4k'` 完整保留。target/factor 仍互斥，必填 null 与混合非法值仍被拒绝。

用户提供的 run `agent_VP1kdlym37duaX` 只作为最小摘录重建，见 `scripts/fixtures/p19-goalrun.json`，没有冒称取得完整原账本。回放实际执行生产规划循环、来源资源校验、质量检查、调度器、Host 工具分支与总控：

1. 849×849 源图，原计划 `factor:1` 被拒；同一固定模型桩在原一次自动校正路径改为 `target:'4k'`，解析为3840×3840。
2. 产物仍849×849时，确定性检查失败，调度器将任务置为 needs_review，且不会自动重投。
3. 对图片调用 `goal.read_output` 得到无正文说明；JSON保存/重载后，blocked记录和反馈保持；下一轮合法返工，3840×3840桩输出通过后继续调用排版执行端口，最终停在合法 waiting_user，未进入 stopped。

模型、图片元数据、原生执行/写回和排版执行为明确的窄桩；不是实际放大算法、真实矢量或完整桌面交付验收。没有真实模型/收费/网络请求，没有运行真实 GPU、ComfyUI、OCR/Python，没有启动或重启 MOMO。历史 unknown 不被本补丁自动擦除。

## 检查命令与退出码

| 检查 | 退出码 | 实际结果 |
|---|---:|---|
| 新增放大检查回放 | 0 | 25/25；含规划、源图尺寸、原安全上限、缺新证明拒绝、调度器 needs_review |
| 新增严格适配回放 | 0 | 15/15；target/factor、null、真实离线传输均覆盖 |
| 新增只读工具检查 | 0 | 10/10；四类媒体、参数/范围、反馈、写入未知、预算、取消与防空转 |
| 新增真实记录最小回放 | 0 | 3/3；规划纠正、同尺寸拒绝、读图反馈后重载/返工/排版 |
| 根端定向17项复验 | 0 | 17 passed / 0 failed，冷跑53.6秒；含上述四项、UI与首跑新增12个失败的全部修复 |
| `test-codex-strict-required.mjs` | 0 | 根端9/9，人工wire符合现有严格schema |
| `npx tsc --noEmit` | 0 | 最终源码版本 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-goalrun/dist` | 0 | 最终源码版本，Vite 29.96秒；只有已有大块/静态动态导入提示 |
| `git diff --check` | 0 | 本轮最终差异 |

所有 `test-agent-derived-*`、`test-agent-paid-enhance*` 与离线可执行的 `test-agent-goal-*` 都在 Agent 家族首跑内；新失败在同一补丁上逐项修复并定向复验。完整命令及每项退出码见 `targeted-final.json`、`summary.json`。

Agent家族命令：`node scripts/run-p13-integ.mjs --family=agent --no-cache`。首跑退出1：218 passed / 82 failed / 0 notRun，包含tsc/build两项。12个新增失败修复后，原300个执行项的逐项合并视图为230 passed / 70 failed；不是第二次家族冷跑。剩余70个名称与已有 `docs/qa/p19/derivedint/agent-family.md` 清单逐项相同：67项缺历史夹具，另3项是原项目标记、脱敏资产快照、既有URL类型问题。原始记录保留，未转移到预期失败、未改排除策略。详见 `agent-family-first.json`、`agent-family-comparison.json` 和 `remaining-failures.md`。

全量命令 `node scripts/run-p13-integ.mjs --bundle-check` 首跑退出1：528 passed / 4 failed / 180 unsupported / 83 partial，耗时649.6秒。4个失败均为隔离capability桩缺 `getCapability` 导出，修复后根端点名4项打包复验退出0、4/4通过；合并打包视图为532 passed / 0 failed，unsupported/partial仍不算通过。没有重复跑整套业务回归或第二次完整打包。记录见 `bundle-first.json`、`bundle-retest.json`。

`test-codex-strict-adapter.mjs` 的专项尝试退出1，缺历史 `codex-run-unlanded-append.json`，未制造替代文件；新15项测试已独立覆盖本任务严格适配链路。

## 每项既有断言/夹具调整理由

- `scripts/fixtures/agent-paid-descriptors.json`：只更新增强能力的factor排除1、必需 `derived-upscale` 和用途说明四处快照；其他能力不变。`test-agent-derived-registry.mjs` 新增收紧检查，不放宽原完整快照对比。
- `test-codex-strict-required.mjs`：两处人工wire补当前严格schema本来就要求的 `modelId/imageModelId/modelFocus:null`；保留全部原断言。
- `test-agent-consistency-prompts.mjs`：保留逐项一致性/返工规则，将无条件“读取全文”收紧为文字读正文、媒体看实际证据，并新增禁止对媒体读正文的断言。
- `test-agent-goal-decision-correction.mjs`：意外读取异常的终态由unknown改验blocked；同项新增真正写工具异常仍unknown、仍停止且零重发的断言，原存储异常保护保留。
- `test-agent-read-output-preflight.mjs`：非法输入由抛异常改为精确断言 `{kind:'error',phase:'validate',error:'正文读取参数无效'}`；拒绝强度、零派发、历史证明及CAS检查不变。
- `test-agent-goal-context-continuation.mjs`、`test-agent-goal-model-context.mjs`：只在当前测试副本更新reader.description，原历史夹具不改，目录逐值、grammar、传输及选模断言不变。
- `test-agent-derived-{sections,grid-context}.mjs`、`test-agent-goal-context-{budget,size}.mjs`：先新增断言证明缺 `derived-upscale` 的旧真实记录当前确实被拒绝，再在明确的离线副本中由生产检查生成849→3840的尺寸证明。源尺寸来自PNG IHDR或同源未缩放矢量元数据桩，不读取其引用的用户文件，不声称旧真实文件重新通过；原文件/对象、原检查、像素/布局、183项持久检查、11项篡改拒绝和60000/60001门全部保留。三次32正文Host请求为54621、59205、52669字，8000+1000字读取与最终归档通过。
- 共9个隔离能力桩补实际id/risk查询导出 `getCapability`：context-budget，以及goal的answer-scope/context-resume/correction-segment/decision-schema/known-stop-resume/rework-eligibility，另read-output-preflight、local-scope-models-signature。真实执行边界继续拒绝；没有把用途category当权限，也没有修改业务断言。

## 界面证据

`scripts/test-agent-goalrun-ui.mjs` 使用真实运行卡片和真实检查函数，注入同源内存状态；不连接原生应用或用户数据。已核对云白、深空蓝、深邃黑和360px窗口的实际截图：`ui/light.png`、`ui/dark.png`、`ui/black.png`、`ui/narrow.png`。未放大原因、读取说明、继续入口可见，没有横向溢出或外部请求。`ui/initial-query-failure.json` 是最初测试未展开详细记录就等待隐藏文字造成的驱动失败，已修正查询顺序，最终 `ui/summary.json` 退出0。

## 文件与环境边界

完整改动文件清单和SHA见 `changed-files.json`。新增测试为 `test-agent-derived-goalrun-enhance.mjs`、`test-agent-goalrun-{strict-schema,read-tools,replay,ui}.mjs`，另新增真实记录摘录fixture。生产只改上述5个TypeScript文件及使用说明，未改Rust、AGENTS、依赖、MCP执行路径、预算、模型配置、`p18-integ-outside.json` 或 `p13-integ-policy.mjs`。

所有构建、缓存、TEMP/TMP/TMPDIR均在本工作区 `work/build-cache/p19-goalrun`，QA仅2240–2259；家族曾用2240–2258，为独立UI留2259。只使用Codex内置子代理，按文件归属工作；未调用外部编码服务、cx.mjs或独立Codex CLI。

## Claude 在主仓/沙箱外补验

1. 补齐历史只读夹具后重跑上述70项及 `test-codex-strict-adapter.mjs`，按中央流程安排整套回归；本worker未运行整套业务回归，不建议把缺夹具改成预期失败掩盖。
2. 在新画布放一张849×849线稿，通过创作助手输入原目标：“请建立一个持续自主创作任务；把当前线稿用免费本地放大到4K，只用本地放大，不要付费；同一原图转智能矢量；完成后用真实排版工具将整个画布整理成原图、放大、矢量三个分区。”
3. 预期放大计划为 `target:'4k', engine:'local'`，结果3840×3840；实际文件与节点尺寸一致，SVG可打开且质量门通过，原图保留，实际排版回执包含三分区，最后complete真实走通。核对没有模型重绘/额外付费请求，不自动换模型或服务商。
4. 若仍有同尺寸产物，任务应显示需要检查及“未放大”；错误读图后应显示无正文说明，下一轮能选择合法返工或查看已有证据。核对桌面保存/重载、取消和未知提交不重投；旧unknown历史不自动改写。

本轮真实GPU放大质量、真实矢量、原生桌面手感、会员规划与最终complete均未验证。清理范围、释放空间和证据总量见 `cleanup.json`。


清理未执行：已校验固定路径、9186个文件、零链接点，并先保存源码/测试/QA证据；随后自动审批检查在CreateProcess前以blocked by policy拒绝删除，未提供更具体原因。没有换命令、工具或权限模式绕过。缓存保留756730863字节（721.67 MiB），释放0；node_modules条目仍为27。

## 紧急修正：历史记录兼容

2026-11-10，任务 `goalrunfix`，继续使用当前工作区的上一轮改动，没有回退。审计对比 `948e1d76` 与当前源码；新的证据集中在 [../goalrunfix/](../goalrunfix/README.md)。

**原因与修复**：`validateAgentRunRecords` 原先调用默认的严格规划校验，历史 `factor:1` 会阻断整份记录加载。另有两条间接路径：旧 completed 和已接受交付归档会套用新增的 `derived-upscale` 必需证明；P19 将旧派生回执的统一处理方式枚举收窄到每项能力，也会拒绝原本格式合法的旧记录。

- 新增纯类型 `validationMode.ts`，在参数、完成证明、归档校验中显式区分 `current` / `historical`。读取和恢复使用历史模式；默认规划、执行和新完成继续用当前规则。
- 历史放大倍率仍要求有限数值且在 `[1,16]`，继续检查字段白名单、目标结构与安全上限、target/factor 互斥、来源和联合 DAG。新的规划、修改参数及追加仍要求倍率大于1；追加只让原有任务沿用历史模式。
- 旧 completed、旧 v1 accepted 归档及其恢复按原必需证明读取，保留全部旧检查和状态；已有失败不能被忽略，不补造 `derived-upscale`。当前交付仍要求新证明。旧统一 engine 枚举仅用于历史读取，新的回执与当前完成必须符合能力枚举。
- Store 写入前冻结原规划及完成来源；只有未修改的旧任务可兼容。新增/改参数任务、新派生回执、新 completed 都严格校验；旧 completed 若更换本次结果，也重新检查。查看旧记录、追加事件等不使旧完成失效。

**审计范围**：旧 vectorize 参数范围、target 范围与互斥、旧合法来源/DAG 未收紧；“目标长边必须大于原图”的资源门只在新规划调用，没有接入历史读取。P19 新增的付费模型字段原本不属于旧合法字段，模型一致性规则保持。详见 `../goalrunfix/validation-audit.json`。

**回归证据**：新增 `test-agent-goalrun-history.mjs`，真实 Store、冷存储、恢复、任务卡展示派生函数与总控 observation 共18组。混合记录含6条：factor=1、同尺寸 target、缺新证明的旧 completed、旧 v1 accepted 归档、两类旧统一 engine。能加载、显示和读取；纠正到 target='4k' 能保存；旧任务、attempt、归档与失败检查原样保留。新规划、非法返工参数、新追加、新回执及新完成的拒绝路径检查内存与持久 JSON 均不改变。先红测复现原问题及两个写入边界漏洞，再独立验证18/18，退出0。

| 检查 | 退出码 | 实际结果 |
|---|---:|---|
| 新历史兼容回归 | 0 | 根端18/18，含加载、冷恢复、展示、总控读取、返工纠正与全部拒绝路径 |
| 上一轮17项定向测试 | 0 | 同次 Agent 家族冷跑内逐项17/17，未重复跑 |
| `test-agent-cold-storage*.mjs` | 0 | 两个脚本均通过，复用同次家族结果 |
| `--family=agent --skip-build --no-cache` | 1 | 229 passed / 71 failed / 0 notRun，286.1秒；唯一新增失败为下述测试驱动问题 |
| `test-agent-codex-receipts.mjs` 修后根端复验 | 0 | 7/7；合并家族结果为230 passed / 70既有失败，名称与上一轮完全一致，无新增失败；没有二次整跑 |
| 全部入口 `--bundle-check` | 0 | 533 passed / 0 failed / 180 unsupported / 85 partial，392.7秒；未支持或部分覆盖不算通过 |
| 最终受影响入口打包复验 | 0 | 四个点名入口及依赖共9 passed / 0 failed / 2 unsupported / 5 partial，16.4秒 |
| `npx tsc --noEmit` | 0 | 最终生产源码 |
| 指定前端构建 | 0 | `npm run build -- --configLoader runner --outDir work/build-cache/p19-goalrunfix/dist`；Vite 33.20秒，仅已有构建提示 |
| `git diff --check` | 0 | 最终差异 |

**既有测试调整理由**：`test-agent-codex-receipts.mjs` 第7组原来用 AST 单独摘出 Store 队列，新增辅助函数后报 ReferenceError。改为复用完整生产 Store 和合法完整图片任务，前6组断言原文不变；保留原全部篡改拒绝、live不变、零写入、成功两次保存与 JSON 回读断言，并增加内存持久快照和真实磁盘字节不变、完整记录校验。没有加空守门桩，没有放宽断言。70项既有失败仍为67项缺历史夹具、3项原有其他问题，详见 `../goalrunfix/remaining-known-failures.md`；未改预期失败或排除登记。

**界面无变化**：本次修正持久化校验和恢复，继续使用现有任务卡、尺寸、检查说明、“详细记录”和继续入口；已同步使用说明。原 UI 脚本在本次家族运行中通过，云白、深空蓝、深邃黑及360px窄窗截图保存在 `../goalrunfix/ui/`，已逐图查看。历史展示另由新回归直接运行真实展示函数验证。

所有新临时文件和构建使用 `work/build-cache/p19-goalrunfix`，QA 2240–2259；驱动实际同时设置 `MOMO_QA_PORT`、`MOMO_QA_PORT_START`、`MOMO_QA_PORT_END`。首次仅设 START 的估算被保留端口检查拒绝，未监听；补齐驱动读取的 PORT 后估算和运行正常。没有改 Rust、依赖、AGENTS、预算、模型配置，没有读 AppData，没有启动/重启 MOMO，没有提交/推送或调用外部编码服务。

**主仓/沙箱外补验**：补齐67项缺失的只读历史夹具并处理3项既有失败，再安排中央整套回归；在真实应用保存的完整记录上核对本次历史兼容及 target='4k' 返工，再按上一节的新画布目标做真实免费本地放大、矢量和最终 complete。这里使用最小摘录与明确的离线重建，不冒称取得或验证完整用户账本；真实 GPU、ComfyUI、OCR/Python、网络/付费模型和原生 GUI 均未执行。


清理未执行：本轮已核对19个绝对路径、零链接点，并保存全部关键证据；随后删除操作在CreateProcess前被自动审批以 blocked by policy 拒绝，未给出更具体原因。没有换命令、工具或权限模式绕过。缓存保留645547341字节（615.64 MiB），释放0；node_modules仍为27项。上一轮goalrun缓存及全部夹具未触碰。详见 cleanup.json（goalrun README对应 ../goalrunfix/cleanup.json）。
