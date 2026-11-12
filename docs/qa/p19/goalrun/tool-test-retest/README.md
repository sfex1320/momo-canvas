# 隔离测试对接理由

首批六项的原家族失败来自新增的可信能力查询接口和只读工具说明变化。四个capability桩补`getCapability`，只在各自原目录按id查询，不推断或放宽risk；原执行端口继续拒绝副作用。两个当前目录投影只更新`goal.read_output`的文字正文限定说明，历史JSON夹具保持只读，目录逐值等价、grammar和传输断言保留。

`test-agent-read-output-preflight`的直接Host非法参数断言由Promise拒绝改为精确核对`{kind:'error',phase:'validate',error:'正文读取参数无效'}`，与本轮有意的失败反馈合同一致；错误complete、历史unknown、证明、CAS和预算断言全部保留。首批独立复验五项退出0；known-stop-resume补桩后暴露生产空tool保护缺口，已交根端修复并统一复验，本子任务没有重复执行。

完整bundle-check还发现以下四项capability桩缺少同一个新增导出：`test-agent-goal-answer-scope`、`test-agent-goal-correction-segment`、`test-agent-goal-rework-eligibility`、`test-agent-local-scope-models-signature`。每个文件只改桩所在一行，从原目录按id查询`getCapability`；全部原断言、工具拒绝和历史夹具均未改。

四项定向`--family=agent ... --bundle-check`退出0，4 passed、0 failed、0 unsupported、0 partial。没有执行依赖缺失历史夹具的业务脚本，没有重复全量bundle-check。命令、报告和结果在`extra-bundle.json`，日志在`extra-bundle.log`；本次构建与临时目录均位于工作区的`work/build-cache/p19-goalrun/extra-bundle`，未监听端口。四项`git diff --check`退出0。

最终根端已修复空tool守卫，6项均在targeted-final.json中的17项复验内退出0；上述首轮错误证据保留。
