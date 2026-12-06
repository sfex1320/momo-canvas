# 图片反推运行桥验收

实现文件：`src/core/multiSelectReverse.ts`；替身验收：`scripts/test-multiselect-reverse.mjs`。

接口：`startReversePrompt({ imageIds, targetId, mode: 'replace' | 'append', language: 'zh' | 'en' })`，返回 `Promise<'written' | 'cancelled' | 'unavailable' | 'failed'>`。取消使用 `abortNode(reversePromptTaskId(targetId))`，任务名为「反推提示词」，归属于目标节点和原画布。

多图按画布绝对位置先上后下、再左后右排序；逐图调用默认对话模型，结果以「图1：…」「图2：…」分段。单图直接写正文。复用 `nodePreviewMedia`、`chatCaps`、`prepareImageReference`、`chatPromptResult` 及 `useUsage.record`；GIF/SVG 转 PNG 和视觉压缩由既有入口执行。成功调用记输入/输出估算 token 与时长；失败遵循现有对话记录规则，主动取消不记失败。

不修改边，不建生成节点；只在成功交付时一次强撤销写入。注册任务提供运行状态，因此开始/结束时不修改目标正文或节点 status。切换画布、删节点、改正文、改源图、归档或主动取消后，即使模型忽略 signal 返回迟到结果也不会写回。

| 命令 | 结果 | 退出码 |
| --- | --- | --- |
| `node scripts/test-multiselect-reverse.mjs`（实现前） | 缺少运行模块，预期失败 | 1 |
| `node scripts/test-multiselect-reverse.mjs`（实现后） | 14 项通过，`results.json` | 0 |
| `npx tsc --noEmit` | 通过；父代理最终集成后还需重新运行 | 0 |
| `node scripts/test-chat-vision.mjs` | 15/15；`chat-vision/`，CJS import.meta 警告不影响断言 | 0 |
| `node scripts/test-gpt-image-26-vision.mjs` | 8 项，通过真实浏览器 GIF/SVG 预处理，无模型调用；`g26-vision/` | 0 |
| `node scripts/test-prompt-output.mjs` | 正文清洗及真实对话适配器替身检查通过；CJS import.meta 警告 | 0 |

本模块未发现基线失败；未执行真实模型请求、原生桌面或付费服务。UI 卡片与三主题截图由父代理集成验收。
