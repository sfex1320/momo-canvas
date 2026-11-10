# P18-G2 验收记录

四项需求已实现；本轮新增单测、卡片验收、类型检查、前端构建和静态预检通过。原有相关测试仍有 12 项未通过，其中 4 项缺夹具、8 项在 9410a9e 基线亦失败，未改动这些旧测试或断言。

## 改动文件

| 文件 | 内容 |
|---|---|
| [docs/使用说明/MOMO自主创作-分区与版本.md](../../../使用说明/MOMO自主创作-分区与版本.md) | 分区、一步排版、选项拒重及旧版本用法 |
| [docs/使用说明/README.md](../../../使用说明/README.md) | 增加自主创作说明入口 |
| [scripts/qa/agent-p18-g2.html](../../../../scripts/qa/agent-p18-g2.html) | 独立验收页面 |
| [scripts/qa/agent-p18-g2.tsx](../../../../scripts/qa/agent-p18-g2.tsx) | 内存账本夹具，隔离浏览器存储及真实画布事务 |
| [scripts/test-agent-p18-g2-ui.mjs](../../../../scripts/test-agent-p18-g2-ui.mjs) | Playwright 三主题、窄窗、旧版定位和真实 Store 撤销验收 |
| [scripts/test-agent-p18-g2.mjs](../../../../scripts/test-agent-p18-g2.mjs) | 40 项本地行为回归，真实模块/能力工厂/总控决定状态机 |
| [src/core/agentRuntime/goalSupervisor.ts](../../../../src/core/agentRuntime/goalSupervisor.ts) | 选项拒重及总控的一步排版提示；校验留在决定模块内 |
| [src/core/agentRuntime/semanticCanvasLayout.ts](../../../../src/core/agentRuntime/semanticCanvasLayout.ts) | 按原文顺序/方向创建普通分区，保留固定节点和原组内部 |
| [src/core/agentRuntime/semanticCanvasSections.ts](../../../../src/core/agentRuntime/semanticCanvasSections.ts) | 泛化真实成果分类、其他区与可重验来源 |
| [src/core/agentRuntime/semanticSectionRequirements.ts](../../../../src/core/agentRuntime/semanticSectionRequirements.ts) | 新增：冻结原文解析、方位/歧义检查、交付行引用映射；英文引用按完整词匹配 |
| [src/core/agentRuntime/workbenchTools.ts](../../../../src/core/agentRuntime/workbenchTools.ts) | apply 无句柄的一次预览并应用；完整预览回执 |
| [src/modules/agent/AgentRunFeed.tsx](../../../../src/modules/agent/AgentRunFeed.tsx) | 旧版本折叠、标记和定位入口；兼容旧展示适配器 |
| [src/modules/agent/agentRunPresentation.ts](../../../../src/modules/agent/agentRunPresentation.ts) | 从完成产出和已采用 note 投影当前/旧版及排版状态 |
| [src/modules/agent/autonomous.css](../../../../src/modules/agent/autonomous.css) | 旧版灰显与折叠区，全部使用既有主题令牌 |

未修改 plan.ts、scheduler.ts、goalDeliveryEvidence.ts、AGENTS.md 或 Rust。原有源文件保留 CRLF；没有安装依赖、提交或推送。

## 结果与前后值

| 检查 | 退出码 | 结果 |
|---|---:|---|
| 新增单测 | 0 | 40/40；分区语法/方位/歧义、任务映射、英文边界、一步安全检查、选项拒重及旧版分组 |
| Playwright | 0 | 三主题真实令牌、7 张截图、360px 无横向溢出、旧版定位；外部请求 0、页面错误 0 |
| 真实 Store 撤销 | 0 | p.apply=1；一次 undo 完整还原，canUndo=false |
| tsc --noEmit | 0 | 使用项目 TypeScript CLI；构建又执行一次 tsc |
| npm run build -- --configLoader runner --outDir work/build-cache/p18-g2/dist | 0 | 产物全部在 G 盘；有既有分块/动态静态混用提示 |
| node scripts/run-p13-integ.mjs --bundle-check | 0 | 静态预检 passed=154、failed=0、unsupported=22、partial=11；不是整套业务回归 |
| 17 项旧 Agent 测试 | 1（汇总） | 5 项退出 0，12 项退出 1；详见下表 |

隔离验收的一步路径仅需 1 次工具调用，原两步路径为 2 次；两者最终节点位置与回执一致。应用仍只提交一次，固定/运行/海报及原组内部保护不变。未用真实模型计时或验证真实总控轮数。

初轮缺失功能红测为 1/33 通过；最终扩充到 40 项全部通过。最终审查补充了待核对候选不算替换、显式其他区合并，以及 A/B/C 和英文多词的完整引用用例。

## 旧测试逐项结果

| 测试 | 退出码 | 结论 | 证据 |
|---|---:|---|---|
| test-agent-arrange-precondition.mjs | 0 | 通过 | [日志](existing/test-agent-arrange-precondition/command.log) |
| test-agent-canvas-layout.mjs | 1 | 基线同样失败（退出 1） | [日志](existing/test-agent-canvas-layout/command.log) |
| test-agent-feed-codex-recovery.mjs | 0 | 通过 | [日志](existing/test-agent-feed-codex-recovery/command.log) |
| test-agent-feed-cost-consent.mjs | 1 | 基线同样失败（退出 1） | [日志](existing/test-agent-feed-cost-consent/command.log) |
| test-agent-feed-known-preflight.mjs | 1 | 基线同样失败（退出 1） | [日志](existing/test-agent-feed-known-preflight/command.log) |
| test-agent-feed-stop-during-continue.mjs | 0 | 通过 | [日志](existing/test-agent-feed-stop-during-continue/command.log) |
| test-agent-goal-decision-abandon.mjs | 0 | 通过 | [日志](existing/test-agent-goal-decision-abandon/command.log) |
| test-agent-goal-decision-correction.mjs | 1 | 基线同样失败（退出 1） | [日志](existing/test-agent-goal-decision-correction/command.log) |
| test-agent-goal-decision-schema.mjs | 1 | 基线同样失败（退出 1） | [日志](existing/test-agent-goal-decision-schema/command.log) |
| test-agent-goal-layout-coverage.mjs | 1 | 基线同样失败（退出 1） | [日志](existing/test-agent-goal-layout-coverage/command.log) |
| test-agent-goal-layout-source-scope.mjs | 1 | 基线同样失败（退出 1） | [日志](existing/test-agent-goal-layout-source-scope/command.log) |
| test-agent-goal-supervisor.mjs | 1 | 基线同样失败（退出 1） | [日志](existing/test-agent-goal-supervisor/command.log) |
| test-agent-run-feed-delivery-view.mjs | 1 | 缺历史夹具 | [日志](existing/test-agent-run-feed-delivery-view/command.log) |
| test-agent-semantic-canvas-sections.mjs | 1 | 缺历史夹具 | [日志](existing/test-agent-semantic-canvas-sections/command.log) |
| test-agent-semantic-work-sections.mjs | 1 | 缺历史夹具 | [日志](existing/test-agent-semantic-work-sections/command.log) |
| test-agent-text-feedback-scope.mjs | 1 | 缺历史夹具 | [日志](existing/test-agent-text-feedback-scope/command.log) |
| test-agent-workbench-tools.mjs | 0 | 通过 | [日志](existing/test-agent-workbench-tools/command.log) |

失败原因：

- test-agent-canvas-layout.mjs：Error: 未授权外部路径
- test-agent-feed-cost-consent.mjs：X [ERROR] No loader is configured for ".md" files: skills/automatic-repair/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/autonomous-task-planning/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/commercial-poster-design/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/poster-reconstruction/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/quality-review/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/script-writing/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/spatial-depth-direction/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/autonomous-task-planning/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/commercial-poster-design/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/quality-review/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/script-writing/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/spatial-depth-direction/SKILL.md?raw
- test-agent-feed-known-preflight.mjs：../../momo智能画布/node_modules/.pnpm/zustand@5.0.14_@types+react_a3512b8d992dde2d26492059a0649316/node_modules/zustand/esm/react.mjs: ERROR: No matching export in "feed-preflight-ports:react" for import "default"
- test-agent-goal-decision-correction.mjs：X [ERROR] No loader is configured for ".md" files: skills/automatic-repair/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/autonomous-task-planning/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/commercial-poster-design/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/poster-reconstruction/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/quality-review/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/script-writing/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/spatial-depth-direction/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/autonomous-task-planning/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/commercial-poster-design/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/quality-review/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/script-writing/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/spatial-depth-direction/SKILL.md?raw
- test-agent-goal-decision-schema.mjs：src/core/agentRuntime/goalSupervisorHost.ts: ERROR: No matching export in "boundary:store" for import "useAgentRuns"
- test-agent-goal-layout-coverage.mjs：src/core/agentRuntime/goalLifecycleHost.ts: ERROR: No matching export in "layout-boundary:G:\\Project\\momo-wt\\p18-g2\\src\\core\\services\\comfy" for import "pingComfy"；src/core/agentRuntime/localExecutionScope.ts: ERROR: No matching export in "layout-boundary:G:\\Project\\momo-wt\\p18-g2\\src\\core\\services\\assetFiles" for import "localAssetPath"；src/core/modelCards.ts: ERROR: No matching export in "layout-boundary:G:\\Project\\momo-wt\\p18-g2\\src\\core\\modelMeta" for import "grsaiGptRoute"；src/core/stores/comfyStore.ts: ERROR: No matching export in "layout-boundary:G:\\Project\\momo-wt\\p18-g2\\src\\core\\services\\comfy" for import "pingComfy"
- test-agent-goal-layout-source-scope.mjs：src/core/agentRuntime/goalLifecycleHost.ts: ERROR: No matching export in "layout-source-boundary:G:\\Project\\momo-wt\\p18-g2\\src\\core\\services\\comfy" for import "pingComfy"；src/core/agentRuntime/localExecutionScope.ts: ERROR: No matching export in "layout-source-boundary:G:\\Project\\momo-wt\\p18-g2\\src\\core\\services\\assetFiles" for import "localAssetPath"；src/core/modelCards.ts: ERROR: No matching export in "layout-source-boundary:G:\\Project\\momo-wt\\p18-g2\\src\\core\\modelMeta" for import "grsaiGptRoute"；src/core/stores/comfyStore.ts: ERROR: No matching export in "layout-source-boundary:G:\\Project\\momo-wt\\p18-g2\\src\\core\\services\\comfy" for import "pingComfy"
- test-agent-goal-supervisor.mjs：X [ERROR] No loader is configured for ".md" files: skills/automatic-repair/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/autonomous-task-planning/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/commercial-poster-design/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/poster-reconstruction/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/quality-review/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/script-writing/SKILL.md?raw；X [ERROR] No loader is configured for ".md" files: skills/spatial-depth-direction/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/autonomous-task-planning/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/commercial-poster-design/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/quality-review/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/script-writing/SKILL.md?raw；src/core/agentRuntime/skillSeeds.ts: ERROR: No loader is configured for ".md" files: skills/spatial-depth-direction/SKILL.md?raw
- test-agent-run-feed-delivery-view.mjs：Error: ENOENT: no such file or directory, open 'G:\Project\momo-wt\p18-g2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-bounded-layout-native-stopped-final.json'
- test-agent-semantic-canvas-sections.mjs：Error: ENOENT: no such file or directory, open 'G:\Project\momo-wt\p18-g2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-note-v13-structured-review-settled.json'
- test-agent-semantic-work-sections.mjs：Error: ENOENT: no such file or directory, open 'G:\Project\momo-wt\p18-g2\work\agent-runs\20261102-m1-resume\fixtures\m1-native-state.json'
- test-agent-text-feedback-scope.mjs：Error: ENOENT: no such file or directory, open 'G:\Project\momo-wt\p18-g2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-note-v13-structured-review-settled.json'

8 项失败已用同一工作区、相同原测试和依赖作基线对照，退出码及主要错误完全相同，见 [基线汇总](baseline-summary.json)。旧测试中硬编码的主仓路径仅映射到本工作区同相对路径；缺失夹具直接 ENOENT，未读取主仓历史证据。适配器和基线注入脚本保存在 work/build-cache/p18-g2；旧测试文件与断言未改。

## 截图与界面

- [云白](ui/light-collapsed.png) / [深空蓝](ui/dark-collapsed.png) / [深邃黑](ui/black-collapsed.png)
- [旧版展开](ui/black-expanded.png)
- [云白窄窗](ui/light-narrow.png) / [深空蓝窄窗](ui/dark-narrow.png) / [深邃黑窄窗](ui/black-narrow.png)

当前成果位于上方，旧版折叠灰显，保留全文与定位。note 只认已采用、明确引用唯一任务的作废标记；失败、在途或待核对的新候选不会推断为已替换。普通 DAG 一步应用与分区来源/未映射/未应用原因均在卡片投影里显示。

## 总控提示及回执

- goalSupervisor.ts:90：提示选项规范化后唯一。
- goalSupervisor.ts:99：优先 apply 无 handle，说明 preview 摘要、冻结分区及 unmet。
- goalSupervisor.ts:138：决定校验阶段拒重，错误反馈要求重发。拒绝而不删选项，保留选择含义与原回执形状。
- 回执 sectionSource.text 为冻结原文句子，deliverableIds 为来源交付行，unmappedNodeIds 列未映射成果；sections[].nodeIds 列每区成员。没有分区要求沿用通用 DAG，有歧义返回 unmet。

## 运行环境与复现

Node v24.14.0；TEMP/TMP/TMPDIR=G:/Project/momo-wt/p18-g2/work/build-cache/p18-g2。MOMO_QA_EVIDENCE 按检查指向本目录下的独立子目录；Vite watch 忽略 work/docs/src-tauri，端口仅 1890–1899。静态预检设置 MOMO_QA_JOBS=10、MOMO_QA_BROWSER_JOBS=6，以满足这 10 个获分配端口。Playwright 使用已有工具运行时，无新增依赖。

直接验收命令为 node scripts/test-agent-p18-g2.mjs、node scripts/test-agent-p18-g2-ui.mjs、tsc --noEmit、上表的 npm 构建与 bundle-check。实际命令、源码 SHA256、截图尺寸和检查退出码见 [汇总 JSON](summary.json)。

早期 PowerShell 入口的无输出检查不计入验收，随后通过记录完整日志的 Node 包装器完成。系统拒绝 WMI 进程查询后已停止该查询；没有通过其它查询或权限方式绕过，没有操作用户 MOMO 进程。

## 主仓后续

请 Claude 在主仓补齐 20261027-autonomy-native-acceptance、20261102-m1-resume 夹具后重跑 4 项缺夹具测试；核对并修复原有测试桩/Markdown loader 后重跑其余 8 项。G1 合并后在主仓执行项目要求的整套回归，复核放大/矢量任务与分区/交付证据联动。本轮未跑真实模型、GPU、OCR/Python、ComfyUI、原生桌面或整套业务回归。
