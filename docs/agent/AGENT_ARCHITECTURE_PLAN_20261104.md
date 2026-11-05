# MOMO Agent 架构计划：多代理编排 · 实时画布 · 统一能力注册（2026-11-04）

> 依据用户 2026-11-04 产品决定：运行时/总控模型由本地 27b 改为应用内 Codex 连接（`gpt-6.1-terra`）；允许新建测试画布与测试目标；目标形态对标 MiniMax Designs 式“统一能力 + 自动画布创作”。分工不变：Claude 规划/审查/验收，Codex 实施。

## 1. 结论先行

现有 `core/agentRuntime` 已具备多代理编排的主干，**不重建**，按“补缺口 + 扩能力”推进：

| 愿景 | 现有实现 | 判断 |
|---|---|---|
| 总控编排子代理 | `goalSupervisor`（decompose/append/tool/rework/wait/complete）+ 持久 DAG；任务带 `agent` 角色（supervisor/planner/creative/script/storyboard/production/quality/repair）与 skills | 已有，质量取决于总控模型 |
| 并行/串行调度 | `scheduler` 按依赖执行，`limits.maxParallel`（默认 1） | 已有，默认需放宽 |
| 实时画布操作 | 任务即固定 ID 画布节点（`applyAgentNodes`），原生节点执行并写回；`canvas.arrange`/`assets.*` 工具 | 已有 |
| 统一能力注册 | `core/capability`（`registerCapability`：id/描述/风险/inputSchema/validate/confirm/run/estimate），9 个文件注册约 25 项；MCP 外部工具同入口 | 机制已有，**覆盖面窄** |
| 质量与交付 | lifecycle 质检、交付证据包、原子终提交、同 run 恢复 | 已有，近两日修复多处恢复缺陷 |

## 2. 本轮实测（Codex terra，新画布 `nUXHoIdu`，run `agent_RDlnArHem-LIg9`）

- Codex terra 总控决策质量明显优于 27b：decompose 主动补全遗漏的“插画”要求；append 主动发现剧本带标题/标签不合“只输出正文”，先修订再出图。
- 编剧子代理产出合格剧本（内容审核通过）。
- 暴露并已修复：“只输出剧本正文”被误判为全局仅文字阶段（`content.ts`），导致插画任务被拒。
- 暴露并修复中：续批落图失败后账本留下从未落图的任务 → 真人继续报“任务节点已删除”永久卡住（`runtime.appendAgentGoalTasks`）。
- 小缺口：`stop()` 用 `/用户|取消|暂停/` 判暂停原因，错误文案含“用户”时被误标为 user 暂停。

## 2.1 进展（2026-11-04 01:55）

P0 已合入 6 项修复（范围误判、续批落图一致性及 ready 入口、纯正文合同、提示词交付物合同、Codex 结构化输出）。第三个测试 run 已走通“规划→4 角色子代理落图→审核→有界返工→复审→提示词→生图提交”，生图时 Codex 会员周额度用尽（2026-11-04 14:35 北京时间恢复），停在可恢复状态。待办与恢复入口：`work/agent-runs/20261103-codex-runtime/RESUME.md`。

## 2.2 进展（2026-11-04 03:50，用户授权使用积分后）

新合入 9 项（均 Codex 实施、Claude 审查复跑后合入，主仓 tsc 0）：停止原因显式分类；能力元数据（P2）；Codex 严格 schema 适配与 `uniqueItems` 传输清洗（真实接口复核）；积分续用开关（默认关）与额度预检“确定未派发”恢复；运行卡片接入 Codex 恢复控件；提问作用域 `requirementChange`；视觉审核带上游正文；规划依赖与跨产物一致性提示词。

第四个真实 run `agent_MDzNQm5WWAAC3Y`（画布 FThu-c1t）走通：
- 规划一次通过。
- 剧本、小传首审通过；插画经积分真实生成。
- 带上游审核据实 FAIL，有界返工后构图正确；“无字”仍 FAIL，达返工上限停止。
- 用户对话修改出第3版，复审 PASS。
- 总控按一致性规则发现小传性别冲突，追加 repair 子代理修正。
- 总控问旧版处理（`requirementChange:false`），用 note 标作废，两次 `canvas.arrange` 排版。
- 在 24 次调用预算处停止（budget），差最后 complete 一步。

暴露并记录的缺口：
- 图片局部返工整图重画（修复中：审核 `fixScope` + 以当前图参考编辑）。
- 同一 chat 模型串行（`perModelParallel`=1）。
- `canvas.arrange` preview+apply 各占一次总控调用，24 次预算偏紧。
- 一轮对话只返工一个任务（设计上只用用户原文，多目标修改需拆轮或由总控一致性核对补救）。
- 运行卡片仍把作废旧版列为普通成果。

## 2.3 进展（2026-11-04 08:10）：首个完整自主交付

又合入 9 项：
- 图片局部返工以当前图参考编辑；
- board 级要求不进单图审核；
- 纯媒体目标证据行；
- 中断只读回执不阻断；
- 证据 facts 带审核结论与 S3 时序；
- customMode schema；
- 能力前置失败 `CapabilityPreconditionError`；
- arrange 回显字段；
- 审核 programFacts 与静态动作判定。

run7 `agent_K3uFDk_8yU44o4` 完成全链：规划→积分生图→审核 PASS→排版→总控 complete（13 行 supported）→程序交付报告 complete:true。共 8 次调用，重载后保持完成。

### 2.4 进展（09:35）：混合目标完整交付
run8 `agent_MaLj-qT6mf3Kvs` 完成：剧本 → 与剧本一致的人物小传 → 依据两者的插画 → 排版 → complete（19 行 supported，23/24 次调用）。

同轮又合入 6 项：
- 证据文字行兼收纯正文候选；
- 用户放弃的无回复决定不阻断；
- 证据包执行过程事实；
- 卡片停止按钮；
- 守卫变化类别诊断；
- 交付门自写入竞态。

### P1 已验证（09:40）
- 偏好 `perModelParallel` 已设为 2（用户偏好，可在助手设置中改回）。
- run9 `agent_HhMVsNH7fUjbW4`：同一 Codex 对话模型上两个无依赖文字子代理（短诗、散文）真实并行，重叠 47.5 秒，均首审通过。
- 有共享设定的任务由规划依赖规则串行（见 run8）。

### P1 结论（原分析）
- Codex 文本调用无 conversationId 时每次独立会话，同模型并发在桥层安全。
- `perModelParallel`（偏好 1–2）可设为 2 让同一 Codex 对话模型上的文字子代理并行。
- 待一次真实 run 验证重叠时间后再改默认。

### P3 设计（下一期，未实施）
派生能力（矢量化 `vectorize`、本地放大 `enhanceLocal` 等）以 `goalCallable` 工具接入：
- 工具在指定成功图片任务下游新建确定性 ID 节点并运行原 runner，重入时复用同 ID 节点，不重复建节点。
- 交付证据新增 `derived` 候选（toolReceipt + 资产 + 生命周期审核或本地确定性校验）。
- goal/delivery/对应媒体行可引用 `derived` 候选。
- 本地免费类 `costClass:free-local`；GPU 类需先确认显存/队列空闲。

### P4 设计（下一期，未实施）
`semanticCanvasSections` 从冻结 deliverables 的分区措辞派生分区名，未知措辞走通用 DAG 排版。

## 3. 缺口与分期

| 期 | 内容 | 验收 |
|---|---|---|
| P0 运行时可靠性（进行中） | 范围误判、续批落图一致性、暂停原因误分类；Codex 模型路径（订阅计费、无 jsonSchema 的决策解析）在真实 run 中走通 | 新测试目标从规划→子代理产出→出图→排版→complete 全程无人工数据修补 |
| P1 并行与角色 | Codex 运行时默认 `maxParallel` 2–3、`perModelParallel` 按通道能力；总控观察中显示“可并行的待办”；子代理角色的专业提示词（skills）按角色自动挂载 | 同一目标中无依赖的文字/图片任务并行执行，日志可见重叠时间 |
| P2 能力目录统一 | 在 capability 定义上补“能力元数据”：类别（生成/编辑/排版/资产/导演台/外部）、产物种类、计费类别（本地/订阅/API）、是否落画布；总控观察按类别列出；新增功能只需 `registerCapability` 一处即被 Agent 发现 | 新增一个应用能力（如超清放大）无需改总控/协议即可被规划调用 |
| P3 应用能力接入 | 依次把现有功能以能力形式接入：超清放大、智能矢量、元素拆件、局部重绘/扩图、海报重建、导演台批量（已有部分）；每项带 validate 纯校验声明与本地/订阅/付费分级 | 每项能力有隔离测试 + 一次真实画布调用 |
| P4 语义排版泛化 | `semanticCanvasSections` 目前只认两套固定措辞（script/work）；改为从冻结要求派生分区名，未知措辞走通用 DAG 排版 | 任意“分区：A、B、C”目标得到对应分组 |

## 4. 约束（沿用）

- 不扩已有 run 预算、不重放旧目标、不直接改账本；新测试目标可新建。
- Codex 额度紧张：测试目标保持小规模（1 段文字 + 1 张图 + 排版），复用同一 run 验证恢复。
- 构建/临时文件只在 G 盘；不自动重启用户应用；合入走基线防并发覆盖（`work/agent-runs/*/merge-isolated.mjs`）。

## 5. 恢复入口

执行账本与证据：`work/agent-runs/20261103-codex-runtime/`；上一阶段（M1，本地 27b）见 `work/agent-runs/20261102-m1-resume/RESUME.md`。
