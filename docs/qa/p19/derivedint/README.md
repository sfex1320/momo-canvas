# P19 derivedint验收索引

完整说明见 [并入主线后的对接](../derived/README.md#并入主线后的对接)。本工作区对比tree为3d9cca999a0a990e6b4934feb438b380e91a8041。

## 结果

| 检查 | 结果 | 退出码 |
|---|---|---:|
| 指定脚本 | 28/28通过，含上一轮13个新增 | 0 |
| 35项点名复核及tsc/build | 37 passed / 0 failed | 0 |
| 浏览器5项及元数据专项 | 全部通过；几何在2049端口实际复验 | 0 |
| npx --no-install tsc --noEmit | 通过 | 0 |
| npm run build -- --configLoader runner --outDir work/build-cache/p19-derivedint/dist | 通过 | 0 |
| 最终全量bundle-check | 506 passed、0 failed、181 unsupported、81 partial；后两类不算通过 | 0 |
| 家族原命令 | 190 passed、86 failed；未改原记录 | 1 |
| 家族逐项复核视图 | 206 passed、70基线限制；不是重跑整家族 | — |

36片最后固定路径请求为36433字，原上限60000，183项持久检查不变；完整展开、篡改拒绝、complete及归档通过。32篇真实Host请求54538 / 59124 / 52586字，8000+1000字读取及完整归档通过。

## 本轮修改文件

- docs/qa/p19/derived/README.md
- docs/使用说明/MOMO创作助手-能力清单.md
- scripts/test-agent-derived-geometry.mjs
- scripts/test-agent-derived-grid-context.mjs
- scripts/test-agent-derived-local-chain.mjs
- scripts/test-agent-derived-ui.mjs
- scripts/test-agent-goal-context-budget.mjs
- scripts/test-agent-p19-layout.mjs
- scripts/test-capability-meta.mjs
- src/core/agentRuntime/goalContext.ts

新增本目录的计划、索引、家族名单和JSON/日志/截图证据。没有修改Rust、AGENTS或回归登记/策略，没有提交推送。

## 指定脚本逐项结果

| 脚本 | 退出码 |
|---|---:|
| test-agent-derived-availability.mjs | 0 |
| test-agent-derived-cutout.mjs | 0 |
| test-agent-derived-evidence.mjs | 0 |
| test-agent-derived-geometry.mjs | 0 |
| test-agent-derived-grid-context.mjs | 0 |
| test-agent-derived-hybrid.mjs | 0 |
| test-agent-derived-local-chain-cutout-hybrid.mjs | 0 |
| test-agent-derived-local-chain-video.mjs | 0 |
| test-agent-derived-local-chain.mjs | 0 |
| test-agent-derived-models.mjs | 0 |
| test-agent-derived-output-host.mjs | 0 |
| test-agent-derived-output-signature.mjs | 0 |
| test-agent-derived-plan.mjs | 0 |
| test-agent-derived-recovery.mjs | 0 |
| test-agent-derived-registry.mjs | 0 |
| test-agent-derived-runner.mjs | 0 |
| test-agent-derived-sections.mjs | 0 |
| test-agent-derived-ui.mjs | 0 |
| test-agent-derived-video.mjs | 0 |
| test-agent-derived-write-guards.mjs | 0 |
| test-agent-p18-g2.mjs | 0 |
| test-agent-p18-g2-ui.mjs | 0 |
| test-agent-goal-context-budget.mjs | 0 |
| test-agent-goal-context-resume.mjs | 0 |
| test-agent-goal-context-size.mjs | 0 |
| test-agent-p19-layout.mjs | 0 |
| test-agent-cold-storage.mjs | 0 |
| test-capability-meta.mjs | 0 |

[家族未解决名单、原失败与复核说明](agent-family.md)；[机器汇总](summary.json)。JSON及截图仍受仓库既有ignore规则约束，未写索引；本Markdown同时保留关键数值和名单。

旧74项失败名称清单未带入，因此严格逐名比对未完成。主仓需补历史夹具及旧清单核对，并跑完整回归；本轮没有执行真实环境或原生MOMO验收。

缓存清理被自动执行策略拒绝（blocked by policy），本轮缓存保留706925683字节，释放0；未换方式删除。详见cleanup.json。
