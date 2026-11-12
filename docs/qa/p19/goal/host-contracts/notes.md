# P19-goal Host 契约专项

基线为 948e1d760695afb31e28b8c68d3e4fb28f8af9f1。仅修改指定 4 个测试及 3 个隔离命名的可移植夹具；产品文件只读。未调用外部 Agent、真实服务或模型，未安装依赖、提交或推送。所有临时目录显式位于 G 盘。

最终 4 个直接命令退出码均为 0，共 305 项检查。原样基线 4 项均退出 1，日志分别保留为 baseline-*.log。完整命令、退出码、耗时、源码/夹具 SHA256 和采用理由见 results.json；git log -p -S 的来源片段见 history.txt。

| 测试 | 采用哪方 | 行为来源与位置 | 基线 → 修后 | 改断言理由及保证 |
| --- | --- | --- | --- | --- |
| asset-handle-observation | 当前实现 | 3292f9e8，goalSupervisorHost.ts:66、:214；assetHandleRecoveryHost.ts:29 | 1 → 0，46 项 | 原样先缺历史 JSON；接入可追溯夹具后，旧“先 assets.search”字面断言失败。该提交已同时实现 Host 自动刷新与历史句柄脱敏，采用该既有设计。实跑真实 Host、刷新事务和真实能力信封：相同查询/ID/来源、同一 signal、先保存查询意图、保存新参数再复用。旧句柄从新视图删除，原账本保留；同句柄和异源回包拒绝且复用 0 次。还保留同 Host、TTL、新 Host、原稿和已完成复用回执检查。 |
| catalog-scope | 当前实现 | 3292f9e8 的范围过滤；948e1d76 的 goalContext.ts:20、:45 外壳共享及 target/factor 合并；goalSupervisorHost.ts:97、:198；goalDecisionSchema.ts:35 | 1 → 0，183 项 | 原样先缺快照；恢复来源后，旧测试把共享外壳表示误认为丢字段。现先展开 refs、共享外壳与 target/factor 互斥形式，再比对全部非注解约束（required、additionalProperties、嵌套 data、上限、枚举等均不略过）。本地模型的 native append schema 仍与原过滤 schema 严格相等。真实能力信封持有未压缩 schema，同一正常参数执行、嵌套未知字段拒绝。保留 8 种禁媒体/补答范围、原 63 模板和参数顺序、冻结模型及历史媒体来源。 |
| script-review-priority | 当前实现 | 3292f9e8，content.ts:283、:473 | 1 → 0，14 项 | 原样缺未跟踪 content.before.ts。改以真实 4 候选及全部历史审核为不可变来源，检查事实/硬约束优先、默认字段只是协议容器、明确映射和真实剧情不豁免；不再要求历史整份提示词逐字相等。当前合同正文、已适用专业参考及完整快照各自校验。原四次 raw/request 仍逐字重建正文，原 false 保留，完整候选、引用、双计数、字数/声源硬失败、字段范围均继续验证。没有声称隔离提示词测试等于真实模型审核成功。 |
| production-loop | 当前实现 | 3292f9e8，goalSupervisor.ts:170、:305 的 evidence v1/原子完成；13ae4fbc，capability/index.ts:56 的 goalCallable；948e1d76，goalContext.ts 的 rowDefaults/sharedAssessments | 1 → 0，62 项 | 原样在第 87 行使用旧 coverage，先被 v1 协议拒绝而未进入预期交付门。正向完成全部改用本轮真实广告的 schemaVersion、fingerprint、逐项 assessments，并通过生产 helper 展开默认行/共享初始判断。文本初稿与返工夹具提供当前请求、签名、原 raw、审核来源。另留旧 coverage 不能降级的负例。内联确认能力补当前发现元数据，仍不能自授确认。v1 在一次 change 内核源并完成，最终来源变化在第二次（提交内）核验注入并验证拒绝，不套用旧 coverage 的第三次回调次数。 |

夹具来源为本工作区允许的只读副本 work/build-cache/agent-native-fixtures/agent-runtime.json，SHA256 为 ed15ce988db854df6b0333dda21596ed9c7d7e88cf1ef4e9bc76d12308d504f3。只提取原 agent_0b0XV_tlVNafIw 的相关正文、审核、目录/模板与原查询回执；资产/目录 Host 的隔离状态删去无关后续恢复和处置记录，目录画布由所选任务 ID 与原稿构造，均在 provenance 写明，未冒充原生 GUI 快照。未跟随夹具中的任何资产或 AppData 路径，未读取其他项目。

验证仅覆盖这些离线契约。未跑 family、bundle、tsc、build 或全套回归，由主 Agent 统一执行；未编辑 p18-integ-outside.json 或 p13-integ-policy.mjs。production-loop 仍有既存 esbuild CJS import.meta 提示，断言未跳过、退出码为 0。
