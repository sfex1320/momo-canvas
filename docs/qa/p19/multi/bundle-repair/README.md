# 最终bundle两项失败修复

原全量bundle为515 passed / 2 failed / 181 unsupported / 85 partial，退出1。两项真实错误均为旧离线用例的assetFiles桩缺assetsDir导出，源头是 `goalLifecycleHost.ts` 新增只对parts任务执行的导出文件检查分支动态加载 `multiStepParts.ts`，使旧图片生命周期用例静态链接了其从未执行的拆件/分层/Comfy依赖。

最初试补assetsDir为明确throw边界，定点复验继续揭示Comfy桩缺analyzeCaps（保存在first-probe-errors.json）。因此最终撤掉这一额外扩展，直接在原用例的隔离模块清单中为新拆件文件检查增加fail-closed边界：`inspectAgentPartsFile`一旦误调用立即抛错，不返回通过或伪造检查结果。新拆件文件S3由本轮新能力测试承担；旧两项保留其原生命周期/交付门断言。

最终只改：

- `scripts/test-agent-goal-board-criteria.mjs`，增加一行multiStepParts隔离桩。
- `scripts/test-agent-goal-complete-race.mjs`，增加同一行隔离桩。

逐文件与HEAD比较：去掉新增桩行后源码完全相同（只规范化换行作比较），所有既有断言未改，原CRLF保留。没有修改生产、调度器、新多阶段测试或排除登记。

实际定点命令：

`node scripts/run-p13-integ.mjs --bundle-check --family=agent test-agent-goal-board-criteria.mjs test-agent-goal-complete-race.mjs`

最终退出0：2 passed / 0 failed / 0 unsupported / 0 partial，290ms。使用family筛选以避免驱动额外追加其他家族冒烟；没有再次执行整套bundle。完整定点结果在bundle-check/summary.json，精简命令/源码SHA/断言未变证明在summary.json。

本工作区缺两项原历史JSON夹具，未制造替代夹具，也未将打包通过称作业务断言通过。实际运行的既有测试仍需在主仓补齐历史夹具后按主流程执行。无网络、真实模型、ComfyUI、OCR、GPU或App连接；全部缓存和TEMP/TMP/TMPDIR在当前工作区G盘。