# P18-W16f：测试整治与回归修复

最终状态：指定 17 项中 15 项退出 0、2 项退出 1；加上 3 项定向检查，共 **20 项，18 项退出 0，2 项退出 1**。TypeScript 退出 **0**。两个保留失败均已推进到本次目标之外的旧契约断言，未放宽、删除或跳过断言。

工作区：G:/Project/momo-wt/p18-w16f；任务 w16f；基线树 c741ae934b812920fcd7e2f186d7f67d31022969。本人直接实施，没有子 Agent、外部编码服务或独立 Codex CLI，没有提交或推送。初始工作树有主仓复制来的既有修改，未覆盖或清理。

## 产品代码逐项变化

1. **src/core/agentRuntime/goalPlan.ts**：原目标或真实补答同时禁止图片、视频时，派生 enhanceLocal/vectorize 也被原规划范围守卫拒绝。future taskSchema 沿现有 futureGoalKindAllowed 共用这一守卫，因此只列 prompt/note/llmText。单项禁令、未回答问题、质量约束及既有历史任务仍按原规则处理。
2. **src/core/agentRuntime/goalSupervisorHost.ts**：实际 Host 的 derivedTaskKinds 说明目录也按同一守卫筛选；全禁时为空，不再在 schema 之外继续广告派生任务。过滤只影响未来规划说明，历史任务、冻结模型和已有媒体不改。goalSupervisor.ts 保持本次初始字节，避免给既有决定隔离宿主增加新的导出要求。
3. **src/core/agentRuntime/semanticSectionRequirements.ts**：不再仅因出现“分区”就产生 unmet。“清晰分区排版”等未列名字的泛称和单个分区名走普通 DAG；明确两名以上、数量声明不完整或有歧义的列举仍严格检查。旧四类固定措辞保留 requested/unmet 路径，semanticCanvasProfile 的 script/work 路线继续有效。G2 既有的“按内容自动分区”显式分类指令歧义拒绝保留，不据泛称修复静默替它发明名字。
4. **src/core/agentRuntime/goalDeliveryEvidence.ts**：交付行标题用斜杠明确并列结构正文种类时，逐项识别候选角色，修复默认“完整剧本/分镜正文”与含角色参考图的混合 sourceText 把已有 script creative 候选筛掉的问题。全半角斜杠均支持。只扩正确类型的事实候选；审核、当前来源、逐项 supported 判断、说明专用和最终交付门继续生效。

界面无控件或样式变化：本轮恢复原自动规划/排版行为及候选事实投影；沿用创作助手入口、现有运行卡片、DAG 预览和原阻断原因。无需新增入口或重新设计。两份使用说明已同步；本轮无新增界面截图，不宣称原生 GUI 验收。

## A：旧期望更新依据与强度

依据工作区 P18-G2 记录及使用说明：wait 选项规范化后必须唯一，canvas.arrange 支持无 handle 的一步 apply。P18-G1 的派生能力及相关测试继续保留。

- test-codex-strict-adapter.mjs：独立选项原样接受；同文、全半角/大小写和空白归一后三组重复均拒绝，原重复 ID、依赖、技能、引用资产拒重断言保留。
- 两项 preflight/observation 测试：原只读 M1 夹具 gap=20 本来就越界。只在内存克隆上把停止锚点改为当前真正的“间距须为32至400”，不修改原磁盘、accepted 决定或参数。合法 gap=64 的无句柄 apply 接受；20/31/401/Infinity/NaN/字符串仍拒绝，32/400 接受；旧“采用只接受原句柄”错误不能冒认当前未派发证明。CAS、错作用域、在途、篡改、追加幂等及不可重放断言保留。原夹具 SHA256 c79608c93686c694abe7ca8fe16ce44a615ab6e1f1a5713233d2d008d01efc56 保持。

## 前后实测

| 项目 | 修改前 | 最终 |
|---|---|---|
| 原指定 17 项 | 10 个退出 0，7 个退出 1 | 15 个退出 0，2 个退出 1 |
| 双媒体禁令的 taskSchema | enhanceLocal/vectorize 仍被列出 | 只有 prompt/note/llmText |
| 双媒体禁令的 Host derivedTaskKinds | 仍列两类派生及 dependency | 空对象 |
| “清晰分区排版” | requested=true，unmet 非空，误入 custom | requested=false，unmet=[]，普通 DAG |
| 两套历史分区 | 基线通过 | 109 项 script 与 34 项 work 检查继续通过 |
| C 首段完整 Host 闭环 | script 行无候选，首段 stopped | 首段原完成断言通过；失败移到下一用例第 87 行 |
| 新增定向检查 | 分别恢复旧实现即退出 1 | W16f 170 项、分区 84 项，均退出 0 |
| TypeScript | 迭代中曾有角色列表推断 TS2345（退出 2） | 明确列表返回类型后，最终退出 0 |

四个产品修改分别恢复旧实现作反向验证时，红测都确实退出 1；随后恢复全部最终源码再运行完整指定批次及 tsc。见 [反向验证](red-proof.json) 和 red/ 下日志。初始类型错误记录保留在 typecheck/initial-*；没有把失败或跳过计作通过。

## 各测试退出码

| 测试 | 退出码 | 证据 |
|---|---:|---|
| `test-codex-strict-adapter.mjs` | 0 | [日志](logs/test-codex-strict-adapter.mjs.log) |
| `test-agent-goal-tool-validate-preflight.mjs` | 0 | [日志](logs/test-agent-goal-tool-validate-preflight.mjs.log) |
| `test-agent-goal-observation-dispatch.mjs` | 0 | [日志](logs/test-agent-goal-observation-dispatch.mjs.log) |
| `test-agent-goal-catalog-scope.mjs` | 1 | [日志](logs/test-agent-goal-catalog-scope.mjs.log) |
| `test-agent-goal-layout-coverage.mjs` | 0 | [日志](logs/test-agent-goal-layout-coverage.mjs.log) |
| `test-agent-goal-layout-source-scope.mjs` | 0 | [日志](logs/test-agent-goal-layout-source-scope.mjs.log) |
| `test-agent-goal-production-loop.mjs` | 1 | [日志](logs/test-agent-goal-production-loop.mjs.log) |
| `test-agent-semantic-canvas-sections.mjs` | 0 | [日志](logs/test-agent-semantic-canvas-sections.mjs.log) |
| `test-agent-semantic-work-sections.mjs` | 0 | [日志](logs/test-agent-semantic-work-sections.mjs.log) |
| `test-agent-p18-g2.mjs` | 0 | [日志](logs/test-agent-p18-g2.mjs.log) |
| `test-agent-capability-coverage.mjs` | 0 | [日志](logs/test-agent-capability-coverage.mjs.log) |
| `test-agent-derived-availability.mjs` | 0 | [日志](logs/test-agent-derived-availability.mjs.log) |
| `test-agent-derived-evidence.mjs` | 0 | [日志](logs/test-agent-derived-evidence.mjs.log) |
| `test-agent-derived-output-host.mjs` | 0 | [日志](logs/test-agent-derived-output-host.mjs.log) |
| `test-agent-derived-output-signature.mjs` | 0 | [日志](logs/test-agent-derived-output-signature.mjs.log) |
| `test-agent-derived-plan.mjs` | 0 | [日志](logs/test-agent-derived-plan.mjs.log) |
| `test-agent-derived-runner.mjs` | 0 | [日志](logs/test-agent-derived-runner.mjs.log) |
| `test-agent-semantic-section-requirements.mjs` | 0 | [日志](logs/test-agent-semantic-section-requirements.mjs.log) |
| `test-agent-goal-text-row-role.mjs` | 0 | [日志](logs/test-agent-goal-text-row-role.mjs.log) |
| `test-agent-goal-w16f.mjs` | 0 | [日志](logs/test-agent-goal-w16f.mjs.log) |
| npx --no-install tsc --noEmit | 0 | [结果](typecheck/result.json)、[日志](typecheck/tsc.log) |

每项先并行运行一次，失败项再串行复跑；没有超时、跳过或复跑转绿项。run-outside.mjs 本身在存在失败时也退出 0，不能用驱动退出码宣称全部通过；本表以 results.json 的逐项 code 为准。npx 沿本地 TypeScript，--no-install 保证不安装依赖；仅有继承 npm store-dir 的提示，未修改全局配置。

## 两个仍失败的原测试

**test-agent-goal-catalog-scope.mjs（退出 1）**：原两份真实请求的禁媒体 taskSchema 检查已越过。当前在第 46 行无禁令分支的目录深相等断言失败：现行 Host 已带 category/costClass（goal.read_output 为 read/none，其余桩条目还有值为 undefined 的同名键），旧期望主动只投影 id/risk/description/inputSchema。未删产品元数据或更改本项测试；按本轮“不做 capability-meta”的边界交回契约处理。[完整日志](logs/test-agent-goal-catalog-scope.mjs.log)。新增 W16f 检查单独验证八种原目标/补答边界、实际 append 拒绝和实际 Host 目录过滤，无需越过该元数据断言。

**test-agent-goal-production-loop.mjs（退出 1）**：本题 C 确认为小型产品缺陷，已修。隔离模型/执行器边界的生产 Host 首个正向闭环现通过原完成断言，未改其测试；下一负向用例第 87 行仍发送旧 coverage，而当前已广告 v1 证据包，产品正确先拒绝“本轮已广告证据v1，complete不能降级为旧coverage”，旧断言却要求原因含“交付门”。后续用例也有旧 coverage 夹具，本轮未改协议或批量迁移夹具，不能称全脚本通过。[完整日志](logs/test-agent-goal-production-loop.mjs.log)。新增 W16f 检查验证默认/全半角并列标题的候选与真实 resolve，同时拒绝错角色、说明冒认、失效来源和待审核正文；旧 text-row-role 15 项继续通过。

## 变更文件

以下只列本次 11 个源/测试/说明文件，继承改动不算本次修改：

- `docs/使用说明/Agent本地派生能力.md`（修改）
- `docs/使用说明/MOMO自主创作-分区与版本.md`（修改）
- `scripts/test-agent-goal-observation-dispatch.mjs`（修改）
- `scripts/test-agent-goal-tool-validate-preflight.mjs`（修改）
- `scripts/test-codex-strict-adapter.mjs`（修改）
- `src/core/agentRuntime/goalDeliveryEvidence.ts`（修改）
- `src/core/agentRuntime/goalPlan.ts`（修改）
- `src/core/agentRuntime/goalSupervisorHost.ts`（修改）
- `src/core/agentRuntime/semanticSectionRequirements.ts`（修改）
- `scripts/test-agent-semantic-section-requirements.mjs`（新增）
- `scripts/test-agent-goal-w16f.mjs`（新增）

另新增本目录 README、汇总、逐项日志、补丁和哈希清单。详见 [变更清单](changed-files.json)、[补丁](changes.patch)、[受保护文件核对](protected-files.json)、[总汇总](summary.json)。B 的三个原测试、C 原测试、G2 与两套历史分区测试均与本次初始字节完全一致；原有换行形式保留。git diff --check 退出 0，暂存区为空；未改 AGENTS.md 或 Rust。

## 环境与复现

所有测试和临时输出位于当前工作区 work/build-cache/p18-w16f；历史 work/agent-runs 与 node_modules 只读。MOMO_QA_NODE_MODULES 使用任务指定的已有运行时依赖，未安装依赖。QA 用 2200–2249，5 路并行、每路 10 端口；6 路乘 10 会超出任务范围，故不用该并发值。未启动或重启 MOMO，没有桌面接管。

批量：MOMO_QA_PORT_BASE=2200，MOMO_QA_ONLY_FILE=work/build-cache/p18-w16f/list-w16f.txt，node work/build-cache/p18-w16f/run-outside.mjs . work/build-cache/p18-w16f/final 5 400。TEMP/TMP/TMPDIR 指向本任务 G 盘目录；驱动给各项分别设 MOMO_QA_PORT、MOMO_QA_EVIDENCE、MOMO_QA_CACHE 与 G 盘临时目录。

当前工作区未找到任务描述中的 docs/qa/p18/w16c、w16d、w16e/README.md；未从工作区外补读，依据已复制的 G1/G2 记录、实际代码与实测完成定位。

## 边界与交接

未处理题目列出的其余契约待定项；未跑 bundle-check（按专项要求交由 Claude）、整套回归、真实 GPU/ComfyUI/OCR/Python、付费模型或原生 GUI。没有真实媒体生成与应用重启。

请 Claude 在主仓执行 bundle-check 和本轮统一回归，并决定上述目录元数据与 production-loop 后续旧 coverage 夹具的契约处理。不得把本轮两个退出 1 的脚本登记为通过。

清理未执行：带绝对路径与链接检查的 PowerShell 清理命令在进程启动前被执行策略拒绝，原因仅返回 blocked by policy。按“不通过其他命令、工具或权限绕过”的要求停止删除。removedBytes=0，临时产物仍在 work/build-cache/p18-w16f，文件大小合计 3827133 字节（735 个文件）；未清理主仓历史、node_modules 或其它目录。见 [清理记录](cleanup.json)。

补丁复核：git apply --reverse --check docs/qa/p18/w16f/changes.patch 退出 0；只检查，不修改工作树。
