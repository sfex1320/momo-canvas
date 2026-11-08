# P14-R3c 可见块扫描分片

工作区 `G:/Project/momo-wt/p14-r3c`，输入树 `7821f79969dc9542a935fed4a24a13d42d230127`。本轮本人实施，不使用其他 Agent，不提交或推送。未找到单独的 CLAUDE.md 或 p14-common.md，通用约定按本轮消息全文执行。

## 计划和边界

- [x] 将原 8 张图 × 2 种 layering × 2 种 gradient 展平为稳定有序的 32 项，保留原 case key。
- [x] 用 R3a shardCases 按序号取模，普通 4 片、全速 8 片；无分片变量时仍跑全部矩阵或原 --sample 子集。
- [x] 保留原业务断言、数值门和退出码规则，逐项输出 case-results.json；证明分片覆盖不重不漏。
- [x] 仅运行全速档的一个较短分片，保存耗时和退出码；其他分片和完整回归留给主仓。

原 sources 列表用于源码哈希，并非用例维度；真正矩阵是 samples × layering × gradient。初始化、编译 API、源码哈希及矩阵完整性检查每片都执行，保证每个进程可独立运行且证据自洽；这部分成本小于真实图像管线。小鸭 cutout/default 的完整入口对照仍跟随其原用例，只在负责该用例的分片执行一次，未移动或删除。

先落地核心改动和本记录，再运行一个真实分片。无分片变量的完整矩阵不在本轮重跑，使用结构与断言对照核验其等价性。

## 分区和实测选择

case id 继续使用原 `sample.id-layering-gradient`，顺序为原 samples 顺序，其内 cutout/stacked，再内 default/auto。每片通过 `shardCases(allCases)` 选取序号模 count 等于 index 的项。普通 4 片每片 8 项；全速 8 片每片 4 项。

运行时检查完整池仍有 32 项、id 唯一、全部模分区并集等于原池、本片实际 helper 结果等于对应分区。另独立解析基线及当前测试，验证原 samples/sources/budgets 不变，原逐用例业务代码段逐字不变，无分片顺序与旧循环一致，各 --sample 仍为原 4 项；用真实 shardCases 枚举两个档位的所有索引，只检查用例名单而不执行图像管线，验证各自恰好覆盖 32 项且无重复。R3a createPlan 的 4/8 项展开也已通过。见 [partition-check.json](partition-check.json)。两文件 `node --check` 均退出 0。

报告始终写到 `$MOMO_QA_OUT/case-results.json`（未指定 OUT 时使用原证据根），零项写 `[]`。原软失败记录原样保留在 failures，并转为对应 case 的 failed；硬断言异常记录 case 后照常抛出，退出语义不变。未登记或掩盖任何业务失败。无分片时原 32/4 行完整性断言及失败数组断言仍在；分片时额外检查本片执行行数。

本轮只运行零基 **index=7 / count=8**，即显示编号第 8 片，不加 --sample，包含：duck-stacked-auto、board-2-stacked-auto、qihang-stacked-auto、newyear-stacked-auto。选择依据为工作区已有的 `docs/qa/p13/p13-optguard/visual-scan.json`：这一片历史 optimizationMs 合计 29,991.6643ms，是 8 片中最小值。该指标只覆盖优化阶段，不能当作完整用例耗时。

## 各档墙钟估算

主仓给定完整串行时间 1109 秒。下表用历史 optimizationMs 在 32 项中的占比分摊该总时间，再按实际模分区求最大分片成本；假定所有分片同时占到槽，不计初始化重复、其他测试争用及负载变化。它是有条件的估值，不是已验证提速或最长片保证。

| 档位 | 片数 / 每片项数 | 理想均分 | 按历史占比估算最慢片 / 墙钟 |
| --- | --- | --- | --- |
| 普通 | 4 / 8 | 277.25秒 | 330.70秒（约5分31秒） |
| 全速 | 8 / 4 | 138.625秒 | 224.35秒（约3分44秒） |

全速 8 片在驱动的 12 个总槽内；普通 4 片在 6 个总槽内。依赖准备和其他测试占槽可能延后分片起跑。完整并行墙钟及“每片约4分钟内”仍待主仓合并后实测；本轮只证明一个分片的实际结果。

## 主仓整合注意

本工作区的 `test-p13-integ-driver.mjs:15` 仍要求原始脚本名直接出现在 plan.tests，分片后该处须按 baseScript / 分片项核对；`test-p14-integ-runner.mjs:277` 仍保留 R3a 阶段“真实测试未开分片”的断言。它们与本轮启用分片后的策略已不一致。按任务边界未改动或执行这些测试，请主仓整合 R3b–R3d 时一并更新此两处清单断言。

## 唯一一次真实分片实测

`MOMO_QA_SHARD_INDEX=7 MOMO_QA_SHARD_COUNT=8`，无 --sample，执行 `node scripts/test-vector-optimize-visual-scan.mjs`。TEMP/TMP/TMPDIR 与 CACHE 都设在本 worktree 的 `work/build-cache/p14-r3c`，OUT/EVIDENCE 指向其 out 子目录，MOMO_QA_PORT=1610；本测试用本地 Canvas，不启动 Vite、浏览器或网络服务。

实测 **167,158ms（2分47.158秒），退出码 0，4/4 passed**。case-results 与原 visual-scan 的 id、项数、结果一致，失败数组为空，四份真实 SVG 均已生成并记录大小和 SHA-256。运行后再核源码哈希，仍与报告一致。见 [case-results.json](case-results.json)、[visual-scan.json](visual-scan.json)、[日志](shard-7.log)、[汇总](summary.json)。

| 用例 | 核心差异像素 / 原上限 | 结果 |
| --- | --- | --- |
| duck-stacked-auto | 0 / 16 | passed |
| board-2-stacked-auto | 0 / 16 | passed |
| qihang-stacked-auto | 0 / 121.6512；对象8、锚点121，原预算保持 | passed |
| newyear-stacked-auto | 35 / 165.53984 | passed |

本片实测比仅按优化阶段占比分摊的约 53.45 秒明显更长，表明该占比不能准确预测整条流水线。前述各档估算仅作为初始粗估；这一次验证没有证明所有全速分片都能在4分钟内完成，也没有证明它是按完整耗时最短的分片。没有据此修改质量门或按样本调整执行逻辑。其他真实分片、完整矩阵及整套回归均未跑，由主仓完成完整时间与覆盖验收。

相对输入树核对了 1,922 个脚本和产品文件，实际变化只有目标测试与策略文件；896 个 src/src-tauri 产品文件未变，两个辅助文件未变，原 CRLF 保留。见 [scope-check.json](scope-check.json)。未提交、未推送、未安装依赖，未运行付费模型或 MOMO。

## 清理

证据目录约 32KB。已检查本轮 G 盘临时目录：14 个文件、2,034,925 字节、0 个链接点，scripts/src/tools 没有引用该任务临时目录；共享 node_modules 一级条目数为 26。

**自动审批拒绝了本轮 Remove-Item 清理命令，返回 `blocked by policy`，未提供更细原因。CreateProcess 阶段失败，整条命令未执行；已停止清理，没有换工具、命令或权限绕过。** 临时文件约 1.94MiB 暂留，释放 0 字节。见 [cleanup-result.json](cleanup-result.json)。
