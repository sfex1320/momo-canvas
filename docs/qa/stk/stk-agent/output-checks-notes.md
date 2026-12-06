# stk-agent 输出检查与实际提交参数

已完成：

- GIF 分块计数函数从 ui/imageMedia.tsx 原样移到 core/gifInfo.ts，UI 保留同名 re-export，core 不再依赖 UI。
- imageGen 成果在 bridge 现有图片数量与解码检查处核验透明背景、GIF 和 SVG：透明使用 imageAlpha(src, 250)，透明占比必须大于 0；GIF 必须有真实 GIF 文件头且逐块帧数等于请求（缺省 9）；SVG 必须为实际 SVG 文件且已经 sanitizeSvg 清理。无法读取时保留硬失败，不自动补图或换模型。
- goalDeliveryEvidence 使用同一必需规则清单；每张产物都须有相应通过检查。无新参数的旧任务不增加必需检查。inspectAgentTask 同样按当前节点数据/真实上游图调用共享模型校验，避免手动改参重跑时静默丢参。
- sentParameters 从图片适配器最终 JSON/FormData 中提取固定安全字段：model/n/size/quality/background/output_format/frame_count/frame_duration_ms/complexity/svg。没有发送的字段不补默认值，multipart 数字保留字符串；没有 prompt/图片/地址/凭据。逐笔参数深拷贝保存，持久校验拒绝未知字段与过长值，历史身份不可改写，旧回执不补造字段。
- 请求身份审计：bridge.agentTaskSignature/agentTaskConfiguration 默认包含全部非输出 node.data，新字段自动参与；实际 requestSha256 沿现有最终 HTTP 载荷计算。无需另加重复指纹白名单。

修改文件：

- src/core/gifInfo.ts（新）、src/ui/imageMedia.tsx。
- src/core/agentRuntime/imageOutputChecks.ts（新）、bridge.ts、goalDeliveryEvidence.ts、imageRequestLedger.ts。
- src/core/services/imageRequestOptions.ts（新）、imageRequestDispatch.ts、src/core/types.ts。
- scripts/test-agent-image-output-checks.mjs（新）、test-agent-image-request-dispatch.mjs、test-agent-image-request-ledger.mjs、test-agent-image-count.mjs。

测试（均在本工作区，TEMP/TMP/TMPDIR 在 G 盘；0 真实模型请求、0 真实外网、0 App 连接）：

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| node scripts/test-agent-image-output-checks.mjs（初次红灯） | 1 | 预期缺少新 core helper，先确认新增断言能失败 |
| node scripts/test-agent-image-output-checks.mjs（最终） | 0 | 29 项；headless Chromium 使用合成 PNG/GIF/SVG。包含真实 bridge/goal 声明的接线行为，成功、失败、缺项、旧任务兼容 |
| node scripts/test-agent-image-request-dispatch.mjs（新增断言红灯） | 1 | 新增两项实际参数快照断言失败，原 13 项通过 |
| node scripts/test-agent-image-request-dispatch.mjs | 0 | 15 项通过 |
| node scripts/test-agent-image-request-ledger.mjs | 0 | 22 项通过 |
| node scripts/test-agent-image-request-persistence.mjs | 0 | 62 项通过；原 Store/Scheduler/Policy/服务配合受控响应与真实临时 JSON |
| node scripts/test-image-request-compat.mjs | 0 | 19 项通过 |
| node scripts/test-agent-image-count.mjs（首次） | 1 | 12 项通过、1 项测试桩缺少新增 validateAgentImageTask |
| node scripts/test-agent-image-count.mjs（接入真实只读校验后） | 0 | 13 项通过 |
| node scripts/test-run-task-coverage.mjs | 0 | 2066 个异步入口、267 个长任务标记，未新增异步入口，无需改登记 |

断言变更理由：

- 没有修改或放宽任何已有断言。
- request-dispatch 新增两项，验证最终 JSON/FormData 的参数快照及敏感字段排除；不能以 task.data 冒称实际发送。
- request-ledger 新增两项，验证快照深拷贝、固定身份、旧回执兼容与封闭校验。
- image-count 仅在原 AST 抽取环境加入真实 api.validateAgentImageTask；原数量、单路和视频数量断言完全保留。
- 新本地检查测试使用真实像素/字节和真实生产声明；其他派生执行入口明确拒绝。没有启动 Vite/监听端口。

证据位于 output-checks/，其中 dispatch-red 与 image-count 是保留的故障证据，修复后的结果在 dispatch-green 与 image-count-fixed；最终 29 项在 final/summary.json。截图、全体定向回归、bundle-check、tsc 与构建由主协调统一运行。本子任务没有运行整套回归、GPU、ComfyUI、OCR/Python 或付费模型验证。未改任何回归策略文件。

## 后续：goal-model-context AST 桩

仅修改 scripts/test-agent-goal-model-context.mjs，不改生产文件。首次按原脚本运行 9/9、退出 0；发现该脚本遍历 freeze 时统一吞掉异常，而 fixture 本就禁止图片，新增校验的 ReferenceError 因此没有暴露。新增一项独立断言，要求未禁止图片且无模型偏好时真实 freeze 成功，并明确拒绝不支持的 GIF；9 个既有断言原样保留。

- 新断言加入、补依赖前：退出 1（9 PASS / 1 FAIL），准确复现 validateAgentImageOutputModel is not defined。
- 修复：使用真实纯 imageOutputOptions.validateAgentImageOutputModel；providersOfRole/flattenCard 从本测试已有无凭据 registry/exact 安全桩派生。未放行执行、网络或持久边界。
- 最终：node scripts/test-agent-goal-model-context.mjs --label=green，退出 0，10/10；0 网络、App、模型调用。
- 证据：output-checks/goal-model-context/red 为首次原脚本运行，exposed 为新断言揭示的故障，green 为修复后结果。原上下文长度 2490、收紧后 1739，与原测试相同。
