# P19 ctx 实施计划

目标：在完整执行校验不变的前提下，按目标展开能力说明，新增只读说明入口；新放大计划满足用户明确的尺寸，规划前读取源图实际像素。

- [x] 复现目录、读取工具及 849→866 缺口。采用内置子任务并行处理放大约束、尺寸读取、回放测试；文件归属隔离，不调用外部服务。
- [x] `capabilityDemand.ts` 维护可测试关键词表和纯视图投影，完整 schema 仍由 `plan.ts` / `goalDecisionSchema.ts` 使用。`goalReadCapability.ts` 返回原 schema，走现有工具回执。
- [x] `goalContext.ts`、`goalSupervisor.ts`、`goalSupervisorHost.ts`、`runtime.ts` 接入按需说明和实际源尺寸；保持预算、未知结果、历史校验与来源守卫。
- [x] 新增红绿测试；使用新提供的完整只读run3与脱敏夹具重建；超限请求本体未保存，明确记录2字差异，不冒称逐字还原。检查规划/总控视图 45000 字及 30 轮 60000 字边界。
- [x] 运行相关 Agent 家族、能力元数据、类型、构建与全入口 bundle-check；和既有失败清单比较，不改共享排除登记。
- [x] 使用说明及本目录 README/汇总记录改动、断言理由、退出码和真实环境补验。

限制：只在本工作区，临时目录 `work/build-cache/p19-ctx`，QA 2260–2279；不修改 Rust、依赖、AGENTS 或共享策略，不真实生成、不启动 MOMO，不提交/推送。
