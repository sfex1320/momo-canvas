# stk3-q：直达画质与型号识别

基线：`b51140fa`。只在当前工作区工作，未使用外部编码服务、未提交/推送，未改 Rust、设置结构、通用模型 fallback、回归驱动或策略登记。

实施计划（writing-plans / systematic-debugging / test-driven-development）已完成：先复现 → 补纯解析和画质 → 同步提示与文档 → 针对性回归 → 类型检查与构建；最终单次全仓打包预检结果见下方追加记录。

改动：

- `src/core/modelKeys.ts`
- `src/core/assistantPreset.ts`
- `src/core/agentEngine.ts`
- `scripts/test-agent-run-preset.mjs`
- `scripts/test-assistant-preset-models.mjs`
- `scripts/test-agent-schema-regex-support.mjs`
- `scripts/test-capability-meta.mjs`
- `docs/使用说明/MOMO创作助手-使用说明.md`

严格型号解析在 `modelKeys.ts`，只读调用方传入的服务商列表；支持完整键、忽略大小写和首尾空格的唯一裸名，重名列出服务商与型号，不存在直接报错。直达入口解析后再次核对卡片完整键。画质 enum 来自 `gptQualities`，实际可用档位仍按所选型号判断；通道接收能力沿用 `imageTierControl`。有画质时在冻结节点输入/运行前写入，合法但不支持时清空节点画质并在完成回复说明。放大/矢量拒绝该参数，未知字段逐项报名称。

调用点审计：`agentEngine.ts` 的 image/edit/video 只读统一 ModelPicker 写入的助手设置，不接收模型动作的 modelId；视频参考复用同一视频卡。`conversation*.ts` 没有该类 resolver 调用。因此没有扩展动作协议，也保留旧 provider-only 设置键和普通画布节点语义。

界面没有布局或样式变化：入口仍为助手自然语言直达，节点沿原画质控件显示 low，完成回复增加不支持画质时的说明；本轮用真实节点与回复数据断言，没有新增三主题截图。使用说明已同步。

断言与测试替身调整理由：

- `test-agent-run-preset` 的精确字段列表仅增加 quality；继续逐项完整比对。新增原始柯基参数、型号唯一/重名/缺失、完整键失效、旧 GPT 拒绝 max、Codex/非 GPT 默认说明、本地预设拒绝、未知字段和非法 quality 的测试，保留原预算、取消、来源保护和张数断言。
- `test-capability-meta` 的完整字面 description/schema 预期同步本次参数扩展，仍 deepEqual，不删字段、不放宽字符上限；只把不依赖 store 的 modelMeta/modelKeys 加到真实纯模块白名单，执行边界继续拒绝。
- `test-agent-schema-regex-support` 抽取 schema 时显式导入生产 gptQualities，保留 forbidStores 和全部正则/运输断言。
- `test-agent-routing` 的既有提示断言未改，保留“9个或16个不受单图 count 上限限制”；系统提示通过压缩重复说明保持原 3965 字符门槛，最终含空上下文 3956 字符。
- 新增测试先断言失败再修复：原始回放从 quality 未知字段失败转为 OpenAI 完整键 + low；非法 quality 的补充负例先复现 Codex 会继续生成，再改为建点前拒绝。新用例中 ultra 表示全局非法值，max+旧 GPT 独立保留四档限定断言，覆盖没有降低。

前后实测（离线执行边界，未调用真实绘画服务）：

| 检查 | 修复前 | 最终 |
|---|---|---|
| 柯基原始 args | 不支持字段，退出 1 | OpenAI `EF1pBdXH::gpt-image-2.6-flare`，quality=low，一次整图、9个透明配字结果 |
| 纯型号解析 | 6项失败（尚无解析器），退出 1 | 7/7，退出 0 |
| 直达功能 | 新增用例导致 12/18，退出 1 | 19/19，退出 0 |
| 非法 quality 补充负例 | 17/19，退出 1 | 19/19，退出 0 |
| 精准复跑 | 首轮有端口及合同失败 | 13/13，退出 0 |
| 长任务登记 | 无新增异步入口 | test-run-task-coverage 退出 0 |
| tsc | 首轮退出 0 | 最终 npm build 内 tsc 退出 0 |
| 前端构建 | 首轮退出 0 | 指定 G 盘目录 npm build 退出 0 |

执行记录：

- 首轮：`node scripts/run-p13-integ.mjs --normal <grep的93项及额外4项>`，自动加入7项冒烟；104叶测试+tsc/build，74通过、32失败，退出1。
- 复跑：`--normal --skip-build --outside-only`，只选择13项受影响/端口失败测试，`MOMO_QA_JOBS=1`、`MOMO_QA_BROWSER_JOBS=1`，3200串行，13通过，退出0。首轮3204上的监听错误在这轮通过；未修改端口配置或扩大端口范围。
- 最终构建：`npm run build -- --configLoader runner --outDir work/build-cache/stk3-q/dist`，退出0；Vite仅有包体积提醒。
- `TEMP/TMP/TMPDIR` 与 npm 缓存均在本工作区 G 盘任务目录；所有驱动/测试分轮执行，驱动返回后再开下一轮，浏览器在各测试 finally 关闭。

按每项最后一次结果合并：83通过、24失败（全是缺少历史夹具，含一项图片解码后等待超时），没有把缺失/超时算通过。没有跑整套回归，没有真实付费请求。所有93个grep命中项均列在下表（“grep”列）；附加项也全部列出。

| 测试 | grep | 最新退出码 | 结果 |
|---|---|---:|---|
| build | 附加 | 0 | 通过 |
| test-agent-append-landing-consistency.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-append-landing-ready-entry.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-asset-handle-recovery.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-canvas-execution-chat-ui.mjs | 是 | 0 | 通过 |
| test-agent-capability-prompt-demand.mjs | 是 | 0 | 通过 |
| test-agent-cold-storage.mjs | 是 | 0 | 通过 |
| test-agent-comfy-availability-guard.mjs | 是 | 0 | 通过 |
| test-agent-conversation-film-post.mjs | 是 | 0 | 通过 |
| test-agent-conversation-runtime.mjs | 是 | 0 | 通过 |
| test-agent-derived-cutout.mjs | 是 | 0 | 通过 |
| test-agent-derived-local-chain-cutout-hybrid.mjs | 是 | 0 | 通过 |
| test-agent-derived-media.mjs | 是 | 0 | 通过 |
| test-agent-derived-models.mjs | 是 | 0 | 通过 |
| test-agent-goal-board-criteria.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-goal-complete-race.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-goal-correction-segment.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-goal-evidence-facts.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-goal-lifecycle-host.mjs | 是 | 0 | 通过 |
| test-agent-goal-media-evidence.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-goal-observation-dispatch.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-goal-process-facts.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-goal-review-facts.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-goal-review-scope.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-goal-text-row-role.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-goal-tool-validate-preflight.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-goal-w16f.mjs | 是 | 0 | 通过 |
| test-agent-group-reference-video-frames.mjs | 是 | 0 | 通过 |
| test-agent-image-count.mjs | 是 | 0 | 通过 |
| test-agent-image-edit-rework.mjs | 是 | 0 | 通过 |
| test-agent-image-output-options.mjs | 是 | 0 | 通过 |
| test-agent-image-tier-context.mjs | 附加 | 0 | 通过 |
| test-agent-initial-manual-video.mjs | 是 | 0 | 通过 |
| test-agent-input-group-policy-continuity.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-local-execution-scope.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-local-scope-models-signature.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-media-integration.mjs | 是 | 0 | 通过 |
| test-agent-media-offline-chain.mjs | 是 | 0 | 通过 |
| test-agent-model-cost-context.mjs | 是 | 0 | 通过 |
| test-agent-multi-chain.mjs | 是 | 0 | 通过 |
| test-agent-multi-parts.mjs | 是 | 0 | 通过 |
| test-agent-multi-preset.mjs | 附加 | 0 | 通过 |
| test-agent-native-video-frame-text-group.mjs | 是 | 0 | 通过 |
| test-agent-paid-edits-chain.mjs | 是 | 0 | 通过 |
| test-agent-paid-edits.mjs | 是 | 0 | 通过 |
| test-agent-paid-enhance-chain.mjs | 是 | 0 | 通过 |
| test-agent-paid-lighting-chain.mjs | 是 | 0 | 通过 |
| test-agent-paid-models.mjs | 是 | 0 | 通过 |
| test-agent-panel-media.mjs | 附加 | 0 | 通过 |
| test-agent-programmatic-delivery-evidence.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-agent-prompt-hygiene.mjs | 是 | 0 | 通过 |
| test-agent-routing.mjs | 是 | 0 | 通过 |
| test-agent-run-preset.mjs | 是 | 0 | 通过 |
| test-agent-schema-regex-support.mjs | 是 | 0 | 通过 |
| test-agent-sticker-preset.mjs | 附加 | 0 | 通过 |
| test-agent-video-plan-options.mjs | 是 | 0 | 通过 |
| test-apimart-frame-upload-lifecycle.mjs | 是 | 0 | 通过 |
| test-assistant-preset-models.mjs | 是 | 0 | 通过 |
| test-board-agent-cold-storage-integration.mjs | 是 | 0 | 通过 |
| test-canvas-selected-text-context.mjs | 是 | 0 | 通过 |
| test-canvas-task-execution.mjs | 是 | 0 | 通过 |
| test-canvas-task-runner.mjs | 是 | 0 | 通过 |
| test-canvas-task-runtime.mjs | 是 | 0 | 通过 |
| test-canvas-wire-apply.mjs | 是 | 0 | 通过 |
| test-capability-meta.mjs | 是 | 0 | 通过 |
| test-chat-vision-ui.mjs | 是 | 0 | 通过 |
| test-chat-vision.mjs | 是 | 0 | 通过 |
| test-codex-default-toggle.mjs | 是 | 0 | 通过 |
| test-codex-generation-confirm.mjs | 是 | 0 | 通过 |
| test-codex-recovery-adoption.mjs | 是 | 0 | 通过 |
| test-director-apimart-frame-lifecycle.mjs | 是 | 0 | 通过 |
| test-director-p1-timeline.mjs | 是 | 0 | 通过 |
| test-director-time-map.mjs | 是 | 0 | 通过 |
| test-director-visual-review.mjs | 是 | 0 | 通过 |
| test-edit-resolution-compose.mjs | 是 | 0 | 通过 |
| test-gpt-image-26-markup.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-gpt-image-26-runner.mjs | 是 | 0 | 通过 |
| test-image-gen-diagnostics.mjs | 是 | 0 | 通过 |
| test-local-asr.mjs | 是 | 0 | 通过 |
| test-local-mcp-processing.mjs | 是 | 0 | 通过 |
| test-local-mcp.mjs | 是 | 0 | 通过 |
| test-onboarding-browser.mjs | 是 | 0 | 通过 |
| test-p13-integ-driver.mjs | 附加 | 0 | 通过 |
| test-p13-integration-runtime.mjs | 附加 | 1 | 缺夹具，需主仓补跑 |
| test-parts-comfy-engine.mjs | 是 | 0 | 通过 |
| test-parts-cross-origin.mjs | 是 | 0 | 通过 |
| test-parts-mask.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-parts-recognition-runtime.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-parts-redraw-background.mjs | 是 | 0 | 通过 |
| test-parts-vector-runner-runtime.mjs | 附加 | 0 | 通过 |
| test-poster-pipeline.mjs | 是 | 0 | 通过 |
| test-poster-planner.mjs | 是 | 0 | 通过 |
| test-poster-recognition-controls.mjs | 是 | 0 | 通过 |
| test-run-chips-runtime.mjs | 附加 | 0 | 通过 |
| test-run-flow-outcome.mjs | 附加 | 0 | 通过 |
| test-run-task-coverage.mjs | 附加 | 0 | 通过 |
| test-scene-runner.mjs | 是 | 0 | 通过 |
| test-scene-runtime.mjs | 是 | 0 | 通过 |
| test-semantic-cutout-flow.mjs | 是 | 0 | 通过 |
| test-vector-parts-vision-runtime.mjs | 附加 | 1 | 缺夹具，需主仓补跑 |
| test-vector-parts-vision.mjs | 是 | 1 | 缺夹具，需主仓补跑 |
| test-vector-rebuild-ui-actions.mjs | 是 | 0 | 通过 |
| test-vector-reference.mjs | 是 | 0 | 通过 |
| test-vector-structure-optimize.mjs | 附加 | 0 | 通过 |
| test-vector-structure-review.mjs | 是 | 0 | 通过 |
| test-voice-input.mjs | 是 | 0 | 通过 |
| tsc | 附加 | 0 | 通过 |

需要 Claude 在主仓补跑（不补造夹具、不改 outside 策略）：

| 测试 | 缺少的文件 |
|---|---|
| test-agent-append-landing-consistency.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` |
| test-agent-append-landing-ready-entry.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` |
| test-agent-asset-handle-recovery.mjs | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-disposition-tools-first.json` |
| test-agent-goal-board-criteria.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-board-criterion.json` |
| test-agent-goal-complete-race.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-complete-race.json` |
| test-agent-goal-correction-segment.mjs | `work/agent-runs/20261102-m1-resume/fixtures/m1-correction-limit-20261103.json` |
| test-agent-goal-evidence-facts.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-final.json` |
| test-agent-goal-media-evidence.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-evidence.json` |
| test-agent-goal-observation-dispatch.mjs | `work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json` |
| test-agent-goal-process-facts.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-process.json` |
| test-agent-goal-review-facts.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run7-review.json` |
| test-agent-goal-review-scope.mjs | `work/agent-runs/20261102-m1-resume/fixtures/m1-stopped-20261103.json` |
| test-agent-goal-text-row-role.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-text-rows.json` |
| test-agent-goal-tool-validate-preflight.mjs | `work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json` |
| test-agent-input-group-policy-continuity.mjs | `work/agent-runs/20261019-assistant-convergence/parameter-group-chat-live-actual/returned.json` |
| test-agent-local-execution-scope.mjs | `work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs` |
| test-agent-local-scope-models-signature.mjs | `work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json` |
| test-agent-programmatic-delivery-evidence.mjs | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` |
| test-gpt-image-26-markup.mjs | `work/build-cache/g26-fixtures/g26-transparent.png` |
| test-parts-mask.mjs | `work/build-cache/parts-fixtures/redraws/manifest.json` |
| test-parts-recognition-runtime.mjs | `work/build-cache/parts-fixtures/real-sheet-fWN2EE.png` |
| test-vector-parts-vision.mjs | `work/build-cache/parts-fixtures/autumn-poster-screenshot.png` |
| test-p13-integration-runtime.mjs | `work/build-cache/parts-fixtures/real-20261106/job.fixture.json` |
| test-vector-parts-vision-runtime.mjs | `work/build-cache/parts-fixtures/autumn-poster-screenshot.png` |

完整命令、退出码、源码摘要、每项日志见 [summary.json](summary.json)；原始参数与节点实测见 [preset-results.json](preset-results.json)，纯解析见 [model-results.json](model-results.json)。

交接限制：按要求尝试 git add -A src scripts docs 后，Git 无法创建主仓 worktree 索引锁（G:/Project/momo智能画布/.git/worktrees/stk3-q/index.lock，Permission denied）。未请求提权、未绕过该限制，改动仍为未暂存。git diff --cached b51140fa 因此没有本轮内容；审查使用实际工作区 git diff b51140fa 和新增文件。git diff --check 退出0，原有被编辑文件保持CRLF（无裸LF）。

最终单次全仓静态预检：node scripts/run-p13-integ.mjs --normal --bundle-check，退出0，601通过（其中99仅部分覆盖）、0失败，另194无法静态检查，耗时1311846ms。未执行测试断言、真实模型或显卡任务，不替代上述业务结果。详见 bundle-check-summary.json（仅压缩重复输入路径清单），完整原始报告无损归档为 bundle-check-full.json.gz；源码摘要与功能验收时逐项一致。没有再次运行预检。

清理限制：自动审批拒绝了本轮已核对绝对路径/链接点的 PowerShell Remove-Item 递归清理，工具仅返回 blocked by policy，未说明更具体原因。没有改用其他工具、命令或权限模式绕过；没有删除任何缓存，释放空间0字节。构建和测试临时输出仍在 work/build-cache/stk3-q，原始夹具及共享依赖不动。主仓接手时可按实际权限清理。

## q2

2026-11-13，任务 `stk3-q2`。在上一轮 q 的现有改动上追加；工作区始终为 `G:/Project/momo-wt/stk3-q`，未提交、未推送，未启动 MOMO、未调用外部编码服务或真实模型。实施顺序：复现回归 → 最小修复 → 串行兼容测试 → 类型/构建 → 留存证据。

### 改动与合并说明

- `src/core/modelKeys.ts`：兼容真实复合键，支持服务商名称的 `::`、`·`、空格及「的」写法；名称只忽略大小写和空白，型号精确匹配。新增可选 `{ defaultKey, onDefault }`，只在同名裸型号候选内采用调用方的助手默认；没有候选或默认不在候选中仍报错。纯模块不读 store。
- `src/core/assistantPreset.ts`：传入助手默认，完成后说明实际采用的默认绘画模型；确认与预算复用同一份估价，测试服务商/Codex/本地处理免确认，付费保留确认；单价已知显示两位小数，未知显示「费用以服务商账单为准」；字体复用 `imageCaption.ts` 中文名称表，未收录的名称原样显示。
- `src/core/agentEngine.ts`：只压缩并同步一句型号写法，无新增 import。现有系统提示没有可用绘画型号长清单，本轮未新增清单。
- M 兼容：新增 `src/core/mockProviderPolicy.ts` 的同签名 `isMockCard`；`src/core/pricing.ts` 最小增加 `estimateCost` 第三个卡片参数。为让 `billing:'test'` 真正通过信封，`src/core/capability/types.ts` 与 `budget.ts` 只补必要联合类型和免 API 预算判断。**Claude 合并时这几个兼容段以主仓 M 版本为准，保留本轮调用方的第三参和 billing 标记。**没有移植测试服务商的其他配置或 UI。
- 测试：`scripts/test-agent-run-preset.mjs`、`test-assistant-preset-models.mjs`、`test-capability-meta.mjs`。同步 `docs/使用说明/MOMO创作助手-使用说明.md` 的型号选择及确认规则。没有改 Rust、设置结构、重试策略或 outside 策略文件，没有新增需登记的异步执行入口。
- 本小节和 `q2/` 是新增 QA 证据；上述源码及测试的最终 SHA256 见 [q2/summary.json](q2/summary.json)。原有文件的 CRLF/LF 格式保持不变。

### 复现、断言与最终结果

先增加用例再修生产代码：旧实现纯解析 6 通过/3 失败，直达链路 16 通过/8 失败，均退出 1，失败对应重名、名称语法、测试卡、费用、字体和提示说明；见 [red-model-results.json](q2/red-model-results.json)、[red-preset-results.json](q2/red-preset-results.json)。

首次兼容测试的元数据检查退出 1：加入短说明后系统提示含空上下文为 4012 字符，超过原门槛 `2765 + 1200 = 3965`。压缩重复型号说明后为 **3958** 字符，门槛不变；见 [首次失败](q2/first-metadata-failure.log) 和 [最终日志](q2/test-capability-meta.log)。没有放宽断言或跳过失败用例。

现有断言调整逐条说明：

1. 两处重名拒绝断言改为新的完整中文错误句，继续要求列全候选、给可照着回复的服务商示例、建点/请求次数为 0；默认不在候选时仍严格拒绝。另加默认在候选时实际选卡、节点型号和完成说明检查，限定名称优先于另一家的默认。
2. 能力目录对 `canvas.run_preset` 的 description、modelId 字段 description 精确快照同步新说明；仍逐字段比较整个定义，原有能力 ID/描述散列、目录权限及系统提示长度上限全部保持。
3. 付费确认新增整句精确匹配；另检查自定义单价 0.3789 对应 ¥0.38、明确 0 元仍保留付费路线确认、未知单价不冒称 ¥0.00。测试卡按 ID/协议两种识别都必须估价 0、billing=test，并在日预算已有 ¥50 时直接完成一次生成；Codex 同查 subscription 和 immediate。
4. 本地放大/矢量原有执行边界拒绝保持，增加 confirm=immediate 与 estimate=null；字体用真实中文名称表验证 HYDaBaiTu→汉仪大白兔、Microsoft YaHei→微软雅黑及未知原名，并核对真实完成回复。
5. 原来的单次提交、取消/迟到响应、附件边界、图片检查和质量档位断言全部保留。新增三主题/窄窗口检查只提取现有消息/确认组件，使用真实能力返回的确认与完成文字，不复制 UI 实现。

| 检查 | 最终退出码 | 结果 |
|---|---:|---|
| test-agent-run-preset.mjs | 0 | 25/25；真实模板、附件、拆分、配字与像素检查；模型执行为离线桩 |
| test-assistant-preset-models.mjs | 0 | 9/9；包含视频默认候选、大小写/空白、严格拒绝与不换卡 |
| test-capability-meta.mjs | 0 | 59 项；原有能力目录不变；系统提示 3958≤3965 |
| test-agent-schema-regex-support.mjs | 0 | 19 组实际 schema、375 个 pattern，含 Codex 适配后 |
| test-run-task-coverage.mjs | 0 | 2103 个异步入口、271 个长任务标记/账本、36 个 beginTask、8 类重开映射及 RUNNERS 全表 |
| node node_modules/typescript/bin/tsc --noEmit | 0 | 无 stdout/stderr，工具会话返回 TSC_EXIT=0，见 [q2-tsc.json](q2/q2-tsc.json) |
| npm run build -- --configLoader runner --outDir work/build-cache/stk3-q/q2-build/dist | 0 | 1384 模块；保留已有动静态导入/大 chunk 提示及继承的 npm store-dir 提示 |

所有驱动使用 `--normal`、`MOMO_QA_JOBS=1`、`MOMO_QA_BROWSER_JOBS=1`，一次只运行一个测试/预检进程。先执行对应 `--estimate`；最终两组分别耗时约 21.4 秒、6.8 秒，全部实际执行，缓存命中 0。测试前后源码一致，旧证据变化 0；完整退出码、命令、摘要和日志索引见 [q2/summary.json](q2/summary.json)、[driver-results.json](q2/driver-results.json)。

最终测试命令（设置 `MOMO_QA_PORT=3200`、`MOMO_QA_PORT_END=3219`；端口排除表已检查，无本任务端口）：

```text
node scripts/run-p13-integ.mjs --normal --skip-build --outside-only --no-cache test-agent-run-preset.mjs test-assistant-preset-models.mjs test-capability-meta.mjs test-agent-schema-regex-support.mjs
node scripts/run-p13-integ.mjs --normal --skip-build --family=run --no-cache test-run-task-coverage.mjs
```

这里的 `--skip-build` 仅将构建单独执行并留证据；两个筛选只运行本任务指定的五项，未带入无关历史夹具冒烟。TEMP/TMP/TMPDIR 和所有新产物均在 `work/build-cache/stk3-q` 下。按任务允许省略全仓 `--bundle-check`；本轮共享改动限于纯解析及最小 M 兼容，agentEngine 无新增依赖，实际 schema/能力目录打包、tsc、前端构建均通过，未声称只改了 assistantPreset。

### 视觉证据与范围

[浅色 520](q2/q2-messages-light-520.png) · [浅色 320](q2/q2-messages-light-320.png) · [深蓝 520](q2/q2-messages-dark-520.png) · [深蓝 320](q2/q2-messages-dark-320.png) · [深黑 520](q2/q2-messages-black-520.png) · [深黑 320](q2/q2-messages-black-320.png)。确认费用、默认模型说明及汉仪大白兔中文名可读，窄窗口无横向溢出。截图是原消息/确认组件的离线宿主，仅覆盖本轮文案区域，不代表整软件桌面验收。

模型请求、外部请求、页面未处理异常均为 0。测试在 finally 中 await 关闭浏览器与 Vite，所有测试和构建进程已返回；系统拒绝 Get-CimInstance 的进程枚举，未改用其他命令绕过，也未终止用户进程。未跑整套回归、真实付费/Codex 网络、GPU/ComfyUI/OCR或完整桌面流程。本轮无缺夹具失败项；Claude 在主仓合并 M 后补一次项目规定的完整回归及调试实例真实链路核验。

q2 清理受限：已核对 14 项专属路径全部位于本工作区的 `work/build-cache/stk3-q` 下、无链接点，计划清理 53079211 字节；证据已保存，约 0.49 MiB。自动审批在进程启动前拒绝 PowerShell `Remove-Item -LiteralPath … -Recurse -Force`，只给出 `blocked by policy`，未说明更具体原因。整个清理命令没有执行，释放空间 0 字节，未改用其他命令/工具绕过；q2 临时产物保留。清理计划见 [cleanup-plan.json](q2/cleanup-plan.json)，主仓按实际权限接手；q 既有缓存、共享依赖和原始夹具不动。
