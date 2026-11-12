# P19 sections2：按用户原话解析分区

基线 `562f44cb`（snap13，已含相邻引号列表修复）。本轮只在 `G:/Project/momo-wt/p19-sections2` 工作，未提交或推送。

## 处理与取舍

`parseFrozenSemanticSections` 逐句定位冻结清单的原文范围，区分用户原话与对话追加要点。`full-goal` 和 `delivery` 横跨两段，不能把整条交付项统一归为某一种来源。同一片段出现多次时，优先在原文中确实结束的完整片段，避免把补充句误匹配到用户列表的前半截。

用户原话有分区要求时，名称、顺序和方向由原话决定；补充句无论一致、有歧义或冲突，都保留为去重的 `notes`，不新增阻断或方向约束。原因是追加标题明确承诺“不得覆盖上面的原始需求及禁止约束”。原话本身的歧义、数量不符、重复名称和相互冲突仍阻断；原话没有分区时，补充句继续使用原有严格规则。非 `original-goal` 或找不到原文的条目始终拒绝。

追加分隔符移到纯模块 `goalSource.ts`，对话编译与解析共用同一常量，包含原有换行，行内提及同名标题不会触发切分。新任务同时保存经核验、脱敏的 `originalUserGoal` 前缀，包括没有补充句的情况；前缀随后不可添加、删除或改写。这可以保护用户自己写入完整同名分隔符的情况。历史记录不追补字段：一个完整分隔符沿用旧对话编译约定；多个完整分隔符无法证明来源时，整段保守严格解析。历史单一完整分隔符若恰好是用户原文，与旧系统追加的文本本身无法区分；新记录用独立前缀消除该信息缺口。

`validationMode: historical` 不执行新的分区求值，也不改写旧清单或旧回执。新排版会重新计算来源，不把历史失败记录改成成功记录。

界面无变化：继续使用已有排版入口、状态与详细记录，不增加控件或移动布局。`notes` 沿来源分类进入 preview、apply 的 `receipt.sectionSource`，以及未满足结果的详细 JSON。使用说明已补充分区优先级与查看说明的方法。

## 改动文件

- `src/core/agentRuntime/semanticSectionRequirements.ts`：来源分层与严格校验保留；没有继续扩充模型改写措辞的语法。
- `src/core/agentRuntime/goalSource.ts`：共享追加边界、用户前缀校验及历史兼容。
- `src/core/agentRuntime/conversation.ts`、`runtime.ts`、`goalPlan.ts`、`src/core/types.ts`：新对话捕获前缀，初始状态保存，读取与状态迁移时核验。
- `src/core/agentRuntime/semanticCanvasSections.ts`、`semanticCanvasLayout.ts`、`workbenchTools.ts`：说明进入现有排版详细记录。
- `scripts/test-agent-sections-source-priority.mjs`：32 项来源、歧义、冲突、防误判、不可变与历史读取检查，无端口监听。
- `scripts/fixtures/p19-sections-source-priority.json`：run7、run8 各 24 条完整冻结要求的脱敏投影；保留原文关系与历史拒绝信息，匿名画布/节点，省略执行、模型、会话、账户、媒体、路径和时间。
- `scripts/test-agent-derived-sections.mjs`：增加 run8 冻结清单的真实工具离线 apply、成员归属、详细说明与重复排版不套组检查。
- `scripts/test-agent-conversation-attachments.mjs`：接入真实共享常量模块，扩充原 create 用例，覆盖有/无补充和保存成功/失败四种组合。
- `docs/使用说明/Agent本地派生能力.md`：补充分区使用说明；本目录保存验收证据。

## 实测与证据

| 项目 | 基线 / 修复前 | 本轮结果 |
| --- | --- | --- |
| run7 原始文件冻结清单 | snap13 已可解析三区，`unmet=0`、无 notes | 三区，`unmet=0`、1 条补充说明 |
| run8 原始文件冻结清单 | 可列出三区但 `unmet=2`，无法 apply | 三区，`unmet=0`、2 条补充说明 |
| 新增来源测试 | 首次 17/28 通过，退出 1；初次实现 27/28，发现片段误归因 | 修正定位并补充 4 项边界/历史检查后 32/32，退出 0 |
| 离线派生分区 | 原有 141 项 | 142/142，run8 恰好 3 个顶层组、0 个嵌套组；再次 apply 节点与组完全一致 |

`baseline-replay.json` 使用 `git show 562f44cb:…` 在内存中加载旧解析器，只读回放两条原文件，没有回滚工作区。`direct-real-replay.json` 是本轮解析器直接读取两条原文件的结果，SHA-256 前后一致：run7 为 `4ef7c5901d77ac3301817b33b3f3e9894c5befca321259714299536eb614ab36`，run8 为 `622f7518fd00d37aadb1f58880efc7e184533be08a409adf5d69ce1ef404d63a`。

模拟 apply 只将 run8 的冻结清单放入现有离线派生宿主。沿用既有 run3 合同投影：旧放大记录缺 `derived-upscale`，仅在测试副本中用已保存的 849→3840 尺寸调用生产检查补足；截断矢量正文只在副本中重算输出指纹。未访问快照列出的 AppData、4096×4096 原产物或 35 对象矢量文件，不把这次布局验证写成重新验收了那些原产物。

既有业务断言和门槛没有降低。附件测试唯一需要调整的宿主是新增真实 `goalSource` 导入；原保存/失败/选区/撤销断言保留，并新增原话与编译目标的精确断言。派生分区测试只增加 run8 用例，未改旧断言。首次来源测试发现的片段误归因通过修改生产定位修复，原失败输入与断言保留。

## 测试退出码

| 命令 | 退出码 / 结果 |
| --- | --- |
| `node scripts/test-agent-sections-source-priority.mjs` | 0；32/32，网络 0 |
| `node scripts/test-agent-sections-quoted-list.mjs` | 0；139/139，网络 0 |
| `node scripts/test-agent-derived-sections.mjs` | 0；142/142，网络 0 |
| `node scripts/test-agent-canvas-layout.mjs` | 0 |
| `node scripts/test-agent-p19-layout.mjs` | 0；31/31 |
| `node scripts/test-agent-p19-layout-ui.mjs` | 0；三主题及窄窗口，浏览器错误/外部请求均 0 |
| `node scripts/test-agent-arrange-precondition.mjs` | 0；33/33，网络 0 |
| `node scripts/test-agent-goal-supervisor.mjs` | 0；27 项 |
| `node scripts/test-agent-conversation-attachments.mjs` | 0；16 项，真实模型/应用调用均 0 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0；561 passed、0 failed、182 unsupported、90 partial；533.764 秒 |
| `npx tsc --noEmit` | 0；打包预检后独立运行 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-sections2/dist` | 0；Vite 20.35 秒；保留原有大 chunk 提示，未改阈值 |

静态预检不执行测试业务；unsupported、partial 保留驱动原有含义，不代表相关业务断言通过。`bundle-check.json` 保留逐项状态、检查数、错误、限制与原报告哈希，重复输入列表缩为数量和哈希。首次预检因只设置 `MOMO_QA_PORT_START` 而未设置驱动实际读取的 `MOMO_QA_PORT`，端口预检退出 1，未开始打包；同时设置两者及 `MOMO_QA_PORT_END` 后全速完成。未改驱动或策略。

额外尝试的三个历史场景因缺夹具退出 1，均未进入业务断言，不算通过；请主仓补跑：

| 测试 | 缺失的工作区相对路径 |
| --- | --- |
| `test-agent-semantic-canvas-sections.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json` |
| `test-agent-semantic-work-sections.mjs` | `work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json` |
| `test-agent-conversation-review-resume.mjs` | `work/agent-runs/20261017-t16-unattended/round-2/second-storyboard-rejection-before.json` |

`arrange-precondition` 所需 run6 从本工作区只读 `agent-native-fixtures/agent-runtime.json` 原样提取，未改任何字段；来源哈希与相等核验见 `arrange-fixture-provenance.json`。没有从其他项目或用户 AppData 补取缺失快照。

已有组件回归截图：[云白](screenshots/light-before-after.png)、[深空蓝](screenshots/dark-before-after.png)、[深邃黑](screenshots/black-before-after.png)、[窄窗口](screenshots/light-narrow-before-after.png)。截图是原有离线布局组件回归，run8 的来源优先级由工具宿主回放验证。

全部临时目录、构建和证据先写本工作区 G 盘；QA 运行端口限 2620–2639，新测试没有写死端口。未修改 Rust、依赖、AGENTS、Codex 输出 schema/Codex 测试、预期失败登记或排除策略，无登记增删建议。

未执行整套回归、真实网络/付费模型、真实 GPU/ComfyUI/OCR/Python 或原生 MOMO，也未启动或重启 MOMO。主仓合并后仍需整套回归、补齐上述历史场景，并新建真实画布走一次最后的排版与 complete；本轮离线结果不替代真实会员执行链路。

## 清理限制

证据已归档，本目录约 1 MB，低于 20 MB。清理预检确认 30 个本轮输出目标共 36,793,086 字节，无链接点，全部处于本任务临时目录内，并明确排除 `real/`。随后自动审批拒绝了递归删除命令，返回 `blocked by policy`，命令未执行；没有改用其他命令、工具或权限模式绕过。实际释放空间为 0，编译/测试缓存保留，详见 `cleanup-plan.json`、`cleanup.json`。需主仓或沙箱外后续清理这些输出，保留原始 run7/run8、只读 native fixtures 和仍被测试引用的 run6 快照。
