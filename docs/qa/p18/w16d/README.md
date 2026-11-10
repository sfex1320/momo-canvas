P18-W16d 在 BASE_TREE `d51f68e2fc156262f920359d88e18851187913b7` 上处理指定32项：主仓失败记录32/32失败；修后统一复跑 **25通过、7失败**，7项串行复跑仍为退出码1。完整表见 [summary.json](summary.json)，实际输出见 logs。

仅改23个名单内测试及1个共用测试辅助文件，完整文件列表在下方。产品源码、Rust、界面均无变化；没有新增功能，因此没有界面入口或使用说明调整。没有使用其他Agent、修改依赖、提交、推送、启动MOMO或调用真实收费模型。

修复包括：用真实纯模块补 AST/new Function 前缀、补失败关闭的隔离导出与签名端口、把输出移到独占证据目录、历史可执行fixture只在副本修 loader/路径、修自写质量回执后的测试来源守卫和组测试退出。真实历史输入均只读。

原业务断言、阈值、调用次数和拒绝路径保留。AST审计发现唯一改写的原assert是 manual-group-repeat 的函数切片结束符检查：仍要求右花括号+换行，同时兼容LF/CRLF；并非产品断言或质量阈值放宽。没有删除、skip 或退役测试。文件保持任务前的LF/CRLF风格。

| 检查 | 退出码 | 结果 |
| --- | ---: | --- |
| 指定32项统一运行 | 1 | 25通过、7失败 |
| 失败7项串行复跑 | 1 | 7项均复现 |
| 唯一一次 --bundle-check | 0 | 162通过、0失败、23无法预检、11部分覆盖；10.84分钟 |
| npx tsc --noEmit | 0 | npm有既有store-dir配置提示，类型检查通过 |
| 24个修改脚本 node --check | 0 | 语法通过 |
| git diff --check | 0 | 无空白错误 |
| src/src-tauri 相对BASE_TREE差异 | 0 | 无产品改动 |

打包预检没有执行业务测试、真实OCR/Python/ComfyUI/GPU或原生程序；unsupported/partial不等于通过。没有运行整套产品回归，留给Claude合并后执行。

剩余7项：一个交付角色映射缺陷候选、三个契约差异、三项历史输入/原生环境依赖。`git log -S` 找到3292f9e8/13ae4fbc汇总检查点，但提交说明和适用AGENTS没有明确确认三项契约；因此未把它们作为“期望过时”处理。Claude需判定或提供依据，不应直接放宽断言。

goal-production-loop 的当前夹具已补完整v1请求与同源正文/审核。证据包里存在script creative候选，但script行为空：`goalPlan`默认“完整剧本/分镜正文”标题含两个角色，原句“写剧本并生成3张角色参考图”又含剧本/角色；`goalDeliveryEvidence.textRole`回落无单一角色，最终只接收generic text。这里影响交付准入，不做样本特判或扩大接受范围，保留失败交Claude。

| 测试 | 失败原因 | 类别 | 处理 | 修后退出码 |
| --- | --- | --- | --- | ---: |
| `test-agent-goal-preflight.mjs` | 真实旧记录换入后，模型目录桩仍保留合成 run 的旧 key；输出写固定 work 路径。 | 1：测试基础设施问题 | 目录随实际冻结 run 重建；输出改独占证据目录。 | 0 |
| `test-agent-goal-production-loop.mjs` | 旧模型桩仍发 coverage；补齐 v1 请求、正文来源、审核和媒体字段后，默认“完整剧本/分镜正文”与混合原文均无法给出单一角色，已存在的 script creative 候选未进入 script 行。 | 3：产品缺陷或契约待决（候选，保留失败） | 修当前协议夹具，保留 completed 与调用次数等全部原断言；映射规则影响交付准入，列产品缺陷候选，交 Claude 判定。 | 1 |
| `test-agent-goal-rework-eligibility.mjs` | Store 桩缺 useAgentRuns；模型注册表为空，冻结模型目录守卫先拒绝。 | 1：测试基础设施问题 | 补只读 runs 与实际冻结模型行，保留返工资格、零写入和 CAS 断言。 | 0 |
| `test-agent-goal-supervisor.mjs` | 用 status=failed、attempts=[] 假冒本项已知失败，实际没有失败提交记录。 | 1：测试基础设施问题 | 夹具补本项明确 failed attempt；原一次返工、停止和次数断言不变。 | 0 |
| `test-agent-goal-tool-validate-preflight.mjs` | 历史 apply 无 handle 原错误为“采用只接受原句柄”；当前允许无 handle 同次预览应用，原 gap=20 改在间距校验拒绝，错误无法精确重现。 | 3：产品缺陷或契约待决（候选，保留失败） | 仅移动输出；保持历史证明必须精确复现的断言。需判定旧验证器证明契约，未伪造错误或证明。 | 1 |
| `test-agent-group-reference-turn-guard.mjs` | Runtime 抽取遗漏 hasPendingAgentComfyParameterUpdate。 | 1：测试基础设施问题 | 补既有隔离事务端口，仍验证真实 beforeApply、CAS 和迟到拒绝。 | 0 |
| `test-agent-image-count.mjs` | Bridge 片段未注入 isAgentDerivedKind。 | 1：测试基础设施问题 | 共用辅助器注入真实 derivedTask 纯规则；原数量边界不变。 | 0 |
| `test-agent-image-edit-rework.mjs` | 抽取 outputKeys 后漏 derivedOutputKeys/isAgentDerivedKind 等导入。 | 1：测试基础设施问题 | 从实际 derivedTask 导入常量与规则；编辑、回退及原图保留断言不变。 | 0 |
| `test-agent-image-request-dispatch.mjs` | modelMeta 桩缺实际已调用的 isGptImageModel，被未覆盖端口拦下。 | 1：测试基础设施问题 | 复用真实纯 isGptImageModel，保留单次 HTTP 派发及账本失败拒绝。 | 0 |
| `test-agent-initial-manual-video.mjs` | 清单入口没有 --out，立即失败；完整测试还硬依赖外部真实 FFmpeg/ffprobe。 | 4：依赖历史夹具或本机原生环境 | 保留脚本。未继续真实原生程序；须在授权环境给 --out 并核验 FFmpeg/ffprobe。没有断言或 skip 改动。 | 1 |
| `test-agent-local-scope-models-signature.mjs` | Bridge 抽取漏派生字段常量和类型函数；诊断签名片段也缺函数参数。 | 1：测试基础设施问题 | 两处均调用真实纯规则；三个历史任务签名和输出指纹严格相等。 | 0 |
| `test-agent-manual-group-bindings.mjs` | 只读历史 fixture 的文件桩缺 localAssetPath/fetchBytes；六组断言落盘后宿主未退出。 | 1：测试基础设施问题 | 只在证据副本补端口；完成所有断言、写结果后 stop esbuild 并显式按 fail 退出。 | 0 |
| `test-agent-manual-group-repeat.mjs` | 抽取函数结束符只接受 CRLF，而工作区来源为 LF。 | 1：测试基础设施问题 | 结束符同时严格接受 LF/CRLF 的右花括号换行；原媒体/CAS/冷恢复断言保留。 | 0 |
| `test-agent-nested-group-inputs.mjs` | 断言内部 layerGroup=true 必须拒绝；当前 groupTraversal 明确允许 boolean 图层组并记录 layer-members-v1。 | 3：产品缺陷或契约待决（候选，保留失败） | git -S 找到的检查点提交未明确确认该契约；保留失败，交 Claude 核对意图。 | 1 |
| `test-agent-output-source-identity.mjs` | 文件/blob 桩缺新增导出，间接动态依赖解析失败；输出仍默认历史只读目录。 | 1：测试基础设施问题 | 未覆盖端口补为调用即失败；保留需要的 logStore 动态加载，输出移至独占证据目录。 | 0 |
| `test-agent-planning-model-context.mjs` | Runtime messages 片段漏 AGENT_DERIVED_TASK_CONTEXT。 | 1：测试基础设施问题 | 参数从真实模块传入；保留至少减少25%的上下文门槛与完整还原断言。 | 0 |
| `test-agent-produced-group-video-frames.mjs` | outputKeys 的派生常量不在 new Function 环境。 | 1：测试基础设施问题 | 共用辅助器绑定真实模块导出；四项生产首尾帧和采用边界不变。 | 0 |
| `test-agent-programmatic-delivery-evidence.mjs` | 设置桩缺 pricing.overrides；S3 新增本次质量回执后，测试未按当前 API 传 appendedReviewIds，后续纯协议变体又共用已被 S3 改过的副本。 | 1：测试基础设施问题 | 补空报价配置、传实际本调用 review IDs；S3 后给下一组恢复原只读账本副本；输出移证据目录。 | 0 |
| `test-agent-read-output-preflight.mjs` | 缺 work/read-output-preflight/original-run.json 历史输入。 | 4：依赖历史夹具或本机原生环境 | 未制造替代真实记录；交 Claude 补夹具并运行。 | 1 |
| `test-agent-rework-cas.mjs` | 抽取片段遗漏 derivedOutputKeys。 | 1：测试基础设施问题 | 共用实际纯导入前缀，原保存顺序/CAS/取消断言保留。 | 0 |
| `test-agent-rework-scope-preservation.mjs` | 抽取漏派生常量、说明合同、run 模型签名和 recoverAgentGoalRuns；新增相对动态导入解析错误。 | 1：测试基础设施问题 | 绑定真实纯模块，保持测试既有签名端口；未测试的动态执行宿主不加载，误调用仍失败。15 项原边界通过。 | 0 |
| `test-agent-runtime-conversation-guards.mjs` | 图片质检原函数片段缺 isAgentDerivedKind。 | 1：测试基础设施问题 | 共用辅助器注入真实函数，图片/图库数量和零写入断言保留。 | 0 |
| `test-agent-script-default-review-resume.mjs` | 抽取 start 缺本地范围和封存守卫；模型/运行/runner 等边界缺当前导出。 | 1：测试基础设施问题 | 补真实守卫、纯指纹及当前隔离端口，未覆盖端口调用仍失败。 | 0 |
| `test-agent-script-narrative-review.mjs` | 真实 Store 与续审片段的模型/runner/运行端口缺导出和守卫。 | 1：测试基础设施问题 | 保留真实 Store 校验，补纯指纹/守卫及隔离端口；不新增生成或真实模型。 | 0 |
| `test-agent-script-review-priority.mjs` | 当前生成 system 多了 rejectedCandidateFeedbackAudit 仅审计、不自动纠错的职责提示，与历史 content.before.ts 的严格全文相等冲突。 | 3：产品缺陷或契约待决（候选，保留失败） | git -S 找到检查点提交，但提交说明/AGENTS 未明确证明这条追加的意图；保留全文相等断言。 | 1 |
| `test-agent-semantic-canvas-sections.mjs` | BoardStore 桩缺任务上下文与运行状态；无分区兼容样例只改 goal，仍保留原冻结分区要求。 | 1：测试基础设施问题 | 补无在途任务端口；兼容样例同步使用无分区冻结清单，原撤销/篡改拒绝断言保留。 | 0 |
| `test-agent-task-disposition.mjs` | 缺 work/authorization.json 历史授权档案输入。 | 4：依赖历史夹具或本机原生环境 | 未伪造历史授权；交 Claude 补原输入后运行。 | 1 |
| `test-agent-text-feedback-scope.mjs` | 真实 Store 间接导入新增模型导出，指纹桩不完整。 | 1：测试基础设施问题 | 保留真实指纹；其余未覆盖导出调用即失败。 | 0 |
| `test-agent-text-only-task-scope.mjs` | 媒体/画布/运行桩缺新增导出；modelsSignature 模块分拆后未与同一受控 models 相连。 | 1：测试基础设施问题 | 补失败关闭的未覆盖端口与独立签名边界；保留 T16、范围拒绝和提交次数断言。 | 0 |
| `test-agent-text-review-upstream.mjs` | Store、审核模型、runner 和运行跟踪隔离端口漏当前导出。 | 1：测试基础设施问题 | 保留真实指纹/上游读取，只隔离 IO；不放宽迟到输入和正文来源校验。 | 0 |
| `test-agent-video-duration-update.mjs` | 历史可执行 fixture 缺 Markdown loader、写历史只读路径；Runtime 抽取漏 Comfy 事务守卫。 | 1：测试基础设施问题 | 证据目录编译同一 fixture 副本并加载真实 Markdown/纯守卫，历史文件不写入。 | 0 |
| `test-agent-video-plan-options.mjs` | Runtime/Bridge 片段漏派生规划上下文、实际 runner 图片读取及 prepareWirePlan。 | 1：测试基础设施问题 | 注入真实模块/原声明，并让读取绑定当前夹具画布；原显式 false、尾帧及只读断言保留。 | 0 |

修改文件：

- `scripts/test-agent-goal-preflight.mjs`

- `scripts/test-agent-goal-production-loop.mjs`

- `scripts/test-agent-goal-rework-eligibility.mjs`

- `scripts/test-agent-goal-supervisor.mjs`

- `scripts/test-agent-goal-tool-validate-preflight.mjs`

- `scripts/test-agent-group-reference-turn-guard.mjs`

- `scripts/test-agent-image-edit-rework.mjs`

- `scripts/test-agent-image-request-dispatch.mjs`

- `scripts/test-agent-local-scope-models-signature.mjs`

- `scripts/test-agent-manual-group-bindings.mjs`

- `scripts/test-agent-manual-group-repeat.mjs`

- `scripts/test-agent-output-source-identity.mjs`

- `scripts/test-agent-planning-model-context.mjs`

- `scripts/test-agent-programmatic-delivery-evidence.mjs`

- `scripts/test-agent-rework-scope-preservation.mjs`

- `scripts/test-agent-script-default-review-resume.mjs`

- `scripts/test-agent-script-narrative-review.mjs`

- `scripts/test-agent-semantic-canvas-sections.mjs`

- `scripts/test-agent-text-feedback-scope.mjs`

- `scripts/test-agent-text-only-task-scope.mjs`

- `scripts/test-agent-text-review-upstream.mjs`

- `scripts/test-agent-video-duration-update.mjs`

- `scripts/test-agent-video-plan-options.mjs`

- `scripts/qa/agent-test-support.mjs`

未直接修改但由共用辅助器修好的四项：image-count、produced-group-video-frames、rework-cas、runtime-conversation-guards。结论表包括它们，文件列表不冒称修改过这些测试。

复现：使用本工作区原run-outside.mjs，设置MOMO_QA_PORT_BASE=2050、MOMO_QA_ONLY_FILE=work/build-cache/p18-outside2/list-w16d.txt，并以5路运行（6路按slot*10会超出2099）。完整逐项环境/严格退出码驱动保存于reproduction.json；全部临时、缓存、证据目录均指向本工作区G盘。

round4/manual-group-bindings 的六组断言已落盘但旧隔离进程未观测退出；Get-CimInstance 查询被拒绝访问，未换工具绕过或操作未知 PID。修退出基础设施后的 round5/final/final-lf 进程均正常退出0。旧进程状态仍未确认。

本轮清理情况见 [cleanup.json](cleanup.json)。执行清理前先保存本报告、完整汇总、基线和最终/串行输出、打包预检与类型检查日志。没有动只读历史链接、node_modules、用户夹具或原提供的BASE_TREE/run-outside文件。

临时目录清理被执行策略拒绝（`blocked by policy`，未提供更具体理由），删除未执行，释放0字节；保留 2872 个本轮临时文件、235.8 MiB。未换命令/工具绕过。需Claude在获准环境按cleanup.json清理。
