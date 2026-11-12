# 多阶段接入后的旧测试边界修复

本目录只记录指定旧测试的依赖边界调整，没有修改旧断言、阈值、生产代码、驱动、策略或预期失败登记。所有执行、缓存、临时文件均在本工作区 G 盘；不运行真实模型、OCR/Python、ComfyUI、Rust 或 MOMO。

## 每项修改理由

| 测试文件 | 边界调整 |
|---|---|
| `test-agent-goal-media-evidence.mjs` | 该旧图片证据用例不执行拆件，给新动态 `multiStepParts` 文件检查模块显式抛错桩，避免牵入原生拆件依赖。 |
| `test-agent-goal-lifecycle-host.mjs` | 同上；原图像质量和交付断言仍运行真实 Host。 |
| `test-agent-goal-review-facts.mjs` | 同上；只阻断本用例没有授权的拆件分支。 |
| `test-agent-goal-review-scope.mjs` | 按原 basename 解析方式补同一抛错模块边界，不改变本地范围与审核断言。 |
| `test-agent-image-edit-rework.mjs` | 继承生命周期 Host 的新边界；对 AST 提取的原桥接函数导入真实 `isAgentMultiStage/agentTaskNodeKind` 纯 helper；给图片返工中不使用的 `textRepairSources` 动态运输提供显式抛错桩，防止 Node 误从脚本目录解析。 |
| `test-agent-comfy-availability-guard.mjs` | 新拆件检查模块只提供抛错桩，Comfy 探活及原返工守卫保持真实。 |
| `test-director-delivery.mjs` | 新的延迟界面模块间接链接导出代码后，原 Tauri IO 桩补 `save/writeFile/remove` 抛错导出；本交付用例不允许它们被执行。 |
| `test-agent-local-execution-scope.mjs` | 对原 runner AST 片段中新增但不使用的多阶段动态运输提供抛错边界。片段的临时 resolveDir 与真实 runner 不同，因此不能让未用导入从错误目录寻址。 |

## 实际执行

初轮记录在 `execution-summary.json`，后续两项复验在 `recheck-summary.json`，最后图片返工复验完整日志是 `test-agent-image-edit-rework/final.log`。最终汇总见 `final-summary.json`。

| 测试 | 最终实际退出码 | 结果 |
|---|---:|---|
| goal lifecycle host | 0 | 真实生命周期/交付 Host 断言通过 |
| Comfy availability guard | 0 | 原探活、返工守卫通过 |
| image edit rework | 0 | 21 passed / 0 failed / network 0 |
| director delivery | 0 | 原 140 项断言通过 |
| goal media evidence | 1 | 缺历史 `agent-runtime-run5-evidence.json`，没有制造替代夹具 |
| goal review facts | 1 | 缺历史 `agent-runtime-run7-review.json` |
| goal review scope | 1 | 缺历史 `m1-stopped-20261103.json` |
| local execution scope | 1 | 缺历史 `inspect-m1.mjs` 工厂声明夹具 |

八项均另外做只链接的 bundle 预检。该预检不启动测试、浏览器或端口，不代表缺夹具的业务断言已通过。部分动态入口未静态覆盖的限制保留在 `bundle-check/summary.json`。

## 拆件家族额外核对

按主代理要求只读诊断并直接复跑 `test-parts-assemble` 与 `test-parts-detect`，完整 stdout/stderr 及实际退出码在 `parts-extra/`。

- assemble：直接执行退出 0，13 项通过。
- detect：最初缺 QA runtime 环境时退出 1；沿驱动的现成 QA runtime 再跑仍退出 1，真实 P8 样本段缺 `work/build-cache/parts-fixtures/user-screenshot-mengchong.png`。前面 17 项打印通过不代表整脚本通过。
- clean：缺 `docs/qa/parts-workflow-20261104/p9b/r2/before/source/src/core/partsClean.ts` 历史源码快照。
- description stale：缺 `work/build-cache/parts-fixtures/real-20261106/job.fixture.json`。
- font match runtime：缺 `work/build-cache/parts-fixtures/autumn-poster-crop.png`。
- mask：前面的几何/执行器断言完成后，缺 `work/build-cache/parts-fixtures/redraws/manifest.json`。

这些缺失没有归因到产品通过，也没有修改标准或生成替代样本。Claude 应在主仓带齐原夹具后补跑上述未完成用例。

一次使用 `run-p13-integ.mjs --help` 查询用法时发现该脚本不支持 help：立即中断，退出 1、无测试输出、默认 `work/build-cache/p13-integ` 未创建。没有运行整套回归。此后直接读取驱动源码并只对上述指定脚本执行/打包。
