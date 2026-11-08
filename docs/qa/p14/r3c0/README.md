# P14-R3c0：优化视觉扫描分片

仅修改目标扫描脚本和它在策略中的条目；工作区起始已有的其他改动保持不动。R3a README 在此工作区缺失，协议以现有 scripts/qa/shard.mjs 及 run-p13-integ.mjs 的分片展开、结果读取逻辑为准。

## 改法与覆盖

- 原矩阵共 32 例：8 张图 × cutout/stacked × default/auto；保持原样本顺序与 --sample 行为。展开为稳定 case id（sample-layering-gradient），按零基序号取模调用 shardCases。
- 普通档 4 片（每片 8 例），全速档 8 片（每片 4 例）。无分片变量仍跑原 32 例；--sample 仍跑所选图的 4 例。
- 每片断言完整矩阵计数和标识唯一，再用 shardCases 枚举本分片数下所有标识，排序后严格比较并集；这里只枚举标识，不执行其他分片。末尾断言完成行数和报告逐项匹配本片分配。
- 源码指纹、API 准备与廉价覆盖检查每片执行，便于各片独立复现；duck 的完整入口等价检查仍属于 duck-cutout-default，随该用例唯一执行。
- case-results.json 写入 MOMO_QA_OUT（未指定时使用现有证据目录），逐例持久化 passed/failed 与错误；原质量失败继续收集，末尾仍断言失败清单为空，运行异常仍抛出。
- 可见块差阈值 48、核心像素上限 max(16, 面积×0.00002)、容差 1、叠放对象/锚点预算及原业务断言完全不变。

## 计划与验证

1. 核对原循环与现有分片/报告协议。
2. 添加稳定矩阵分片、并集检查与逐例报告；只声明此测试普通 4 / 全速 8 片。
3. 语法与驱动规划检查后，仅实跑全速第 8/8 片（INDEX=7，COUNT=8），核查结果和退出码。

node --check 两文件退出 0。驱动 createPlan 仅规划目标测试，普通/全速展开为 4/8 项，均在 cpu 并行通道，检查退出 0；详见 plan-check.json。临时规划自检最初误写通道名 offline，退出 1；核对驱动后改为真实通道名 cpu，重跑通过，未改项目代码规避检查。未运行整个驱动回归。

## 耗时

串行基线由任务提供为 1109 秒（本轮未重跑）。用已有 32 例 optimizationMs 作相对权重，并按 1109 秒归一化，估算普通档最慢片约 330.7 秒，全速档最慢片约 224.4 秒；这是估算，忽略并发竞争、初始化与调度开销。全速第 8/8 片历史优化核权重最短；本次实跑 **157.282 秒（2 分 37.282 秒），退出码 0，4/4 通过**，小于 4 分钟。该片按历史权重曾预估 53.4 秒，说明优化核权重会漏掉前序管线耗时；各档估算仅供参考，不能当作最慢片达标或并行实测。

所有分片的完整实跑、并行墙钟和合并验证留给主仓，本轮不运行。

## 本次单片实测

环境均为本进程设置，所有缓存、临时文件和输出位于当前工作区的 work/build-cache/p14-r3c0/shard-7-of-8；MOMO_QA_PORT=1620（此脚本不启动服务）。

```powershell
$run = Join-Path $PWD 'work/build-cache/p14-r3c0/shard-7-of-8'
$env:TEMP=$run; $env:TMP=$run; $env:TMPDIR=$run
$env:MOMO_QA_CACHE=$run; $env:MOMO_QA_EVIDENCE=$run; $env:MOMO_QA_OUT=$run
$env:MOMO_QA_SHARD_INDEX='7'; $env:MOMO_QA_SHARD_COUNT='8'; $env:MOMO_QA_PORT='1620'
node scripts/test-vector-optimize-visual-scan.mjs
```

| 用例 | 结果 |
| --- | --- |
| duck-stacked-auto | passed |
| board-2-stacked-auto | passed |
| qihang-stacked-auto | passed |
| newyear-stacked-auto | passed |

- [case-results.json](case-results.json)：原 MOMO_QA_OUT 报告副本，4 个唯一 case、全部 passed。
- [run-result.json](run-result.json)、[test.log](test.log)：实际进程总耗时、退出码与标准输出。
- [visual-scan.json](visual-scan.json)：原逐例质量指标，失败清单为空。
- [contract-check.json](contract-check.json)：样本顺序、逐例业务块逐字节相同及 CRLF 检查，退出 0。
- [summary.json](summary.json)：验证范围与局限；未跑其余分片、整套回归、Rust 或构建。

基线检查使用 G 盘任务临时索引和对象目录运行 git add / diff --cached 7821f799 / 按路径 reset，实际工作树索引未动；与基线树相比仅本任务脚本、策略条目和证据 README 有文本差异。JSON 和日志按仓库既有忽略规则保存在本证据目录。

清理：删除本次 work/build-cache/p14-r3c0 临时目录的操作被自动审批审查拒绝，原因仅为 blocked by policy；未切换命令绕过，目录保留。详见 [cleanup.json](cleanup.json)。
