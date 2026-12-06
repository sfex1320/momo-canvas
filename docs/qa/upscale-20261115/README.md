# 超分升级（2026-11-15）证据索引

方案：`docs/superpowers/plans/2026-11-15-momo-upscale-upgrade.md`。分工：Claude 计划与审查，Codex（请求模型 gpt-6.1-sol，事件流未报告实际模型）实现。

## 各任务交付记录（worker 自报）

| 文件 | 内容 |
| --- | --- |
| `up-s1.md` | 放大节点新增 VOSR 2.0 方式，节点/批量/编辑菜单/助手/MCP 共用入口 |
| `up-s2.md`、`up-s3.md` | FaceUpDAT 皮肤质感（Rust 命令、蒙版、界面）；含盘符路径检查修正 |
| `up-s4.md`、`up-s4-fix1.md` | 背景修复（位图 / PSD 图层），逐块保留或修掉 |
| `up-s5.md` | 矢量结果背景调整、SeedVR2 图片增强下架新入口、清单统一、16K 回读根因 |
| `up-s6.md`、`up-s7.md`、`up-s8.md` | 合入后测试替身与测试预期对齐（只改测试） |

## Claude 复核

- 真实 VOSR 2.0（隔离的本机 ComfyUI，RTX 5090）：`real-vosr-summary.json`，脚本 `real-vosr.mjs`。透明商品 800×960→3200×3840，透明区 RGB 泄漏 0；人像 2152×3760 用时 16.8 秒；ComfyUI 离线时 3.8 毫秒报出原因、不换方式。
- 真实人像皮肤质感（原生命令）：中档变动 23296 像素、轻档 15830 像素，权重 0 处变动 0，Alpha 变动 0，热推理约 0.35 秒。
- 主仓 `npx tsc --noEmit`、`cargo check` 通过。

## 整套回归（主仓，全速冷跑 175 分钟）

831 通过、2 预期失败（策略登记的矢量项，5 个分片）、15 失败。清单见 `regression-failures.txt`，汇总行见 `regression-summary-line.json`。

用基线提交 6931d1b3 的对照工作区逐项复跑后的归类：

| 类别 | 测试 | 处理 |
| --- | --- | --- |
| 本轮引入，测试预期过期（5） | `test-codex-strict-required`、`test-agent-paid-enhance-chain`、`test-agent-derived-runner`、`test-agent-derived-plan`、`test-local-mcp-runtime` | up-s7 修正，主仓逐项复跑通过 |
| 本轮引入，测试结构过期（1） | `test-vector-rebuild-ui` | up-s8 修正，主仓复跑 61 项通过 |
| 基线已失败（7） | `test-agent-multi-runtime`、`test-director-time-map`、`test-agent-feed-codex-recovery`、`test-agent-feed-known-preflight`、`test-agent-goal-w16f`、`test-canvas-drag-perf-runtime`、`test-group-toolbar-regressions`（失败子项即 canvas-drag） | 本轮未处理 |
| 未能确认（1） | `test-agent-design-delivery-lifecycle` | 报错与两项基线失败相同（`@xyflow/react` 替身缺导出）；对照工作区缺夹具，无法直接对比 |
| 聚合测试（1） | `test-canvas-subscription-regressions` | 子项为两项基线失败加 `test-image-caption-ui`；后者主仓单独复跑通过，属并发负载下超时 |

修正后未再跑整套；6 项修正逐项复跑通过，`--bundle-check` 644 通过、0 失败。

## 未验证

- 桌面版端到端（节点点「增强」到入库）、真实取消、8K 输出。
- Photoshop / Illustrator 回开。
- 用户的红色渐变 PSD 实物（未取得文件）。
- 皮肤质感自动区域偏保守（鼻梁、两颊中部、下巴）；背景修复与矢量背景未接助手 / MCP。
