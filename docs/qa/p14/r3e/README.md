# P14-R3e：真实分片后的驱动自测

## 断言调整

- `test-p14-integ-runner.mjs`：将“真实测试分片全部关闭”改为核对策略中恰好启用三个测试，普通档和全速档分别为 visual-scan 4/8、stage-cache 8/34、continuous-gradient-real 10/20。
- 同一自测分别使用普通档与全速档创建真实测试计划，检查队列总数、每个测试连续且唯一的 `#shard-i-of-n` 名称、原测试名和零基分片元数据；保留原有合成调度、分片合并和失败分类检查。
- `test-p13-integ-driver.mjs`：对所有声明分片的测试，按实际档位检查完整分片列表且不允许保留原名；原有需要检查的未分片测试仍须存在且唯一。用内存中的缺片、重复、混入原名和未分片漏测场景确认这些检查会拒绝错误清单。
- 依赖顺序改为要求生产者的全部队列项均位于消费者的全部队列项之前，保留原始测试名的依赖排序检查。
- 原生资源分组、浏览器和 CPU 队列、非独占及计时独占检查均逐项验证；先检查测试确实在清单中，避免按原名查找失败后将 `undefined` 误判为非独占。

## 验证

修正前两份自测分别复现了“不得开启任何真实测试分片”和“continuous-gradient-real 不得漏测”。修正后：

| 命令 | 退出码 |
| --- | ---: |
| `node scripts/test-p14-integ-runner.mjs` | 0 |
| `node scripts/test-p13-integ-driver.mjs` | 0 |
| `node scripts/run-p13-integ.mjs --list > NUL` | 0 |
| `MOMO_QA_SPEED=full` 下运行 `node scripts/test-p13-integ-driver.mjs` | 0 |
| `node --check`（两份自测各一次） | 均为 0 |

测试使用项目内 G 盘临时目录；P14 自测输出中的失败和超时是有意构造并断言的伪测试场景。没有执行整套回归或启动 MOMO。

## 临时目录

本轮临时目录为 `work/build-cache/p14-r3e`，清理前文件合计 3,586,156 字节；已确认目录及其父路径不含链接点，目录内部链接点为 0，主仓 `node_modules` 一级条目为 26。测试结果已汇总于本页。

自动审批在进程创建前拒绝了 `Remove-Item` 清理命令，给出的原因仅为 `blocked by policy`。命令没有执行，本轮临时目录暂留，释放 0 字节；没有换用其他命令绕过拒绝。
