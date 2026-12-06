# stk2-a2：Agent 提示词与上下文

基线 `4752c0ab`；只在本工作区修改，没有提交、推送、真实付费模型请求、Rust 改动或 MOMO 启停。源码、缓存、测试输出与浏览器临时资料均在 G 盘；依赖只读复用项目链接和已安装的独立测试运行库。

## 改动与边界

- 新增纯提示词规则：画面描述与执行约束分开，单图/视频600字、模板scene1200字，按Unicode码点计数；本地配字时拒绝让模型画字。初次规划和追加任务共用资源校验，仍沿原有一次校正回路、原模型与原调用上限。
- 首个提示词节点仅保存原话与已答问题；模型规划全文保存在任务planningText及详细记录，完整剧本/分镜或独立画面描述保留为无前缀成品节点。原回包不改。表情关键词展开creativePreset用法；System与规划Skill改为最短必要链路，不默认先建brief。
- 图片/视频返工保留原prompt，最新修改单独保存；空prompt继续读取上游。局部编辑只发送修改原文，编辑后重画可恢复原描述。H3三段/六段的修改进入描述段，声音字段和顺序保持。设计布局说明改为独立layoutInstruction，旧修改标签仍可读取。
- 正文清洗仅作用于严格Agent媒体执行：真正beginTask绑定本节点信号，图片/视频的准备与提交、Comfy提交使用同一处理范围；请求副本去展示标题/字段前缀/环境音/资产声明，元数据保存在任务详细字段，画布文字不改。普通手动画布不启用清洗。结束finally撤销范围，准备与提交幂等。
- 已保存的原版规划Skill按正文精确匹配从1.0.0定向升级1.1.0；只归一换行，不覆盖用户改写、名称、启停、收藏或绑定，删除项不复活。
- 偏好保存先恢复未触碰字段，保留载入期间新选择；跨HMR串行保存与owner检查阻断旧模块覆盖。对话恢复与偏好恢复分开。总控缺少页面偏好时可从原接受规划恢复角色锁，显式null/空串保持原义。
- 第3级压缩保留相关模型候选及透明/GIF能力、数量/价格依据；只有确实变小时采用。第4级仍超限可将任务schema改为可读取索引；完整模板用法仍由goal.read_capability返回。现有Comfy参数索引保持。
- runner只改创意度拼接顺序，翻译整段后不再混入中文短语；未触碰results/history。制图工坊Skill只记录冻结快照，不拼进生图提示词。
- 界面没有新增控件/布局；首节点内容与成品标题沿原界面呈现，原PromptNode已做三主题和640px窄窗隔离截图；[使用说明](../../../使用说明/MOMO创作助手-使用说明.md)与[表情包说明](../../../使用说明/表情包.md)同步。

## 实测字数与证据范围

| 项目 | 修改前 | 修改后 | 口径 |
| --- | ---: | ---: | --- |
| 首个提示词节点 | 1143 | 127 | 真实狗狗任务，逐字保留原话；684字规划原文移入详细记录 |
| 规划请求 | 65538 | 68301 | 同一已接受规划记录，system与各消息text总字数；当前System/Skill/能力投影重建，原目录/原话/预算/纠正历史不变 |
| 最后保存总控请求 | 52401 | 52401 | 真实第3轮原请求不超限，因此不改写 |
| 同记录模型偏好丢失回放 | 70429 | 52227 | 用原规划真实模型目录重现膨胀，无填充；第4级压缩 |
| 完整能力目录回放 | 110898 | 57989 | 完整schema/模板说明均可继续读取 |

规划请求因加入表情模板完整用法增加2763字，不把另一个受控小样的16784/17212字冒充此真实记录的压缩结果。完整请求含输出schema和JSON转义的大小见[逐段规划测量](planning-request-sizes.json)。总控回放压缩前后每段字数、候选保留与能力读取断言见[prompt-context-replay.json](prompt-context-replay.json)。

第4轮只保存了70535字超限摘要（models19333、taskSchema12295、deliveryEvidence5332），没有保存完整请求。上述70429→52227是第3轮原文加同一真实模型目录重建，不能称为第4轮原请求全文回放。模型候选未按样本或价格特判删除；保留透明/GIF能力与完整模板读取路径。原始夹具未入库、未修改。

## 验收

最终按每项最后一次运行计：47项脚本退出0，11项未通过。前三次定向驱动自身退出1，保留其真实结果；修复后针对性复跑，不把缺夹具、超时或静态预检当作业务通过。所有驱动使用--normal、一次只开一个驱动，实测maxParallel=1。

- tsc：0（最终npm build内执行，前面驱动类型检查也均为0）。
- 最终构建：0，命令为`npm run build -- --configLoader runner --outDir work/build-cache/stk2-a2/dist`，只有既有大chunk提示。
- 最后一次bundle-check：0；43项静态通过、0失败、12不支持静态捕获、13部分覆盖，完整清单见[bundle-check.json](bundle-check.json)。不支持/部分覆盖不代表运行断言通过。
- 预检时间边界：上述唯一一次bundle-check早于最后补的skillCatalog/skillSeeds两个纯模块迁移；随后无新增import/异步入口，实际执行迁移19项、旧迁移21项、Skill合同测试，并补跑最终tsc/build，均退出0；没有重复整轮预检。
- 覆盖登记：0；新增同步处理范围与偏好两个异步helper均有归属说明，没有新增独立生成入口。
- 截图：0；实际PromptNode，light/dark/black及640px窄窗，正文完整、无执行说明；[截图结果](screenshots/result.json)。宽窗改窄窗的最初截图保留旧平移量，最终按窄窗首次加载并检查节点完整可见后重拍；没有据此修改其他worker的画布行为。
- 最初把MOMO_QA_NODE_MODULES设到项目依赖时，浏览器/Canvas测试缺包；随后复用已安装的独立QA运行库（未安装依赖）复跑，图片输出14项、设计来源14项、运行提示及拆件矢量runner均退出0。

| 测试 | 最终退出码 | 结果/限制 |
| --- | ---: | --- |
| `test-agent-capability-prompt-demand.mjs` | 0 | 通过 |
| `test-agent-comfy-recovery.mjs` | 0 | 通过 |
| `test-agent-consistency-prompts.mjs` | 0 | 通过 |
| `test-agent-content-contracts.mjs` | 1 | 缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt |
| `test-agent-content-persistence.mjs` | 0 | 通过 |
| `test-agent-creative-scope.mjs` | 0 | 通过 |
| `test-agent-ctx-capabilities.mjs` | 0 | 通过 |
| `test-agent-ctx-replay.mjs` | 0 | 通过 |
| `test-agent-design-context-dataurl.mjs` | 0 | 通过 |
| `test-agent-design-delivery-lifecycle.mjs` | 1 | 缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json |
| `test-agent-design-validation-rules.mjs` | 0 | 通过 |
| `test-agent-design-variant-rework.mjs` | 1 | 缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261025-design-conversation/native-scope-fixed/actual-result.json |
| `test-agent-explanation-contract.mjs` | 1 | 缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261027-autonomy-native-acceptance/isolated-content-explanation/work/revision27b-fixture.json |
| `test-agent-explanation-review-scope.mjs` | 1 | 缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v12-review-false.json |
| `test-agent-generic-text-body.mjs` | 1 | 缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261028-backlog-completion/native/a1-progress-3.json |
| `test-agent-goal-context-budget.mjs` | 0 | 通过 |
| `test-agent-goal-context-continuation.mjs` | 0 | 通过 |
| `test-agent-goal-context-size.mjs` | 0 | 通过 |
| `test-agent-goal-local-model-scope.mjs` | 0 | 通过 |
| `test-agent-goal-model-context.mjs` | 0 | 通过 |
| `test-agent-goal-prompt-preservation.mjs` | 0 | 通过 |
| `test-agent-h3-full-rework.mjs` | 1 | 缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261025-h3-canonical-repair/canonical-shot2.txt |
| `test-agent-image-edit-rework.mjs` | 0 | 通过 |
| `test-agent-image-output-options.mjs` | 0 | 通过 |
| `test-agent-local-execution-scope.mjs` | 1 | 缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs |
| `test-agent-media-request-execution.mjs` | 0 | 通过 |
| `test-agent-media-text.mjs` | 0 | 通过 |
| `test-agent-plan-resources.mjs` | 0 | 通过 |
| `test-agent-planning-model-context.mjs` | 0 | 通过 |
| `test-agent-planning-output-boundary.mjs` | 0 | 通过 |
| `test-agent-planning-skill-migration.mjs` | 0 | 通过 |
| `test-agent-planreq-capability-negation.mjs` | 0 | 通过 |
| `test-agent-preferences.mjs` | 0 | 通过 |
| `test-agent-prompt-context-replay.mjs` | 0 | 通过 |
| `test-agent-prompt-deliverable-contract.mjs` | 0 | 通过 |
| `test-agent-prompt-hygiene.mjs` | 0 | 通过 |
| `test-agent-rework-cas.mjs` | 0 | 通过 |
| `test-agent-rework-scope-preservation.mjs` | 0 | 通过 |
| `test-agent-rework.mjs` | 0 | 通过 |
| `test-agent-runtime-conversation-guards.mjs` | 0 | 通过 |
| `test-agent-schema-regex-support.mjs` | 0 | 通过 |
| `test-agent-script-skill-migration.mjs` | 0 | 通过 |
| `test-agent-sections-source-priority.mjs` | 0 | 通过 |
| `test-agent-semantic-section-requirements.mjs` | 0 | 通过 |
| `test-agent-skill-contracts.mjs` | 0 | 通过 |
| `test-agent-text-review-upstream.mjs` | 1 | 缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-two-reviews-failed.json |
| `test-canvas-task-runner.mjs` | 0 | 通过 |
| `test-gpt-image-26-runner.mjs` | 0 | 通过 |
| `test-media-prompt-rules.mjs` | 0 | 通过 |
| `test-p13-integ-driver.mjs` | 0 | 通过 |
| `test-p13-integration-runtime.mjs` | 1 | 缺少夹具：G:/Project/momo-wt/stk2-a2/work/build-cache/parts-fixtures/real-20261106/job.fixture.json |
| `test-parts-vector-runner-runtime.mjs` | 0 | 通过 |
| `test-run-chips-runtime.mjs` | 0 | 通过 |
| `test-run-flow-outcome.mjs` | 0 | 通过 |
| `test-run-task-coverage.mjs` | 0 | 通过 |
| `test-scene-runner.mjs` | 0 | 通过 |
| `test-vector-parts-vision-runtime.mjs` | 1 | 浏览器源图解码失败，等待 [data-vr-run] 超时120000ms |
| `test-vector-structure-optimize.mjs` | 0 | 通过 |

逐项退出码与历史驱动状态见[summary.json](summary.json)；实际日志在[logs/](logs/)，已修复的早期失败另存logs/history。

## 主仓需补跑

- `test-agent-content-contracts.mjs`：缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt。
- `test-agent-design-delivery-lifecycle.mjs`：缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json。
- `test-agent-design-variant-rework.mjs`：缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261025-design-conversation/native-scope-fixed/actual-result.json。
- `test-agent-explanation-contract.mjs`：缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261027-autonomy-native-acceptance/isolated-content-explanation/work/revision27b-fixture.json。
- `test-agent-explanation-review-scope.mjs`：缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v12-review-false.json。
- `test-agent-generic-text-body.mjs`：缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261028-backlog-completion/native/a1-progress-3.json。
- `test-agent-h3-full-rework.mjs`：缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261025-h3-canonical-repair/canonical-shot2.txt。
- `test-agent-local-execution-scope.mjs`：缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs。
- `test-agent-text-review-upstream.mjs`：缺少夹具：G:/Project/momo-wt/stk2-a2/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-two-reviews-failed.json。
- `test-p13-integration-runtime.mjs`：缺少夹具：G:/Project/momo-wt/stk2-a2/work/build-cache/parts-fixtures/real-20261106/job.fixture.json。
- `test-vector-parts-vision-runtime.mjs`：浏览器源图解码失败，等待 [data-vr-run] 超时120000ms。

缺少的是本工作区未复制的历史材料，没有访问其他项目或AppData，也没有伪造夹具。主仓应对上列脚本完整重跑；矢量视觉项目保持实际解码失败/超时，未改其门槛。没有跑整套回归、真实GPU/ComfyUI/OCR/网络/付费模型。最终发布、合并与主仓回归不在本worker授权内。

## 修改断言的理由

1. goal-prompt-preservation：旧断言要求原话与规划正文拼在同一节点，改为原话逐字相等、规划详细字段逐字相等、实质分镜独立节点逐字相等且媒体连向成品。换用任务提供的真实狗狗账本；另有明确标注的合成完整分镜验证旧成品不丢。原话12000字与答案超限仍拒绝，规划独立保存不再占原话额度。
2. creative-scope：同样把同节点拼接断言改为源节点原话和planningText两份精确校验；原始回应、资产/动作/音轨约束、Skill范围、已答问题和禁止截断仍逐项检查。最大原话与规划合计超过12000不再是错误，原话自身超过12000仍严格拒绝。
3. image-edit-rework：编辑请求从旧词加保形长说明改为严格等于修改原文；参考图顺序、输出身份、CAS、原attempt/资产/预算、原Runtime及真实runner到服务边界断言保留。普通返工改验原prompt逐字不动、独立修改字段精确匹配。末尾CJS宿主保留真实ESM helper，避免import.meta被抹掉，未改业务断言。
4. rework/rework-cas：原prompt包含追加句改为原prompt精确不变与promptModification精确等于最新修改；补多轮不累加、空prompt保留上游、编辑后重画恢复原词。CAS与保存失败/迟到拒绝不变。
5. h3-full-rework：旧endsWith修改句改为官方字段顺序完整、修改只在描述段、声音原值保持且仅最新一条；历史canonical-shot2夹具缺失，所以该脚本退出1。无夹具的media-text与rework另有六段/三段真实helper回归，并非替代历史专项通过。
6. image-output-options：自写完整prompt再连文字上游有意改为拒绝；新增留空prompt继续消费文字上游的通过断言。SVG图片引用禁令、实际字节/像素29项及全部原生字段边界仍在，最终14组均通过。
7. ctx-replay：原所有断言不改。旧对照从固定基线4752c0ab读取真实压缩器，再关闭需求投影；若用当前新增压缩器作旧对照，它会提前修复超限而不再代表历史版本。依旧真实复现旧请求>60000、新请求≤45000、30轮32任务≤60000，无填充字符或样本特判。
8. skill-contracts、rework-scope-preservation、planning-output-boundary及共享support：AST/白名单补新增只读纯helper，使用真实实现；执行边界继续拒绝。没有把失败断言改弱。
9. preferences：原断言未改，只增加载入前/期间选择、跨HMR旧实例与保存不打断活动对话回归；活动对话新用例正常clear+flush收尾，避免污染后续冷恢复夹具。
10. 覆盖登记仅新增实际出现的同步范围表标记、hydratePrefs和savePrefs两个异步计数与归属说明；覆盖测试的深比较断言没有修改。

11. script-skill-migration只把“其它种子全部1.0.0”细化为规划种子1.1.0、其余1.0.0；所有原脚本迁移断言保留。新增规划迁移19项覆盖基线原文、换行、正文改写、来源、版本、用户元数据、删除与幂等，未调用模型或写入用户状态。

## 改动文件

### 产品代码

- `src/core/agentRuntime/capabilityDemand.ts`
- `src/core/agentRuntime/content.ts`
- `src/core/agentRuntime/designContract.ts`
- `src/core/agentRuntime/designDelivery.ts`
- `src/core/agentRuntime/designObjectProtocol.ts`
- `src/core/agentRuntime/designRecords.ts`
- `src/core/agentRuntime/designSkillContracts.ts`
- `src/core/agentRuntime/goalContext.ts`
- `src/core/agentRuntime/goalModelContext.ts`
- `src/core/agentRuntime/goalSupervisor.ts`
- `src/core/agentRuntime/mediaPromptExecution.ts`
- `src/core/agentRuntime/mediaText.ts`
- `src/core/agentRuntime/plan.ts`
- `src/core/agentRuntime/rework.ts`
- `src/core/agentRuntime/runtime.ts`
- `src/core/agentRuntime/skillContracts.ts`
- `src/core/agentRuntime/skillSeeds.ts`
- `src/core/agentRuntime/textFeedbackScope.ts`
- `src/core/agentRuntime/textReviewContext.ts`
- `src/core/mediaPromptRules.ts`
- `src/core/runControl.ts`
- `src/core/runner.ts`
- `src/core/services/comfy.ts`
- `src/core/services/imageGen.ts`
- `src/core/services/videoGen.ts`
- `src/core/skillCatalog.ts`
- `src/core/stores/agentStore.ts`
- `src/core/studio/imageStudio.ts`
- `src/core/types.ts`

### 测试与登记

- `scripts/qa/agent-test-support.mjs`
- `scripts/run-task-coverage.json`
- `scripts/test-agent-capability-prompt-demand.mjs`
- `scripts/test-agent-creative-scope.mjs`
- `scripts/test-agent-ctx-replay.mjs`
- `scripts/test-agent-goal-prompt-preservation.mjs`
- `scripts/test-agent-h3-full-rework.mjs`
- `scripts/test-agent-image-edit-rework.mjs`
- `scripts/test-agent-image-output-options.mjs`
- `scripts/test-agent-media-request-execution.mjs`
- `scripts/test-agent-media-text.mjs`
- `scripts/test-agent-planning-output-boundary.mjs`
- `scripts/test-agent-planning-skill-migration.mjs`
- `scripts/test-agent-preferences.mjs`
- `scripts/test-agent-prompt-context-replay.mjs`
- `scripts/test-agent-prompt-hygiene.mjs`
- `scripts/test-agent-rework-cas.mjs`
- `scripts/test-agent-rework-scope-preservation.mjs`
- `scripts/test-agent-rework.mjs`
- `scripts/test-agent-script-skill-migration.mjs`
- `scripts/test-agent-skill-contracts.mjs`
- `scripts/test-media-prompt-rules.mjs`

### 规范与使用说明

- `skills/autonomous-task-planning/SKILL.md`
- `docs/使用说明/MOMO创作助手-使用说明.md`
- `docs/使用说明/表情包.md`

证据单独位于docs/qa/stk/stk2-a2/，不含真实图片或整个账本；总体积在交付前检查不超过20MB。未改受其他worker保护的agentEngine、builtin、conversation、stickerPresets、imageCaption、designStore、fingerprint、agentRuntime/store、bridge、boardStore、AgentPanel/agent.css、Rust或两份回归策略文件。

## 复现与临时产物

三主题/窄窗口验收及规划字数测量的脚本保存在 `reproduce/`。从仓库根目录先建立 `work/build-cache/stk2-a2/`，将其中四个文件复制到该目录，设置 TEMP/TMP/TMPDIR 为该 G 盘目录、MOMO_QA_PORT=3040、MOMO_QA_PORT_END=3059，运行 `capture-prompt-playwright.mjs` 或 `measure-planning.mjs`。前者只渲染实际 PromptNode，不启动 MOMO；后者只读本工作区固定基线与已复制账本。QA 运行库只读复用已有安装，不安装依赖。

清理本轮编译产物和浏览器缓存的命令在进程启动前被自动审批策略拒绝，工具理由仅为 `blocked by policy`。没有换命令、工具或权限绕过；没有删除任何目录，释放空间为0。缓存保留在本工作区 `work/build-cache/stk2-a2/`，详情见 [cleanup.json](cleanup.json)。共享依赖、原始夹具及用户应用未清理。
