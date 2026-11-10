# AGENTS.md 回归提速章节更新草稿（由 Claude 合并）

本任务未修改 AGENTS.md。建议在「2026-11-07 用户要求：回归提速但不缩小覆盖」补充以下内容，并将旧「约 165 项」改成自动清单口径。

- P18-W17 起默认收录所有 `scripts/test-*.mjs` 和 `src/**/*.test.ts`。当前树发现 660 个文件；排除 4 个脚本，另单列旧真实 OCR 入口；含原有生产者/原生变体的完整计划为 658 项逻辑测试、717 个执行项。数量以 `--list` 为准，不维护家族白名单。
- 只有真实 Python/OCR/SAM、ComfyUI、硬件显卡、真实网络/付费模型或原生程序需求可逐项排除。排除及文件级预期失败统一登记 `scripts/qa/p18-integ-outside.json`，均要写原因；预期失败另写精确错误特征。缺历史夹具/产品契约待定保留执行，不能静默跳过。通过时提示「预期失败已通过，请清除登记」，实际结果保留。W16a 最终结论尚待主仓补齐，W16b 过期的 canvas-job-recovery 登记已按本轮通过结果清除。
- `--family=agent|board|canvas|director|poster|onboarding|mcp|core|…` 与 `--outside-only` 可组合。core 对应 src TS 测试；筛选不追加其他家族冒烟，生产者依赖仍加入。默认全速、缓存、分片、独占末段与原生环境显式开关继续保留。
- TS 测试通过 `--experimental-strip-types` 和已有 ts-resolve 导入钩子运行，同样进入静态预检和依赖缓存；unsupported/partial 保留原因。所有登记和新发现逻辑纳入指纹，缺失登记视为空，损坏登记失败。
- Worker/W4 的五项生产产物测试和含构建的旧聚合入口共用一次 Vite 构建，输出缓存内 dist，并生成同轮 W4 bundleReport；通过 MOMO_QA_DIST / MOMO_QA_BUNDLE_REPORT 传入。即使 `--skip-build`，需要产物的测试仍有构建前置；构建失败不验证旧产物。产物内容纳入相应测试指纹。
- 新收录项缓存目录稳定，证据每次落独立 runs 子目录，测试一律读取 MOMO_QA_EVIDENCE；不回写历史 docs/qa、work/agent-runs 或仓库根。历史只读夹具与显式采样基线不改。普通 Vite 测试沿用统一 moduleGraph 采集、分配端口和 watch 排除。计划拒绝 1761–1860 保留段。
- worker 只跑相关单元、少量家族、一次完整 bundle-check 和 tsc，不跑整套/真实环境。完整回归与真实排除项由 Claude 在主仓或沙箱外完成。详细命令见 scripts/qa/README.md。

- 快档静态预检估时按完整所选入口数计算：同目录有报告时复用实测，缺记录按 850ms/入口；本轮 657 入口实测 534.40 秒，缺记录预算 558.45 秒。完整静态预检只做一次，修正后只定向复核首轮失败项，不把两次不同范围拼成整套通过。
