# P18-G2fix 验收记录

工作区：`G:/Project/momo-wt/p18-g2fix`。基线树：`28b69072c55ab16c1e6a8f232872f6d00ca57df5`。本次由当前 Codex 直接完成，未调用其他 Agent，未提交或推送。

## 修复与文件

- `src/core/agentRuntime/semanticSectionRequirements.ts`：增加“整理成/整理为/分成/分为 + 引号或书名号列举 + 数量 + 分区/栏/列/组”，同序同名冻结要求沿用合并规则；数量、顺序、方向冲突仍拒绝。泛称要求的原判断保持逐字不变，留给 W16f 合并。
- `src/core/agentRuntime/semanticCanvasSections.ts`：custom 分支采用派生输出指纹，并要求 `agentDerivedEvidenceCurrent` 通过；来源分区只收纳本轮任务 inputs 引用的既有图片，来源记录为 `run-input-node`。本轮任务及成功复用工具创建的节点不能冒认来源。输入换源、引用变化和派生证明失效均使旧分区验证失败。
- `semanticSectionRequirements.ts` 的任务映射排除来源分区；明确引用优先，派生任务无唯一引用时按放大/高清/超清/超分或矢量/SVG 唯一匹配兜底，不能唯一确定时保留 records 并列出节点。
- `src/core/agentRuntime/workbenchTools.ts`：语义排版传 names/groupTitle 在任何写入前抛 `CapabilityPreconditionError`，总控返回 blocked；错误及工具 description 明示“分区由任务来源派生，请去掉 names/groupTitle 直接调用”。普通排版仍可使用命名参数。
- `scripts/test-agent-derived-sections.mjs`：真实快照重放、列举解析、来源排除、派生证据失效、归属兜底、实际应用/逐成员校验、总控 blocked 与零写入测试。
- `scripts/test-agent-p18-g2.mjs`：旧夹具把本轮 imageGen 产物当作原图，与本次来源规则冲突。改为既有 image + 两项任务 inputs 引用；保留原 40 项对中间产物、交付引用、歧义、回执及版本的覆盖，未放宽断言。
- `docs/使用说明/MOMO自主创作-分区与版本.md`：同步入口、措辞、来源规则、派生证明和参数纠正说明。

`verifySemanticCanvasSections` 未修改，script/work 分支规则未修改。既有 script 来源戳与基线逐字一致的测试通过。

## 真实快照及前后结果

只读夹具为 `work/build-cache/p18-g2fix/real-run3.json`，SHA-256 见 [summary.json](summary.json)。测试没有读取快照里记录的 AppData 资产路径。

快照把 SVG 正文截断，原始输出指纹无法由该短文本重算。测试只在内存副本中重建 vectorize 任务、最新 attempt、派生证明的三处输出指纹，保留原任务身份、输入签名、资产 SHA 和全部检查。放大节点无需适配。适配前后指纹写入 [derived-sections.json](derived-sections.json)；磁盘夹具哈希在测试结束再次核对。

| 项目 | 修复前记录 | 修复后快照重放 |
| --- | --- | --- |
| 真实排版 unmet | 8 条，含措辞及三类成员缺失 | 0 条 |
| 原图 | 没有可证明成员 | `n_4YNqyt-1`，`run-input-node` |
| 放大 | 没有可证明成员 | `agent_bIbCqk1iS7C0Ix_upscale_4k` |
| 矢量 | 没有可证明成员 | `agent_bIbCqk1iS7C0Ix_vectorize_original` |
| names 预览 | 真实历史记录 unknown | 真实工具信封 precondition → 总控 blocked，0 次写入 |
| 一步应用 | 未应用 | 1 次事务，逐成员来源验证通过 |

三个请求分区均有唯一正确成员；既有质量报告便签继续归入“其他”，不丢失节点。回执、成员来源及四种参数拒绝结果见 [derived-sections.json](derived-sections.json)。本次不改写历史 unknown，不恢复真实 run，不发起生成。

## 检查

TEMP/TMP/TMPDIR 统一为工作区 `work/build-cache/p18-g2fix`，MOMO_QA_EVIDENCE 为其各测试独立子目录；npm 本次缓存也位于该 G 盘目录。未安装依赖，未使用 QA 端口。

| 命令 | 结果 | 退出码 |
| --- | --- | --- |
| `node scripts/test-agent-derived-sections.mjs` | 135/135，网络/模型调用 0 | 0 |
| `node scripts/test-agent-p18-g2.mjs` | 40/40 | 0 |
| `node scripts/test-agent-workbench-tools.mjs` | 能力信封、来源及布局 CAS 通过 | 0 |
| `node scripts/test-agent-arrange-precondition.mjs` | 33/33 | 0 |
| `node scripts/test-agent-semantic-canvas-sections.mjs` | 109 项通过 | 0 |
| `node scripts/test-agent-semantic-work-sections.mjs` | 34/34 | 0 |
| `npx --no-install tsc --noEmit` | 无类型错误；npm 提示已有 store-dir 环境配置警告 | 0 |
| `git diff --check BASE_TREE -- src scripts docs` | 无空白错误 | 0 |

首次新测试在修改生产代码前为 12 通过、122 失败，退出 1；修复后最初 134 项全通过，最终补充多重文字引用的唯一种类兜底用例后为 135 项全通过。原 G2 夹具与新来源规则冲突时的 5 项失败及修正理由已保留在日志。各命令输出保存在 `logs/`，汇总见 [summary.json](summary.json)。

## 验证边界

界面结构和样式无变化；沿用创作助手运行卡片已有的分区来源、未映射数量及失败原因展示，新增纠正提示通过工具错误返回。未启动 MOMO，未做桌面、三主题或窄窗口截图。

按本次指令未运行 bundle-check、整套回归、Rust、GPU、ComfyUI、OCR/Python 或付费模型。主仓合并后可补验完整真实 run 排版链路及常规整套门禁；本次证据只证明截断快照上的语义归属、账本守门和内存画布事务，不证明原文件字节或真实桌面流程已复验。

清理：已尝试删除本次测试临时产物，命令在执行前被自动审批策略拒绝（`blocked by policy`，没有更具体原因）。释放空间 0 字节；`work/build-cache/p18-g2fix` 下的临时产物及夹具保留，未使用其他命令或工具绕过。证据 JSON/日志按现有仓库忽略规则保留在本工作区。
