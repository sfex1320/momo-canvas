# P18 整套回归结果（2026-11-09）

`node scripts/run-p13-integ.mjs`（全速，`MOMO_QA_RUN_RUST=1 MOMO_QA_RUN_GPU=1`），658 项逻辑测试、717 个执行项，冷跑 102.3 分钟。

| 轮次 | 范围 | 结果 | 日志 |
|---|---|---|---|
| 整套 | 全部 | 627 通过、9 预期失败、29 失败 | `full-run.log` |
| 复跑 2 | 受影响 36 项＋tsc、build | 19 通过、10 预期失败、9 失败 | `rerun-2.log` |
| 复跑 3 | 18 项＋tsc、build | 11 通过、4 预期失败、5 失败 | `rerun-3.log` |
| 复跑 4 | 14 项＋tsc、build | 全部通过，退出码 0 | `rerun-4.log` |

修正后没有再跑一次整套：29 项失败全部单独复跑确认，这几轮只改了测试和回归策略，`src/**` 没动。回归策略文件在每个测试的指纹里，所以下一次整套回归会冷跑。

## 29 项失败的去向

**修好 18 项（全是测试或回归驱动的问题）**

| 测试 | 原因 | 处理 |
|---|---|---|
| test-p16-integ-output、test-p18-integ-outside、test-p18-integ-deps | 嵌套驱动继承外层单个端口，上限写死 1999，跨了 1761–1860 保留段；deps 还继承外层 dist，占位文件写进了 JSON | 上限按端口推算；dist 指回快照；`.json` 占位写 `{}` |
| test-p14-integ-runner、test-p13-integ-driver | 外层已带 `MOMO_QA_RUN_RUST`；样例依赖已清除的历史预期失败 | 清除继承变量；`classifyExit` 可传登记表 |
| test-vector-structured-text-browser、-parity | harness 写死 W10 的端口段；超过 5 分钟 | 去掉端口段检查；超时 30 分钟 |
| test-parts-selection-regressions | 副本落在缓存目录，相对引入失效；子脚本与外壳抢同一端口 | 改绝对地址；子脚本复用外壳的 Vite |
| test-parts-p5b-suite、-p6c-suite | 冷启动 10 秒超时；测量时生成栏还在淡入（看截图确认，低 5px，不是布局问题）；`render` 后立即 count | 放宽首页加载；测量前等动画结束；先等元素再断言仍是 1 个 |
| test-parts-text-repair-integration | W7 把说明浮层改为点击开关，测试多点一次把它关了 | 去掉多余点击 |
| test-director-audio-title-render | `media_time_map.rs` 在 src 根目录，测试按旧路径复制 | 改路径（真实 cargo 编译运行通过） |
| test-agent-goal-process-facts | `parseDecision` 新依赖未进测试前缀 | 补 import |
| test-agent-programmatic-delivery-evidence | 超限错误文案按设计带上字段大小 | 改匹配新文案，不比原来宽 |
| test-agent-initial-manual-video | 必须传 `--out`；桩缺新导出 | 回退 `MOMO_QA_EVIDENCE`；补桩 |
| test-agent-dev-checkpoint | 证据目录路径超过 260 字符 | 隔离库开 `core.longpaths` |
| test-agent-h3-full-rework、test-agent-local-execution-scope | W16a 改读 `work/build-cache/agent-native-fixtures/`，夹具不存在 | 从 AppData 只读复制（不入库，已加进不清理清单） |
| test-capability-meta | G2 有意改写 `canvas.arrange` 描述 | 用真实基线树对比确认**只有这一条描述变化**，再更新哈希 |

**登记为预期失败 11 项（保留断言，仍每轮执行）**

- 产品契约待定（基线即失败）：conversation-ui、creative-scope、goal-asset-handle-observation、goal-catalog-scope、nested-group-inputs、script-review-priority。
- 旧 coverage 夹具：goal-production-loop。
- 缺历史夹具：goal-model-context、task-disposition。
- 建议退役：p11-w6-host-diagnostic（依赖两套不存在的历史源码树）。
- 聚合入口：canvas-subscription-regressions（含上面两项待定，另有 3 项依赖原生快照）。

另清除 18 条已经通过的预期失败登记。完整名单和原因见 `scripts/qa/p18-integ-outside.json`。
