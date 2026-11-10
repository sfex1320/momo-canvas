# P18-G2fix2 总控上下文去重

## 改动与核验范围

- `goalContext.ts` 将已应用的排版回执投影为总控可读摘要，保留回执 ID、范围、分区与未映射节点；原账本、单独预览句柄和失败信息不改。有证据表时，仅对同 ID 且同原文的交付项移除重复原文。
- `goalDeliveryEvidence.ts` 只在派生候选中精简检查事实；失败项保留原证据，候选来源指纹的计算未改。完整检查项仍在原账本中。
- `goalDeliveryProtocol.ts` 对新格式核对检查投影和完整检查项指纹，对旧格式继续核对完整检查项；测试覆盖通过项证据和投影被篡改时的拒绝。证据包仍按原公式计算 `sourceFingerprint`，因 facts 内容变化，新包的指纹值也会变化。
- `goalSupervisor.ts` 在证据表就绪后组装精简视图；超过 **60,000** 字时提示实际字符数及最大的三部分。`docs/使用说明/MOMO自主创作-分区与版本.md` 同步说明。
- `scripts/test-agent-goal-context-size.mjs` 读取 `work/build-cache/p18-g2fix2/real-run4.json`，调用实际视图、证据、归档和总控函数；资产宿主数据仅依据账本内字段在内存构造，不读取账本中引用的文件。

## 实测字符数

以下均为 JavaScript `JSON.stringify(...).length` 字符数。真实账本中回执的 `text` 已被存档截断；排版对比将其恢复为生产工具返回时的 `JSON.stringify(data)`，以重现重复内容。派生检查及交付清单使用真实账本原始项。

| 项目 | 去重前 | 去重后 |
| --- | ---: | ---: |
| 排版工具视图 | 9,051 | 490 |
| 两个派生候选的检查项 | 983 | 566 |
| 交付清单 | 4,433 | 1,994 |
| 真实账本加合成目录与填充的请求 | 61,234 | 49,902 |

最后一行是隔离测试构造的边界场景，并非原运行的完整请求回放：夹具未保存完整目录、模型上下文和未截断的历史请求。测试另确认 60,000 字仍可提交、60,001 字停机且显示准确字符数和最大三项。

## 测试结果

| 命令 | 退出码 | 结果 |
| --- | ---: | --- |
| `node scripts/test-agent-goal-context-size.mjs` | 0 | 9 项通过 |
| `node scripts/test-agent-goal-supervisor.mjs` | 0 | 27 项通过 |
| `node scripts/test-agent-goal-evidence-facts.mjs` | 0 | 12 项通过 |
| `node scripts/test-agent-derived-evidence.mjs` | 0 | 70 项通过 |
| `node scripts/test-agent-goal-layout-coverage.mjs` | 0 | 20 项通过 |
| `node scripts/test-agent-p18-g2.mjs` | 0 | 40 项通过 |
| `node scripts/test-agent-derived-sections.mjs` | 0 | 135 项通过 |
| `npx tsc --noEmit` | 0 | 类型检查通过 |
| `node work/build-cache/p18-g2fix2/stop-ui-check.mjs` | 0 | 停机提示在三主题及 360px 窄窗口可见，无页面错误、无外部请求 |

浏览器检查在隔离的运行卡片中注入示例停机原因，截图为[云白](stop-ui/stop-light.png)、[深空蓝](stop-ui/stop-dark.png)、[深邃黑](stop-ui/stop-black.png)和[窄窗口](stop-ui/stop-narrow.png)。首次检查因选择器匹配到三条提示而失败，改为按“总控上下文”定位后通过；未修改产品断言。

部分现有测试以 CJS 打包时输出 `import.meta` 警告；`npx` 输出现有 `store-dir` 配置警告。测试日志位于 `work/build-cache/p18-g2fix2/`，各测试自身产物使用 `MOMO_QA_EVIDENCE` 指定的独立子目录。未执行 `--bundle-check` 或整套回归，未发起真实模型请求、操作 MOMO 或验收原生界面。

仓库现有 `.gitignore` 将本目录下 JSON 和 PNG 视为本机证据；如需随代码合并，需由合并方显式处理这些文件。README 中保留了数字和测试结论。
