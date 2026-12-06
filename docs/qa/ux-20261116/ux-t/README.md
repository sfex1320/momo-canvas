# ux-t 浏览器导航时限验收

为 128 个脚本的 138 处 `goto` 加上 `timeout: 120000`。原 `waitUntil` 逐处保留。TypeScript 语法树盘点了基线的 231 处调用，其中 55 处有显式时限，36 处按调用前已设置的默认时限达标。其余 140 处中有两处归 ux-v 处理。

改动后逐文件移除本轮插入的选项再比对 SHA-256，结果与基线字节一致。其余扫描范围内脚本、五个排除文件和列明的驱动/策略文件也与快照一致。比对记录覆盖 1,139 个基线路径。影响范围是 QA 导航预算，旧画布和节点的兼容性由原测试路径覆盖。

## 守卫规则

- `node scripts/test-qa-goto-timeout.mjs` 默认扫描 `scripts/*.mjs` 和 `scripts/qa/*.mjs`，当前共 1,138 个文件。发现问题输出 `文件:行` 和中文修正提示，退出 `1`。回归驱动现有发现规则已收录该测试。
- 有显式 `timeout` 的调用通过。否则按调用前的页面导航默认值、页面操作默认值、所属上下文导航默认值、上下文操作默认值依次取首个已配置值，至少 60,000 毫秒才通过。未配置时本机 Playwright 1.62.1 使用 30,000 毫秒。
- 静态分析按源码和作用域追踪值，识别可确认的页面别名、直接创建页面的上下文及先后设置。条件路径不能证明达标时要求显式时限。调用方传入对象、外部函数返回值和运行时环境变量按无法确认处理，不执行受扫描脚本。
- 命令可接收一个或多个 `.mjs` 文件路径。`--exclude <文件路径>` 用于本轮验收，默认扫描仍覆盖 ux-v 的文件。

## 验证结果

测试从当前 worktree 运行。`TEMP`、`TMP`、`TMPDIR` 都显式设为 `work/build-cache/ux-t/tmp`，缓存和证据位于本任务目录。浏览器使用 2630–2647，最多四个并行。未复测 12 路整套回归负载。

| 验证命令 | 退出码 | 耗时 | 结果 |
| --- | ---: | ---: | --- |
| `node scripts/test-qa-goto-timeout.mjs`（补时限前） | 1 | 3.26 秒 | 报告基线 140 处 |
| `node scripts/test-qa-goto-timeout.mjs` | 1 | 2.88 秒 | 仅报告 `scripts/test-ux-h-ui.mjs:16`、`scripts/test-ux-h-ui.mjs:25`，分别使用 20,000 和 30,000 毫秒 |
| `node scripts/test-qa-goto-timeout.mjs --exclude scripts/test-ux-h-ui.mjs` | 0 | 2.64 秒 | 通过 |
| `node work/build-cache/ux-t/scan-cases/check.mjs`（实现前） | 1 | 0.64 秒 | 反例未被报告，证明自测能发现缺少扫描行为 |
| `node work/build-cache/ux-t/scan-cases/check.mjs`（计算属性修复前） | 1 | 2.64 秒 | 反例的第 22 行未被报告，修复后已覆盖 |
| `node scripts/test-qa-goto-timeout.mjs work/build-cache/ux-t/scan-cases/uses-explicit-timeout.mjs work/build-cache/ux-t/scan-cases/uses-default-timeout.mjs` | 0 | 0.74 秒 | 显式时限、参数对象、至少 60,000 毫秒的 page/context 默认值通过 |
| `node scripts/test-qa-goto-timeout.mjs work/build-cache/ux-t/scan-cases/lacks-timeout.mjs` | 1 | 0.62 秒 | 精确报告第 3、7、12、14、16、18、20、22 行，覆盖缺省、之后才设置、短默认值、不同页面、条件设置、参数遮蔽和无效的选项文本 |
| `node work/build-cache/ux-t/scan-cases/check.mjs` | 0 | 1.57 秒 | 正反例退出码和行号均符合预期 |
| `node work/build-cache/ux-t/check-edits.mjs` | 0 | 17.94 秒 | 字节比对通过。逐文件运行 `node --check`，129 个交付脚本和 6 个验收脚本全部退出 0 |
| `node --input-type=module -e "… discoverTests(process.cwd()) …"` | 0 | 0.27 秒 | 现有发现函数返回 `test-qa-goto-timeout.mjs` |
| `node work/build-cache/ux-t/run-browser.mjs` | 0 | 102.11 秒 | 三个原失败入口及另外 13 个修改过的浏览器测试均通过 |

下表耗时为单个进程的墙钟时间。Vite 通过现有 QA 入口使用 `configLoader: 'runner'`。

| 浏览器命令 | `MOMO_QA_PORT` | 退出码 | 耗时 | 证据 |
| --- | ---: | ---: | ---: | --- |
| `node scripts/test-agent-planning-timeout-browser.mjs` | 2630 | 0 | 60.77 秒 | [日志](logs/agent-planning-timeout-browser.log) |
| `node scripts/test-agent-action-validation-feedback.mjs` | 2631 | 0 | 44.17 秒 | [日志](logs/agent-action-validation-feedback.log) |
| `node scripts/test-agent-p19-uiint-browser.mjs` | 2632 | 0 | 39.77 秒 | [日志](logs/agent-p19-uiint-browser.log) |
| `node scripts/test-agent-p19-uiint2-review.mjs` | 2633 | 0 | 28.88 秒 | [日志](logs/agent-p19-uiint2-review.log) |
| `node scripts/test-agent-cost-limit-browser.mjs` | 2634 | 0 | 21.07 秒 | [日志](logs/agent-cost-limit-browser.log) |
| `node scripts/test-agent-derived-ui.mjs` | 2635 | 0 | 14.60 秒 | [日志](logs/agent-derived-ui.log) |
| `node scripts/test-agent-goalrun-ui.mjs` | 2636 | 0 | 17.20 秒 | [日志](logs/agent-goalrun-ui.log) |
| `node scripts/test-agent-media-ui.mjs` | 2637 | 0 | 18.91 秒 | [日志](logs/agent-media-ui.log) |
| `node scripts/test-agent-multi-ui.mjs` | 2638 | 0 | 15.99 秒 | [日志](logs/agent-multi-ui.log) |
| `node scripts/test-agent-paid-ui.mjs` | 2639 | 0 | 15.50 秒 | [日志](logs/agent-paid-ui.log) |
| `node scripts/test-persist-idb.mjs` | 2640 | 0 | 9.60 秒 | [日志](logs/persist-idb.log) |
| `node scripts/test-node-feedback-ui.mjs` | 2641 | 0 | 11.52 秒 | [日志](logs/node-feedback-ui.log) |
| `node scripts/test-vector-background.mjs` | 2642 | 0 | 11.69 秒 | [日志](logs/vector-background.log) |
| `node scripts/test-agent-ctx-planning-entry.mjs` | 2643 | 0 | 30.88 秒 | [日志](logs/agent-ctx-planning-entry.log) |
| `node scripts/test-agent-user-call-limits.mjs` | 2644 | 0 | 22.92 秒 | [日志](logs/agent-user-call-limits.log) |
| `node scripts/test-parts-merge-text.mjs` | 2645 | 0 | 18.21 秒 | [日志](logs/parts-merge-text.log) |
| `node scripts/test-image-upload.mjs` | 2646 | 0 | 6.93 秒 | `scripts/qa/image-upload.mjs` 的 19 项检查通过。[日志](logs/image-upload.log) |
| `node scripts/test-canvas-subscription-regressions.mjs '--match=^scripts/qa/canvas-hotkeys\.mjs$'` | 2647 | 0 | 73.48 秒 | `scripts/qa/canvas-hotkeys.mjs` 退出 0，用时 70.71 秒。[入口日志](logs/canvas-hotkeys-wrapper.log) · [用例日志](browser/canvas-hotkeys-wrapper/evidence/scripts-qa-canvas-hotkeys.log) |

三主题与窄窗截图由既有用例生成。对应文件见 [自动对准](browser/agent-p19-uiint-browser/evidence/) 和 [派生节点](browser/agent-derived-ui/evidence/)。逐次运行结果见 [浏览器结果](browser-results.json) 和 [语法检查结果](node-check-results.json)。

## 静态核对中需要追溯的调用

- `scripts/test-agent-run-details-browser.mjs:157` 与 `:227` 的页面由 `prepareContext()` 创建和返回。追到第 131 行的 12,000 毫秒设置后，两处均补显式时限。
- `scripts/test-vector-structure-review.mjs:91` 通过 `setup(page)` 接收页面。各浏览器用例由第 93 行的 `check()` 创建页面并设 5,000 毫秒，时限补在共用的 `setup()` 内。
- `scripts/qa/local-mcp.mjs:13` 原导航值取环境变量 `MOMO_QA_TIMEOUT_MS`，缺省 30,000 毫秒。当前调用显式使用 120,000 毫秒，变量继续控制原有操作默认时限。
- `scripts/test-persist-preview-runtime.mjs:131` 由另一个上下文创建 `p`，原值为 30,000 毫秒。第 35 行使用的原页面已有 120,000 毫秒默认值。
- `scripts/qa/angle-light.mjs:28` 和 `scripts/qa/ui-fixes.mjs:22` 走分别创建的 `before` 页面，原值为 30,000 毫秒。各文件的 `page` 默认值只应用于它自己的调用。
- `scripts/p13-multisample.mjs:239` 在 `step()` 回调内使用外层页面，此页面在第 218 行已设 600,000 毫秒，按达标处理。

## 缺夹具的未执行项

| 测试 | 未执行原因 |
| --- | --- |
| `scripts/test-agent-run-details-browser.mjs` | 缺 `work/build-cache/stk-fixtures/real-runs-today.json` |
| `scripts/test-vector-svg-audit.mjs` | `docs/qa/svg-structure-20261103/` 当前只有 README，缺 `{duck-192,board-1,board-2,board-3}-{cpu,mask}-after.svg` 和 `semantic-board-{1,2,3}.svg`，共 11 份夹具 |
| `scripts/test-agent-action-parse-trailing.mjs` 的可选完整记录回放 | 缺 `work/build-cache/p19-actparse/real/run9-raw-reply.json`，该脚本未列入本轮浏览器抽测 |

## 改动文件与行号

行号对应本轮实际插入的位置。旧时限单位为毫秒。全部 138 处的新时限均为 120,000 毫秒。

| 文件 | 改动行 | 原导航时限（按行） | `node --check` 退出码 / 耗时 |
| --- | --- | --- | --- |
| `scripts/p13-optimize-stress.mjs` | `29` | 30,000（Playwright 默认值） | 0 / 0.211 秒 |
| `scripts/p18-scene-sam-real.mjs` | `52` | 30,000（Playwright 默认值） | 0 / 0.210 秒 |
| `scripts/qa/agent-runtime-export.mjs` | `10` | 30,000（Playwright 默认值） | 0 / 0.216 秒 |
| `scripts/qa/agent-runtime-real.mjs` | `12` | 30,000（Playwright 默认值） | 0 / 0.193 秒 |
| `scripts/qa/agent-runtime.mjs` | `55` | 30,000（Playwright 默认值） | 0 / 0.217 秒 |
| `scripts/qa/agent-video-metadata.mjs` | `10` | 30,000（Playwright 默认值） | 0 / 0.185 秒 |
| `scripts/qa/angle-light.mjs` | `19`、`28` | 12,000（页面默认值）、30,000（Playwright 默认值） | 0 / 0.167 秒 |
| `scripts/qa/asset-clipboard-review.mjs` | `10` | 7,000（页面默认值） | 0 / 0.170 秒 |
| `scripts/qa/asset-comfy-layout.mjs` | `20`、`113` | 30,000（Playwright 默认值）、30,000（Playwright 默认值） | 0 / 0.193 秒 |
| `scripts/qa/asset-native-cancel-review.mjs` | `10` | 8,000（页面默认值） | 0 / 0.165 秒 |
| `scripts/qa/background-run.mjs` | `27` | 20,000（页面默认值） | 0 / 0.178 秒 |
| `scripts/qa/canvas-hotkeys.mjs` | `20` | 7,000（页面默认值） | 0 / 0.182 秒 |
| `scripts/qa/codex-confirm.mjs` | `10` | 30,000（Playwright 默认值） | 0 / 0.175 秒 |
| `scripts/qa/comfy-branch-mapping.mjs` | `21` | 30,000（Playwright 默认值） | 0 / 0.204 秒 |
| `scripts/qa/comfy-branches.mjs` | `30` | 30,000（Playwright 默认值） | 0 / 0.218 秒 |
| `scripts/qa/comfy-model-browser.mjs` | `10` | 30,000（Playwright 默认值） | 0 / 0.256 秒 |
| `scripts/qa/comfy-node-display.mjs` | `28` | 30,000（Playwright 默认值） | 0 / 0.194 秒 |
| `scripts/qa/comfy-roundtrip-momo.mjs` | `9` | 30,000（Playwright 默认值） | 0 / 0.180 秒 |
| `scripts/qa/cursor-preview-check.mjs` | `22` | 30,000（Playwright 默认值） | 0 / 0.179 秒 |
| `scripts/qa/director-d1.mjs` | `16` | 8,000（页面默认值） | 0 / 0.169 秒 |
| `scripts/qa/edge-cut-multiple.mjs` | `14` | 30,000（Playwright 默认值） | 0 / 0.158 秒 |
| `scripts/qa/edit-resolution.mjs` | `37` | 30,000（Playwright 默认值） | 0 / 0.151 秒 |
| `scripts/qa/image-upload.mjs` | `15` | 30,000（Playwright 默认值） | 0 / 0.154 秒 |
| `scripts/qa/local-mcp-connection-ui.mjs` | `29` | 30,000（Playwright 默认值） | 0 / 0.161 秒 |
| `scripts/qa/local-mcp.mjs` | `13` | 30000（MOMO_QA_TIMEOUT_MS 可覆盖） | 0 / 0.154 秒 |
| `scripts/qa/p13-text-harness.mjs` | `22` | 30,000（Playwright 默认值） | 0 / 0.146 秒 |
| `scripts/qa/parts-assemble.mjs` | `12` | 30,000（Playwright 默认值） | 0 / 0.150 秒 |
| `scripts/qa/poster-complete-page.mjs` | `8` | 30,000（Playwright 默认值） | 0 / 0.144 秒 |
| `scripts/qa/poster-complex-page.mjs` | `8` | 30,000（Playwright 默认值） | 0 / 0.149 秒 |
| `scripts/qa/poster-flow.mjs` | `21`、`49`、`90` | 30,000（Playwright 默认值）、30,000（Playwright 默认值）、30,000（Playwright 默认值） | 0 / 0.173 秒 |
| `scripts/qa/poster-isolation-controls.mjs` | `7` | 30,000（Playwright 默认值） | 0 / 0.138 秒 |
| `scripts/qa/poster-manual-flow.mjs` | `49`、`126` | 30,000（Playwright 默认值）、30,000（Playwright 默认值） | 0 / 0.123 秒 |
| `scripts/qa/poster-model-controls.mjs` | `9` | 30,000（Playwright 默认值） | 0 / 0.108 秒 |
| `scripts/qa/poster-product-controls.mjs` | `9` | 30,000（Playwright 默认值） | 0 / 0.147 秒 |
| `scripts/qa/poster-recognition-controls.mjs` | `11` | 30,000（Playwright 默认值） | 0 / 0.109 秒 |
| `scripts/qa/poster-repair-versions.mjs` | `9` | 30,000（Playwright 默认值） | 0 / 0.104 秒 |
| `scripts/qa/poster-vision-page-check.mjs` | `8` | 30,000（Playwright 默认值） | 0 / 0.114 秒 |
| `scripts/qa/run-window-baseline.mjs` | `12` | 30,000（Playwright 默认值） | 0 / 0.107 秒 |
| `scripts/qa/run-window-precision.mjs` | `14` | 12,000（页面默认值） | 0 / 0.108 秒 |
| `scripts/qa/run-window-visual.mjs` | `12` | 30,000（Playwright 默认值） | 0 / 0.103 秒 |
| `scripts/qa/run-window.mjs` | `45` | 20,000（页面默认值） | 0 / 0.107 秒 |
| `scripts/qa/settings-organization.mjs` | `11` | 30,000（Playwright 默认值） | 0 / 0.117 秒 |
| `scripts/qa/sphere-interaction.mjs` | `13` | 7,000（页面默认值） | 0 / 0.121 秒 |
| `scripts/qa/structured-adjust-duck.mjs` | `9` | 30,000（Playwright 默认值） | 0 / 0.108 秒 |
| `scripts/qa/structured-simplify-artifacts.mjs` | `39` | 30,000（Playwright 默认值） | 0 / 0.121 秒 |
| `scripts/qa/svg-structure-browser.mjs` | `21` | 30,000（Playwright 默认值） | 0 / 0.105 秒 |
| `scripts/qa/ui-fixes.mjs` | `22`、`25` | 30,000（Playwright 默认值）、12,000（页面默认值） | 0 / 0.129 秒 |
| `scripts/qa/ux-audit-interactions.mjs` | `12` | 30,000（Playwright 默认值） | 0 / 0.102 秒 |
| `scripts/qa/ux-audit.mjs` | `20` | 15,000（页面默认值） | 0 / 0.114 秒 |
| `scripts/qa/vector-alpha.mjs` | `12` | 30,000（Playwright 默认值） | 0 / 0.118 秒 |
| `scripts/qa/vector-merge-protocol.mjs` | `24` | 30,000（Playwright 默认值） | 0 / 0.114 秒 |
| `scripts/qa/vector-merge.mjs` | `12`、`35` | 30,000（Playwright 默认值）、30,000（Playwright 默认值） | 0 / 0.102 秒 |
| `scripts/qa/vector-slim.mjs` | `12` | 30,000（页面默认值） | 0 / 0.102 秒 |
| `scripts/qa/vector-structured-m1-worker.mjs` | `42` | 30,000（Playwright 默认值） | 0 / 0.108 秒 |
| `scripts/qa/vector-structured-worker.mjs` | `43` | 30,000（Playwright 默认值） | 0 / 0.104 秒 |
| `scripts/qa/vector-svg-audit-flow.mjs` | `12` | 30,000（页面默认值） | 0 / 0.103 秒 |
| `scripts/test-agent-action-parse-trailing.mjs` | `121` | 30,000（Playwright 默认值） | 0 / 0.099 秒 |
| `scripts/test-agent-action-validation-feedback.mjs` | `140` | 30,000（Playwright 默认值） | 0 / 0.109 秒 |
| `scripts/test-agent-cost-limit-browser.mjs` | `57` | 30,000（Playwright 默认值） | 0 / 0.106 秒 |
| `scripts/test-agent-ctx-planning-entry.mjs` | `51` | 30,000（Playwright 默认值） | 0 / 0.105 秒 |
| `scripts/test-agent-derived-caption.mjs` | `85` | 30,000（Playwright 默认值） | 0 / 0.119 秒 |
| `scripts/test-agent-derived-geometry.mjs` | `38` | 30,000（Playwright 默认值） | 0 / 0.126 秒 |
| `scripts/test-agent-derived-local-chain.mjs` | `83` | 30,000（Playwright 默认值） | 0 / 0.103 秒 |
| `scripts/test-agent-derived-ui.mjs` | `13` | 30,000（Playwright 默认值） | 0 / 0.109 秒 |
| `scripts/test-agent-goalrun-ui.mjs` | `22` | 30,000（Playwright 默认值） | 0 / 0.117 秒 |
| `scripts/test-agent-media-ui.mjs` | `15` | 30,000（Playwright 默认值） | 0 / 0.105 秒 |
| `scripts/test-agent-multi-chain.mjs` | `102` | 30,000（Playwright 默认值） | 0 / 0.133 秒 |
| `scripts/test-agent-multi-native-pixels.mjs` | `17` | 30,000（Playwright 默认值） | 0 / 0.094 秒 |
| `scripts/test-agent-multi-preset.mjs` | `66` | 30,000（Playwright 默认值） | 0 / 0.102 秒 |
| `scripts/test-agent-multi-ui.mjs` | `24` | 30,000（Playwright 默认值） | 0 / 0.140 秒 |
| `scripts/test-agent-p18-g2-ui.mjs` | `18` | 30,000（Playwright 默认值） | 0 / 0.110 秒 |
| `scripts/test-agent-p19-layout-ui.mjs` | `28` | 30,000（Playwright 默认值） | 0 / 0.101 秒 |
| `scripts/test-agent-p19-uiint-browser.mjs` | `25` | 30,000（Playwright 默认值） | 0 / 0.096 秒 |
| `scripts/test-agent-p19-uiint2-review.mjs` | `25` | 30,000（Playwright 默认值） | 0 / 0.102 秒 |
| `scripts/test-agent-paid-edits-chain.mjs` | `134` | 30,000（Playwright 默认值） | 0 / 0.087 秒 |
| `scripts/test-agent-paid-edits.mjs` | `106` | 30,000（Playwright 默认值） | 0 / 0.096 秒 |
| `scripts/test-agent-paid-ui.mjs` | `14` | 30,000（Playwright 默认值） | 0 / 0.106 秒 |
| `scripts/test-agent-planning-timeout-browser.mjs` | `53` | 30,000（Playwright 默认值） | 0 / 0.120 秒 |
| `scripts/test-agent-run-details-browser.mjs` | `157`、`227` | 12,000（页面默认值）、12,000（页面默认值） | 0 / 0.125 秒 |
| `scripts/test-agent-run-main-thread.mjs` | `40` | 30,000（Playwright 默认值） | 0 / 0.111 秒 |
| `scripts/test-agent-run-preset.mjs` | `109` | 30,000（Playwright 默认值） | 0 / 0.114 秒 |
| `scripts/test-agent-sticker-preset.mjs` | `99`、`133` | 30,000（Playwright 默认值）、30,000（Playwright 默认值） | 0 / 0.123 秒 |
| `scripts/test-agent-user-call-limits.mjs` | `67` | 30,000（Playwright 默认值） | 0 / 0.125 秒 |
| `scripts/test-b3-ui.mjs` | `41` | 30,000（Playwright 默认值） | 0 / 0.107 秒 |
| `scripts/test-board-agent-cold-storage-ui.mjs` | `158` | 15,000（页面默认值） | 0 / 0.106 秒 |
| `scripts/test-board-save-perf.mjs` | `17` | 30,000（Playwright 默认值） | 0 / 0.113 秒 |
| `scripts/test-comfy-controls-ui.mjs` | `40` | 30,000（Playwright 默认值） | 0 / 0.121 秒 |
| `scripts/test-comfy-text-mapping-ui.mjs` | `32` | 30,000（Playwright 默认值） | 0 / 0.115 秒 |
| `scripts/test-enhance-hybrid-runtime.mjs` | `60` | 10,000（页面默认值） | 0 / 0.125 秒 |
| `scripts/test-enhance-hybrid-worker.mjs` | `26` | 30,000（Playwright 默认值） | 0 / 0.126 秒 |
| `scripts/test-enhance-seedvr.mjs` | `219` | 30,000（Playwright 默认值） | 0 / 0.116 秒 |
| `scripts/test-enhance-vosr.mjs` | `63` | 30,000（Playwright 默认值） | 0 / 0.128 秒 |
| `scripts/test-enhance-worker.mjs` | `25` | 30,000（Playwright 默认值） | 0 / 0.121 秒 |
| `scripts/test-gpt-image-26-vector-inputs.mjs` | `91` | 30,000（Playwright 默认值） | 0 / 0.123 秒 |
| `scripts/test-node-edit-assets-ui.mjs` | `65` | 15,000（页面默认值） | 0 / 0.114 秒 |
| `scripts/test-node-feedback-ui.mjs` | `30` | 30,000（Playwright 默认值） | 0 / 0.116 秒 |
| `scripts/test-parts-cross-origin.mjs` | `60`、`109` | 30,000（Playwright 默认值）、30,000（Playwright 默认值） | 0 / 0.117 秒 |
| `scripts/test-parts-font-match-runtime.mjs` | `34` | 30,000（Playwright 默认值） | 0 / 0.126 秒 |
| `scripts/test-parts-merge-text.mjs` | `54` | 30,000（Playwright 默认值） | 0 / 0.120 秒 |
| `scripts/test-parts-ocr-auto-runtime.mjs` | `55` | 10,000（页面默认值） | 0 / 0.114 秒 |
| `scripts/test-parts-recognition-runtime.mjs` | `48` | 30,000（Playwright 默认值） | 0 / 0.132 秒 |
| `scripts/test-parts-text-sheet-runtime.mjs` | `65` | 8,000（页面默认值） | 0 / 0.124 秒 |
| `scripts/test-parts-text-vector-runtime.mjs` | `51` | 30,000（Playwright 默认值） | 0 / 0.123 秒 |
| `scripts/test-persist-idb.mjs` | `40` | 30,000（Playwright 默认值） | 0 / 0.104 秒 |
| `scripts/test-persist-preview-runtime.mjs` | `131` | 30,000（Playwright 默认值） | 0 / 0.118 秒 |
| `scripts/test-photoshop-tiff-runtime.mjs` | `41` | 30,000（Playwright 默认值） | 0 / 0.130 秒 |
| `scripts/test-poster-overlay-runtime.mjs` | `25` | 6,000（页面默认值） | 0 / 0.169 秒 |
| `scripts/test-poster-p9e-runtime.mjs` | `37` | 6,000（页面默认值） | 0 / 0.115 秒 |
| `scripts/test-poster-repair-seam.mjs` | `80` | 30,000（Playwright 默认值） | 0 / 0.111 秒 |
| `scripts/test-psd-export-ui.mjs` | `40` | 30,000（Playwright 默认值） | 0 / 0.100 秒 |
| `scripts/test-semantic-cutout-flow.mjs` | `35` | 30,000（Playwright 默认值） | 0 / 0.102 秒 |
| `scripts/test-svg-draw-ui.mjs` | `148` | 25,000（页面默认值） | 0 / 0.098 秒 |
| `scripts/test-svg-draw.mjs` | `37` | 30,000（Playwright 默认值） | 0 / 0.106 秒 |
| `scripts/test-vector-background.mjs` | `22` | 30,000（Playwright 默认值） | 0 / 0.109 秒 |
| `scripts/test-vector-glyph-editor.mjs` | `35` | 3,000（页面默认值） | 0 / 0.110 秒 |
| `scripts/test-vector-palette-worker-runtime.mjs` | `53` | 30,000（页面默认值） | 0 / 0.117 秒 |
| `scripts/test-vector-parts-ui.mjs` | `42` | 30,000（Playwright 默认值） | 0 / 0.159 秒 |
| `scripts/test-vector-rebuild-core.mjs` | `206` | 30,000（Playwright 默认值） | 0 / 0.114 秒 |
| `scripts/test-vector-rebuild-lifecycle.mjs` | `45` | 30,000（Playwright 默认值） | 0 / 0.153 秒 |
| `scripts/test-vector-rebuild-ui-actions.mjs` | `130` | 5,000（页面默认值） | 0 / 0.124 秒 |
| `scripts/test-vector-reference-projective-integration-ui.mjs` | `58` | 30,000（Playwright 默认值） | 0 / 0.155 秒 |
| `scripts/test-vector-reference-projective-integration.mjs` | `17` | 30,000（Playwright 默认值） | 0 / 0.130 秒 |
| `scripts/test-vector-reference-redraw-editor-ui.mjs` | `38` | 30,000（Playwright 默认值） | 0 / 0.098 秒 |
| `scripts/test-vector-reference-redraw-lifecycle.mjs` | `24` | 30,000（Playwright 默认值） | 0 / 0.106 秒 |
| `scripts/test-vector-structure-optimize-fallback-ui.mjs` | `24` | 30,000（Playwright 默认值） | 0 / 0.102 秒 |
| `scripts/test-vector-structure-review.mjs` | `91` | 5,000（页面默认值） | 0 / 0.108 秒 |
| `scripts/test-vector-structured-parallel-chrome.mjs` | `28` | 30,000（Playwright 默认值） | 0 / 0.111 秒 |
| `scripts/test-vector-svg-audit.mjs` | `23` | 30,000（Playwright 默认值） | 0 / 0.123 秒 |
| `scripts/test-qa-goto-timeout.mjs` | `1–202` | 新增守卫 | 0 / 0.101 秒 |

交付说明与验收证据位于 `work/build-cache/ux-t/`。改动的原始选项、插入位置和前后校验值见 [逐次插入记录](goto-edits.json)。
