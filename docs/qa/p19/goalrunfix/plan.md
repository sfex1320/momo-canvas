# goalrunfix 执行计划

目标：历史任务按收紧前的合法范围读取和恢复；新的规划、返工参数、追加及新完成保持当前严格门禁。

- [x] 读工作区指令与上一轮 README；比对 948e1d76 到当前，审计读取、冷存储、恢复、归档与追加路径。
- [x] 用真实 Store/恢复/展示/总控函数先复现 factor:1 和旧完成回执拒载，保存红测证据。
- [x] 引入显式 current/historical 校验模式，仅历史任务允许 factor=1；追加按旧任务与新任务分开校验，联合结构/范围/来源/DAG 校验保留。
- [x] 历史完成和归档只按旧必需证明读取；新完成仍要求 derived-upscale。旧两类派生回执的历史 engine 枚举兼容，新回执仍严格。
- [x] 独立检查新/改任务写入、历史不可改写、返工改 target:4k、混合历史账本及坏数据拒绝。
- [x] 跑新测试、上一轮17项、cold-storage*、agent 家族、bundle-check、tsc 和指定构建；记录退出码及相对上一轮失败差集。
- [x] 更新 goalrun README 的“紧急修正：历史记录兼容”、使用说明、汇总与变更清单；不提交、不推送。

允许范围：src/core/agentRuntime 的校验/历史恢复相关 TypeScript、scripts/test-agent-goalrun-history.mjs、必要的既有 UI 测试、docs/qa/p19/goalrun{,fix}/、docs/使用说明对应文档。不改 Rust、依赖、AGENTS、登记/策略或用户数据。

所有 TEMP/TMP/TMPDIR、构建缓存和测试证据在 work/build-cache/p19-goalrunfix；QA 2240–2259。仅内置子代理，审计只读、测试脚本单独归属，不共享写入文件。
