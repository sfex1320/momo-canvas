# ux-g 集成收尾（2026-11-16）

本轮代码、文档及指定33项测试已完成；**Git索引的两条UU状态未能清除**。没有提交、推送、启动/重启用户软件，未使用外部编码服务或真实模型。只读内置子代理辅助核对共享登记与六项说明，全部修改与验收由本工作区完成。

## 改动文件（本轮追加，未回退ux-a～ux-f）

| 文件 | 修改 |
| --- | --- |
| [AGENTS.md](../../../AGENTS.md) | 仅最上方追加2026-11-16一条，保留已有布局和历史记录。 |
| [docs/使用说明/README.md](../../../docs/使用说明/README.md) | 增加多选、生成参数、编辑入库、导演台与背景修复索引。 |
| [docs/使用说明/多选节点操作.md](../../../docs/使用说明/多选节点操作.md) | 补批量去噪/尺寸结果成组、去重、实际标签与收录失败说明。 |
| [scripts/test-background-repair-runtime.mjs](../../../scripts/test-background-repair-runtime.mjs) | 逐处核对两侧测试后合并临时目录冲突；保留入库与只去细纹用例。 |
| [scripts/test-background-repair-ui.mjs](../../../scripts/test-background-repair-ui.mjs) | 同上，保留新菜单、入库与两方式的界面验收。 |
| [scripts/run-task-coverage.json](../../../scripts/run-task-coverage.json) | AST重建calls/asyncEntries，新增两模块的人工归属理由，不删任何旧键。 |
| [scripts/fixtures/agent-paid-descriptors.json](../../../scripts/fixtures/agent-paid-descriptors.json) | 活动能力快照旧VOSR动作名改为VOSR超分。 |
| [src/core/agentRuntime/capabilityCoverage.ts](../../../src/core/agentRuntime/capabilityCoverage.ts) | 说明本地去噪的多选手动入口与背景两种方式的Agent/MCP边界。 |
| [src/core/multiSelectRuntime.ts](../../../src/core/multiSelectRuntime.ts) | 将稳定批组及来源槽传入现有去噪/尺寸执行器。 |
| [src/core/nodeEdit.ts](../../../src/core/nodeEdit.ts) | 可选组信息贯穿mediaCommand作用域到collectEditResults；原菜单调用不变。 |
| [src/modules/canvas/MultiSelectionToolbar.tsx](../../../src/modules/canvas/MultiSelectionToolbar.tsx) | 设置卡片懒加载，工具条同步；草稿和语言仍由工具条保存。 |
| [src/modules/canvas/MultiSelectionActionCard.tsx](../../../src/modules/canvas/MultiSelectionActionCard.tsx) | 新增按需加载卡片，复用原参数、PopLayer及动作入口。 |
| [scripts/test-node-edit-assets.mjs](../../../scripts/test-node-edit-assets.mjs) | 增加真实收录函数继承批组、去重和实际操作标签的断言。 |
| [scripts/test-ux-a-multi-runtime.mjs](../../../scripts/test-ux-a-multi-runtime.mjs) | 增加批量两入口传同组、不同稳定槽、首张封面的断言。 |
| [scripts/test-p18-w4-bundle.mjs](../../../scripts/test-p18-w4-bundle.mjs) | 增加设置卡片、multiSelectReverse不进入首屏静态依赖的守卫。 |
| [scripts/test-p19-narrow.mjs](../../../scripts/test-p19-narrow.mjs) | 仅在动效相交断言失败信息中增加实际外框，未改断言或等待规则。 |

## 冲突与索引限制

两个冲突区实际都只有TEMP设置：运行测试统一继承本次TEMP、缺省G盘ux-g；界面测试继承TEMP、缺省本测试cache/tmp。逐处合并而非整文件选一侧；测试正文原已自动合并，保留ux-d来源/boardId/deduplicate/收录提示/新菜单断言，以及ux-e实际method/力度/摘要/model/只去细纹界面断言。两份文件当前均无冲突标记。

已核对产品四处：backgroundRepairRuntime按**实际statistics.method**决定标签（无实际去纹统计仍用旧重建标签），同一收录段保留deduplicate与原画布/新像素守卫；BackgroundRepairCard有两种方式且保留逐块保护；NodeEditMenu使用「背景修复」；使用说明解释两方式差别。runtime/UI指定测试均返回0。

尝试执行用户要求的git add时，沙箱明确拒绝：`fatal: Unable to create 'G:/Project/momo智能画布/.git/worktrees/ux-int/index.lock': Permission denied`。Git索引在工作区之外，不在本次可写根；未换工具、权限或索引路径绕过。因此git status仍是两条UU，**不能报告无UU**。需宿主在正常权限下执行：

`git add -- scripts/test-background-repair-runtime.mjs scripts/test-background-repair-ui.mjs`

## 共享清单与一致性

- 使用现有 `test-run-task-coverage --write-inventory` 从实际AST重建并逐项比较：[变更审计](inventory-changes.json)、[实际长任务](inventory/long-task-inventory.json)、[beginTask归属](inventory/begin-task-calls.json)、[异步入口](inventory/async-inventory.json)。新增3个标记恰为multiSelectReverse的beginTask/chatPromptResult和multiSelectRuntime的beginTask；calls与asyncEntries均无删除旧键。异步新增涵盖导演台死配方准备、本地成品收录、nodeEdit收录/保存/分组、矢量采用位图收录及多选运行/保存/反推/卡片回调。反推按nodeId/boardId登记，批量以boardId/global/batchNodes登记并继承每项mediaCommand。
- capabilityCoverage更新本地去噪的手动多选说明、背景两方式排除理由；多选批量执行不伪报为Agent能力。paid-descriptors只更新活动VOSR动作名；额外registry快照测试通过。
- derivedOutputFields：已核对，无需改动；本轮没有新增独立派生输出字段，backgroundRepair/report/reportDetail已有登记。
- test-capability-meta：已核对，无需改动；没有新增助手工具/schema，原1200字系统词增量门槛保留，实测返回0。
- 指定三个旧名称在src与当前使用说明无残留；全仓历史文档、历史成品兼容标签与旧名拒绝断言保留。活动能力fixture已更名。
- 批量去噪/尺寸通过可选assetGroup复用ux-d collectEditResults，不另写一套collect；同批同groupId、按源节点稳定groupSlot、首项封面、deduplicate=true，model仍为本地去噪或实际调整尺寸。单张原菜单调用无额外group，原收录失败不回滚规则保留。
- 添加坞既有11-13记录无需再改，已与ux-c规则一致。多选工具条、运行条、p19窄窗与三主题测试通过；窄窗＋助手打开的多选/添加坞验收未发现遮挡。

## 主包与按需加载

使用任务指定的Vite生产构建命令，配置/报告/dist都指定在本目录before或after。两次构建退出0，报告逐项与实际JS文件字节核对，最后bundle测试退出0。

| 指标 | 前 | 后 |
| --- | ---: | ---: |
| 主包字节 | 1,934,426 | 1,932,290 |
| 静态依赖字节 | 2,309,944 | 2,307,808 |
| 相对2,000,000主包门槛余量 | 65,574 | 67,710 |

主包减少2,136字节。设置卡片改React.lazy，首次工具条显示保持同步；草稿设置留在工具条中，关闭重开不会丢失。multiSelectReverse本来已动态导入，继续保留；运行/保存/批量编辑执行器也仍动态导入。新增bundle守卫确认卡片与反推运行器不在首屏静态依赖。证据：[前报告](before/production-bundle.json)、[后报告](after/production-bundle.json)、[构建日志](after/build.log)、[包门禁](after/bundle-test.log)。

## 验收

`npx tsc --noEmit`：退出0（[日志](tsc.log)）。首次中间态发现提取卡片后NumberInput未用导入，删除该导入后复跑通过。`git diff --check`：退出0（[日志](diff-check.log)）。冲突标记0处；git status仍两条UU，原因见上文（[状态](git-status.txt)）。

以下每项均实际执行，界面端口1900–1932，多选按要求1705；所有进程TEMP/TMP/TMPDIR及缓存/证据在本工作区G盘。[最终结构化结果](final-test-results.json)。

| 命令 | 退出码 | 证据 |
| --- | ---: | --- |
| `node scripts/test-run-task-coverage.mjs` | 0 | [日志](tests/run-task-coverage/output.log) |
| `node scripts/test-background-fit.mjs` | 0 | [日志](tests/background-fit/output.log) |
| `node scripts/test-background-smooth.mjs` | 0 | [日志](tests/background-smooth/output.log) |
| `node scripts/test-background-repair-runtime.mjs` | 0 | [日志](tests/background-repair-runtime/output.log) |
| `node scripts/test-enhance-menu-names.mjs` | 0 | [日志](tests/enhance-menu-names/output.log) |
| `node scripts/test-node-edit-assets.mjs` | 0 | [日志](tests/node-edit-assets/output.log) |
| `node scripts/test-edit-asset-dedup.mjs` | 0 | [日志](tests/edit-asset-dedup/output.log) |
| `node scripts/test-local-edit-landing-assets.mjs` | 0 | [日志](tests/local-edit-landing-assets/output.log) |
| `node scripts/test-multi-select-core.mjs` | 0 | [日志](tests/multi-select-core/output.log) |
| `node scripts/test-multiselect-reverse.mjs` | 0 | [日志](tests/multiselect-reverse/output.log) |
| `node scripts/test-ux-a-multi-actions.mjs` | 0 | [日志](tests/ux-a-multi-actions/output.log) |
| `node scripts/test-ux-a-multi-runtime.mjs` | 0 | [日志](tests/ux-a-multi-runtime/output.log) |
| `node scripts/test-workspace-state.mjs` | 0 | [日志](tests/workspace-state/output.log) |
| `node scripts/test-image-param-support.mjs` | 0 | [日志](tests/image-param-support/output.log) |
| `node scripts/test-ux-b-video-audio.mjs` | 0 | [日志](tests/ux-b-video-audio/output.log) |
| `node scripts/test-director-queue-recovery.mjs` | 0 | [日志](tests/director-queue-recovery/output.log) |
| `node scripts/test-director-reference-capacity.mjs` | 0 | [日志](tests/director-reference-capacity/output.log) |
| `node scripts/test-ux-f-director-recipes.mjs` | 0 | [日志](tests/ux-f-director-recipes/output.log) |
| `node scripts/test-background-repair-ui.mjs` | 0 | [日志](tests/background-repair-ui/output.log) |
| `node scripts/test-ux-f-empty-projects.mjs` | 0 | [日志](tests/ux-f-empty-projects/output.log) |
| `node scripts/test-ux-f-take-details.mjs` | 0 | [日志](tests/ux-f-take-details/output.log) |
| `node scripts/test-capability-meta.mjs` | 0 | [日志](tests/capability-meta/output.log) |
| `node scripts/test-agent-capability-coverage.mjs` | 0 | [日志](tests/agent-capability-coverage/output.log) |
| `node scripts/test-agent-derived-registry.mjs` | 0 | [日志](tests/agent-derived-registry/output.log) |
| `node scripts/test-vector-background.mjs` | 0 | [日志](tests/vector-background/output.log) |
| `node scripts/test-enhance-engines.mjs` | 0 | [日志](tests/enhance-engines/output.log) |
| `node scripts/test-node-edit-assets-ui.mjs` | 0 | [日志](tests/node-edit-assets-ui/output.log) |
| `node scripts/test-multiselect-ui.mjs` | 0 | [日志](tests/multiselect-ui/output.log) |
| `node scripts/test-group-toolbar-runtime.mjs` | 0 | [日志](tests/group-toolbar-runtime/output.log) |
| `node scripts/test-run-chips-runtime.mjs` | 0 | [日志](tests/run-chips-runtime/output.log)；首跑1，见下文 |
| `node scripts/test-p19-narrow.mjs` | 0 | [日志](tests/p19-narrow/output.log)；首跑1，见下文 |
| `node scripts/test-g26-gen-ui.mjs` | 0 | [日志](tests/g26-gen-ui/output.log) |
| `node scripts/test-ux-f-walkthrough.mjs` | 0 | [日志](tests/ux-f-walkthrough/output.log) |
| `node scripts/test-p18-w4-bundle.mjs` | 0 | [日志](after/bundle-test.log) |

首跑说明：run-chips-runtime的纯逻辑断言先通过，浏览器阶段因未提供MOMO_QA_NODE_MODULES返回1；设置现有Playwright依赖路径后完整复跑返回0。p19-narrow首跑19通过/1失败，失败是缩窄1400时的动效相交断言；在其余界面批次结束后单独复跑20/20、退出0；未改产品布局/阈值，仅增强失败信息输出实际外框。首次运行的退出码保留于[test-results.json](test-results.json)，复跑记录[rerun-results.json](rerun-results.json)。没有把首跑失败隐藏为通过。

追加相关检查：node-image-writeback退出0，edit-resolution-compose退出0。两项可选老测试存在工作区夹具缺失：node-edit-chroma-runtime补齐环境后退出1，缺 `docs/qa/parts-workflow-20261104/p9b/before/source/src/core/maskCanvas.ts`；gpt-image-26-markup退出1，缺 `work/build-cache/g26-fixtures/g26-transparent.png`。它们未完成验收、没有伪造或替换历史/真实夹具。日志在[extra](extra/)。这两项不在本次指定33项中。

## 界面证据与兼容

- [多选三主题、缩放及窄窗助手](tests/multiselect-ui/)、[组工具条](tests/group-toolbar-runtime/)。
- [添加坞/运行条/两侧栏及三主题窄窗23张截图](tests/p19-narrow/)、[运行任务真实导航](tests/run-chips-runtime/)。
- [生成参数三主题、视频音频和窄窗38张截图](tests/g26-gen-ui/)。
- [背景两方式三主题与窄窗](tests/background-repair-ui/)、[编辑成品入库](tests/node-edit-assets-ui/)、[高清方式](tests/enhance-engines/)。
- [导演台离线ComfyUI走查](tests/ux-f-walkthrough/)，两路/三路帧、H3配方、死配方、批次停止/取消及空项目归档撤销均有实际结果。

旧画布参数不迁移、隐藏值保留；旧节点缺省和历史成品标签保持。此轮是前端/离线边界验收，没有新增GPU、付费媒体、Photoshop/Illustrator或桌面宿主重建验收。导演台六条待定完整记录在AGENTS.md新条目，未擅自扩展实现。

按项目临时产物规则尝试清理ux-g本轮dist、缓存和tmp目录，执行器在进程创建前返回“rejected: blocked by policy”；没有执行删除，未换命令或工具绕过。构建、缓存、tmp以及报告、日志、清单、截图均仍保留，未影响已完成的验收。首次进入工作区已存在的docs/qa/g26两张图片修改未回退。
